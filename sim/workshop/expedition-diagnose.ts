// sim/workshop/diagnose.ts
// 失败刻自动归因与人话吐槽诊断引擎 —— 驱动“看懂 -> 改 1 根线 -> 3 秒重飞”

export type DiagnoseCode =
  | "UNWIRED_SPIDER_HAIR"
  | "MISSING_SPIDER_HAIR"
  | "SPINNING_IN_PLACE"
  | "NO_THRUST_OR_HEAVY"
  | "NEEDS_LATCH_FOR_SWITCH"
  | "MISSED_BOSS_OVERHEAT"
  | "GENERIC_TIMEOUT";

export interface FailureDiagnosis {
  code: DiagnoseCode;
  tick: number;
  highlightPartId?: string;
  headline: { zh: string; en: string };
  advice: { zh: string; en: string };
  actionLabel: { zh: string; en: string };
}

export interface DiagnoseTraceInput {
  outcome: "cleared" | "timeout" | "caught" | "smashed";
  ticks: number;
  px: number[];
  py: number[];
  /** 每个信号行在时间轴上的 0/1 采样，对齐 sim/workshop/trace.ts 的 Trace 结构 */
  rows: Array<{ id: string; role: "sense" | "brain" | "wing" }>;
  bits: Uint8Array;
  events: Array<{ t: number; kind: string }>;
  roomId: string;
}

export interface DiagnoseDesignInput {
  parts: Array<{ id: string; kind: string }>;
  wires: Array<{ from: string; to: string; inv?: boolean }>;
}

function signalWasHighInWindow(
  trace: DiagnoseTraceInput,
  rowIndex: number,
  fromTick: number,
  toTick: number
): boolean {
  const start = Math.max(0, fromTick);
  const end = Math.min(trace.ticks - 1, toTick);
  for (let k = start; k <= end; k++) {
    if (trace.bits[rowIndex * trace.ticks + k]) return true;
  }
  return false;
}

function dutyCycle(
  trace: DiagnoseTraceInput,
  rowIndex: number,
  fromTick: number,
  toTick: number
): number {
  const start = Math.max(0, fromTick);
  const end = Math.min(trace.ticks - 1, toTick);
  if (end <= start) return 0;
  let ones = 0;
  for (let k = start; k <= end; k++) {
    if (trace.bits[rowIndex * trace.ticks + k]) ones++;
  }
  return ones / (end - start + 1);
}

/**
 * 分析失败回放并生成一句话人话诊断 + 需要高亮的工坊零件 ID
 */
