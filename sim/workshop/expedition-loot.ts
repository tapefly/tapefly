// sim/workshop/expedition-loot.ts
// 3 大流派 × 3 件 = 9 个改变物理与规则的 PvE 战利品零件 + 确定性 3 选 1 抽卡

export type BuildArchetype = "BRUTE" | "LOGIC" | "TRICKSTER";

export type LootEffectCode =
  | "RAM_STUN_SPIDER"   // 高速撞击弹飞小蜘蛛 120 ticks (2s)；Boss 过热期撞击直接震落能量糖
  | "OVERCLOCK_THRUST"  // 推力 1.6x，连续扇动 150 ticks 强制散热 48 ticks
  | "BOUNCE_WALL"       // 撞墙不损毁且 1.2x 镜面反弹
  | "WIDE_EYE_150"      // 复眼扇区 60° -> 150°，探测距离 +30%
  | "SPIDER_DIR_360"    // 360° 预警半径 +35% + 输出威胁左右方位位
  | "DUAL_LATCH"        // 提供双位记忆格且降低门数开销
  | "DECOY_SUGAR"       // AUX 输出位触发：原地丢持续 180 ticks 的假糖吸引蜘蛛
  | "PULSE_DASH"        // AUX 输出位触发：沿机头方向短距瞬移穿丝球 (CD 120 ticks)
  | "OFFSET_TORQUE";    // 轻重量强偏置力矩，支持 0 门物理画弧线邪道通关

export interface PveLootDef {
  id: string;
  archetype: BuildArchetype;
  name: { zh: string; en: string };
  /** 映射到现有 sim/workshop/parts.ts 中的基础零件类型以复用渲染与网格规则 */
  baseKind: "body" | "wingL" | "eye" | "spiderHair" | "memory" | "weight";
  massDelta: number;
  costDelta: number;
  effect: LootEffectCode;
  summary: { zh: string; en: string };
}