export function diagnoseFailure(
  trace: DiagnoseTraceInput,
  design: DiagnoseDesignInput
): FailureDiagnosis | null {
  if (trace.outcome === "cleared") return null;

  const failTick = Math.max(0, trace.ticks - 1);

  // 1. 几乎没动（推重比不足或翅膀没接线）
  const startX = trace.px[0] ?? 0;
  const startY = trace.py[0] ?? 0;
  const endX = trace.px[Math.min(60, failTick)] ?? startX;
  const endY = trace.py[Math.min(60, failTick)] ?? startY;
  if (Math.hypot(endX - startX, endY - startY) < 0.35) {
    const firstWing = design.parts.find((p) => p.kind.startsWith("wing"));
    return {
      code: "NO_THRUST_OR_HEAVY",
      tick: Math.min(60, failTick),
      highlightPartId: firstWing?.id,
      headline: {
        zh: `第 ${Math.min(60, failTick)} 刻：果蝇原地躺平了`,
        en: `Tick ${Math.min(60, failTick)}: Your fly never lifted off`,
      },
      advice: {
        zh: "翅膀没有接到激活信号，或者身体配重太沉。把核心连到翅膀，或拆掉一块配重试试。",
        en: "Wings received no power or the body is too heavy. Wire the core to a wing or drop ballast.",
      },
      actionLabel: { zh: "回工坊接通翅膀", en: "Wire wings in Workshop" },
    };
  }

  // 2. 撞上蜘蛛 / Boss 丝球
  if (trace.outcome === "caught") {
    const hairPart = design.parts.find((p) => p.kind === "spiderHair");
    if (hairPart) {
      const hasOutgoingWire = design.wires.some((w) => w.from === hairPart.id);
      const hairRowIdx = trace.rows.findIndex((r) => r.id === hairPart.id);
      const alerted =
        hairRowIdx >= 0 &&
        signalWasHighInWindow(trace, hairRowIdx, failTick - 25, failTick);

      if (!hasOutgoingWire || alerted) {
        return {
          code: "UNWIRED_SPIDER_HAIR",
          tick: failTick,
          highlightPartId: hairPart.id,
          headline: {
            zh: `第 ${failTick} 刻：蛛感毛早就报警了，但翅膀没听劝`,
            en: `Tick ${failTick}: Bristle alerted, but the wings ignored it`,
          },
          advice: {
            zh: hasOutgoingWire
              ? "蛛感毛亮起时果蝇仍直冲向危险，试试把这根线改成「反相」接到一侧翅膀，让它见险急转弯。"
              : "你装了蛛感毛却没接出线！把它反相连到一只翅膀上，碰到蜘蛛就会自动拐弯。",
            en: hasOutgoingWire
              ? "Invert the bristle wire to one wing so it banks away the instant danger appears."
              : "Your bristle has no outgoing wire. Connect it inverted to a wing to bank away.",
          },
          actionLabel: { zh: "改这根蛛感毛连线", en: "Fix this bristle wire" },
        };
      }
    }

    return {
      code: "MISSING_SPIDER_HAIR",
      tick: failTick,
      headline: {
        zh: `第 ${failTick} 刻：一头扎进了蜘蛛怀里`,
        en: `Tick ${failTick}: Flew straight into a spider`,
      },
      advice: {
        zh: "果蝇现在完全看不见危险。装一根「蛛感毛」绕开它，或者干脆换上「重甲撞角 / 假糖诱饵」走邪道！",
        en: "Your fly is blind to hazards. Add a Spider Bristle to dodge, or equip Ramming Horn / Decoy.",
      },
      actionLabel: { zh: "回工坊加避障或撞角", en: "Add dodge or ram part" },
    };
  }

  // 3. 超时：先检查是不是原地打转
  const winStart = Math.max(0, failTick - 180);
  const netMove = Math.hypot(
    (trace.px[failTick] ?? 0) - (trace.px[winStart] ?? 0),
    (trace.py[failTick] ?? 0) - (trace.py[winStart] ?? 0)
  );
  const wingRows = trace.rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.role === "wing");

  if (netMove < 1.5 && wingRows.length >= 2) {
    const d0 = dutyCycle(trace, wingRows[0].i, winStart, failTick);
    const d1 = dutyCycle(trace, wingRows[1].i, winStart, failTick);
    if (Math.abs(d0 - d1) > 0.65) {
      const stuckWing = d0 > d1 ? wingRows[0].r.id : wingRows[1].r.id;
      return {
        code: "SPINNING_IN_PLACE",
        tick: failTick,
        highlightPartId: stuckWing,
        headline: {
          zh: `第 ${failTick} 刻：果蝇变身小陀螺原地转晕了`,
          en: `Tick ${failTick}: Your fly spun in circles until time ran out`,
        },
        advice: {
          zh: "只有一侧翅膀在拼命扇动。检查是不是把左眼和右眼接反了，或者左右翅膀不对称。",
          en: "One wing stayed pegged ON. Check if your left/right eyes are crossed or wings are unbalanced.",
        },
        actionLabel: { zh: "去检查这只翅膀", en: "Inspect this wing" },
      };
    }
  }

  // 4. 房间 3：缺记忆格导致踩完开关忘路
  const hasLatch = design.parts.some(
    (p) => p.kind === "memory" || p.kind === "toggle"
  );
  if (trace.roomId === "exp_r3_switch" && !hasLatch) {
    return {
      code: "NEEDS_LATCH_FOR_SWITCH",
      tick: failTick,
      headline: {
        zh: `第 ${failTick} 刻：它转身就把开关忘光了`,
        en: `Tick ${failTick}: It forgot the switch the moment it turned away`,
      },
      advice: {
        zh: "纯反射大脑记不住“门已经开了”。装一个「记忆格 (LATCH)」锁住状态，或靠超频大翅膀硬冲抢糖。",
        en: "A pure reflex brain forgets the switch. Add a LATCH to remember, or overpower it with speed.",
      },
      actionLabel: { zh: "回工坊加记忆格", en: "Add a LATCH" },
    };
  }

  // 5. Boss 房超时
  if (trace.roomId === "exp_r4_mother") {
    return {
      code: "MISSED_BOSS_OVERHEAT",
      tick: failTick,
      headline: {
        zh: `第 ${failTick} 刻：错过了机械蛛母的过热破防窗口`,
        en: `Tick ${failTick}: Missed the Broodmother's overheat window`,
      },
      advice: {
        zh: "蛛母变琥珀色时会发出过热信号（3 秒窗口）。趁机冲进内圈吃满 3 颗能量糖，或装撞角直接创它。",
        en: "When the boss glows amber (3s), dive in for the 3 energy cubes—or ram it with the horn.",
      },
      actionLabel: { zh: "调整大脑再挑战 Boss", en: "Tune brain & retry Boss" },
    };
  }

  return {
    code: "GENERIC_TIMEOUT",
    tick: failTick,
    headline: {
      zh: `第 ${failTick} 刻：差一点就吃完糖了`,
      en: `Tick ${failTick}: Almost cleared before the timer hit zero`,
    },
    advice: {
      zh: "拖动下方时间轴看看它在哪段路绕了远路，微调一只翅膀位置或换个战利品零件就能提速。",
      en: "Scrub the timeline to see where it detoured, then tweak one wing or swap a loot part.",
    },
    actionLabel: { zh: "回工坊微调一根线", en: "Tweak one wire" },
  };
}