export const PVE_LOOT_POOL: readonly PveLootDef[] = [
  // === 暴力莽夫流 (BRUTE) ===
  {
    id: "ram_horn",
    archetype: "BRUTE",
    name: { zh: "重甲撞角", en: "Ramming Horn" },
    baseKind: "body",
    massDelta: 1.4,
    costDelta: 1,
    effect: "RAM_STUN_SPIDER",
    summary: {
      zh: "懒得接避障线？高速撞上去直接把巡逻蜘蛛创晕 2 秒。",
      en: "Skip dodge wiring: ram patrol spiders at speed to stun them for 2s.",
    },
  },
  {
    id: "overclock_wing",
    archetype: "BRUTE",
    name: { zh: "超频大翅膀", en: "Overclocked Wing" },
    baseKind: "wingL",
    massDelta: 0.4,
    costDelta: 1,
    effect: "OVERCLOCK_THRUST",
    summary: {
      zh: "1.6 倍暴走推力，但连续扇动 2.5 秒会强制过热停机 0.8 秒。",
      en: "1.6x thrust burst, but overheats for 0.8s after 2.5s of continuous burn.",
    },
  },
  {
    id: "bumper_frame",
    archetype: "BRUTE",
    name: { zh: "弹性防撞框", en: "Pinball Bumper" },
    baseKind: "body",
    massDelta: 0.8,
    costDelta: 1,
    effect: "BOUNCE_WALL",
    summary: {
      zh: "撞墙不坏反而 120% 弹性反弹，弹珠流瞎撞通关神器。",
      en: "No wall smash; bounces at 120% speed for pinball clears.",
    },
  },

  // === 精准逻辑流 (LOGIC) ===
  {
    id: "wide_eye",
    archetype: "LOGIC",
    name: { zh: "广角复眼", en: "Wide-Angle Eye" },
    baseKind: "eye",
    massDelta: 0.1,
    costDelta: 0,
    effect: "WIDE_EYE_150",
    summary: {
      zh: "150° 超大视野扇区，提前半秒锁定方糖并丝滑转向。",
      en: "150° vision cone spots sugar early for tight, low-gate paths.",
    },
  },
  {
    id: "hyper_hair",
    archetype: "LOGIC",
    name: { zh: "高敏蛛感毛", en: "Directional Bristle" },
    baseKind: "spiderHair",
    massDelta: 0.1,
    costDelta: 0,
    effect: "SPIDER_DIR_360",
    summary: {
      zh: "360° 扩大预警范围，并输出蜘蛛在左侧还是右侧的方向信号。",
      en: "Expanded 360° hazard radius plus a left/right threat direction bit.",
    },
  },
  {
    id: "dual_latch",
    archetype: "LOGIC",
    name: { zh: "双位记忆格", en: "Dual Latch Core" },
    baseKind: "memory",
    massDelta: 0.2,
    costDelta: 0,
    effect: "DUAL_LATCH",
    summary: {
      zh: "让果蝇记住机关是否踩过与上一次转向，彻底告别死循环。",
      en: "Holds two state bits so your fly remembers switches and stops looping.",
    },
  },

  // === 邪道整活流 (TRICKSTER) ===
  {
    id: "decoy_sac",
    archetype: "TRICKSTER",
    name: { zh: "假糖诱饵囊", en: "Decoy Sugar Sac" },
    baseKind: "body",
    massDelta: 0.3,
    costDelta: 1,
    effect: "DECOY_SUGAR",
    summary: {
      zh: "触发时原地丢一颗假糖，强制吸引周围蜘蛛去啃 3 秒。",
      en: "Drops a fake sugar cube that lures nearby spiders away for 3s.",
    },
  },
  {
    id: "pulse_jet",
    archetype: "TRICKSTER",
    name: { zh: "脉冲喷射口", en: "Pulse Dash Nozzle" },
    baseKind: "wingL",
    massDelta: 0.3,
    costDelta: 1,
    effect: "PULSE_DASH",
    summary: {
      zh: "触发瞬间向前短距闪现，可直接穿过 Boss 紫色丝球（冷却 2 秒）。",
      en: "Short forward blink that phases through boss silk projectiles (2s CD).",
    },
  },
  {
    id: "offset_weight",
    archetype: "TRICKSTER",
    name: { zh: "偏心配重块", en: "Eccentric Ballast" },
    baseKind: "weight",
    massDelta: 0.5,
    costDelta: 0,
    effect: "OFFSET_TORQUE",
    summary: {
      zh: "0 逻辑门邪道神器：靠纯物理单侧偏置画大圆弧扫荡培养皿。",
      en: "Zero-gate cheese: pure rotational bias sweeps the dish in wide arcs.",
    },
  },
];

/** 纯确定性 Mulberry32 PRNG，确保前后端与每日种子抽卡 100% 一致 */
export function mulberry32(seedNum: number): () => number {
  let a = seedNum >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeedString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 确定性战利品 3 选 1 抽卡：
 * 优先从三大流派各抽 1 个未解锁零件，保证每局都有清晰的流派分歧。
 */
export function draftThreeLoot(
  seed: string,
  roomIndex: number,
  ownedIds: readonly string[]
): PveLootDef[] {
  const owned = new Set(ownedIds);
  const rand = mulberry32(hashSeedString(`${seed}:loot:${roomIndex}`));
  const archetypes: BuildArchetype[] = ["BRUTE", "LOGIC", "TRICKSTER"];
  const picked: PveLootDef[] = [];

  for (const arch of archetypes) {
    const candidates = PVE_LOOT_POOL.filter(
      (item) => item.archetype === arch && !owned.has(item.id)
    );
    if (candidates.length > 0) {
      const idx = Math.floor(rand() * candidates.length);
      picked.push(candidates[idx]);
    }
  }

  // 若某流派已抽空，从剩余未拥有池补足至 3 个
  if (picked.length < 3) {
    const chosenIds = new Set(picked.map((p) => p.id));
    const rest = PVE_LOOT_POOL.filter(
      (item) => !owned.has(item.id) && !chosenIds.has(item.id)
    );
    while (picked.length < 3 && rest.length > 0) {
      const idx = Math.floor(rand() * rest.length);
      picked.push(rest.splice(idx, 1)[0]);
    }
  }

  return picked;
}
