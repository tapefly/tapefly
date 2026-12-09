// sim/workshop/expedition-rooms.ts
// 单果蝇 PvE 远征：3 个房间 + 1 个机械蛛母 Boss 配置与确定性状态机

export interface Vec2 {
  x: number;
  y: number;
}

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PatrolSpiderSpec {
  id: string;
  a: Vec2;
  b: Vec2;
  speed: number;       // 单位/tick (60Hz)
  aggroRadius: number; // 进入半径后直线追击
}

export interface BossMotherSpec {
  center: Vec2;
  orbitRx: number;
  orbitRy: number;
  patrolTicks: number;     // 默认 150 (2.5s)
  windupTicks: number;     // 默认 30 (0.5s)
  overheatTicks: number;   // 默认 180 (3.0s)，期间 SWITCH_ACTIVE = 1
  projectileSpeed: number; // 丝球速度
  energySugarsToKill: number;
}

export interface ExpeditionRoomSpec {
  roomIndex: 0 | 1 | 2 | 3;
  id: string;
  title: { zh: string; en: string };
  brief: { zh: string; en: string };
  width: number;
  height: number;
  spawn: { x: number; y: number; angle: number };
  timeLimitTicks: number; // 60Hz
  walls: WallRect[];
  sugars: Vec2[];
  switchPad?: { x: number; y: number; r: number; openTicks: number };
  spiders: PatrolSpiderSpec[];
  boss?: BossMotherSpec;
  grantsLootDraft: boolean;
}

export const EXPEDITION_ROOMS: readonly ExpeditionRoomSpec[] = [
  {
    roomIndex: 0,
    id: "exp_r1_corridor",
    title: { zh: "房间 1 · 窄门寻糖", en: "Room 1 · Narrow Corridor" },
    brief: {
      zh: "两块错位挡板隔开 3 颗方糖。用复眼转向、防撞框乱弹或偏心配重画弧都能过。",
      en: "Two staggered walls guard 3 sugar cubes. Steer, bounce, or curve through.",
    },
    width: 24,
    height: 15,
    spawn: { x: 3, y: 7.5, angle: 0 },
    timeLimitTicks: 1500, // 25s
    walls: [
      { x: 9.5, y: 0, w: 1, h: 9.2 },
      { x: 15.5, y: 5.8, w: 1, h: 9.2 },
    ],
    sugars: [
      { x: 7, y: 12 },
      { x: 13, y: 3 },
      { x: 20.5, y: 7.5 },
    ],
    spiders: [],
    grantsLootDraft: true,
  },
  {
    roomIndex: 1,
    id: "exp_r2_patrol",
    title: { zh: "房间 2 · 蜘蛛巡逻区", en: "Room 2 · Spider Patrol" },
    brief: {
      zh: "两只蜘蛛守在糖道中间。接蛛感毛绕行、装撞角创晕，或丢假糖骗开它们。",
      en: "Two patrol spiders block the lane. Dodge with bristles, ram them, or drop a decoy.",
    },
    width: 24,
    height: 15,
    spawn: { x: 3, y: 7.5, angle: 0 },
    timeLimitTicks: 1800, // 30s
    walls: [{ x: 11.5, y: 5.5, w: 1, h: 4 }],
    sugars: [
      { x: 12, y: 2.5 },
      { x: 20.5, y: 11.5 },
    ],
    spiders: [
      { id: "sp1", a: { x: 8, y: 2.5 }, b: { x: 8, y: 12.5 }, speed: 0.085, aggroRadius: 3.2 },
      { id: "sp2", a: { x: 16.5, y: 12.5 }, b: { x: 16.5, y: 2.5 }, speed: 0.09, aggroRadius: 3.4 },
    ],
    grantsLootDraft: true,
  },
  {
    roomIndex: 2,
    id: "exp_r3_switch",
    title: { zh: "房间 3 · 延时机关房", en: "Room 3 · Timed Switch" },
    brief: {
      zh: "先撞一下右上角琥珀开关，左下角糖罩开启 5 秒。加记忆格 LATCH 或靠超频硬抢。",
      en: "Hit the amber switch to unlock the sugar vault for 5s. Use a LATCH or pure speed.",
    },
    width: 24,
    height: 15,
    spawn: { x: 3, y: 12, angle: -0.4 },
    timeLimitTicks: 2100, // 35s
    walls: [
      { x: 10, y: 6.5, w: 5, h: 1 },
    ],
    switchPad: { x: 20.5, y: 3, r: 1.1, openTicks: 300 },
    sugars: [
      { x: 5.5, y: 3.2 },
      { x: 19.5, y: 12 },
    ],
    spiders: [
      { id: "sp3", a: { x: 12.5, y: 9 }, b: { x: 12.5, y: 13.5 }, speed: 0.08, aggroRadius: 3.0 },
    ],
    grantsLootDraft: true,
  },
  {
    roomIndex: 3,
    id: "exp_r4_mother",
    title: { zh: "BOSS · 机械蛛母", en: "BOSS · Mecha Broodmother" },
    brief: {
      zh: "蛛母喷完 3 枚紫色丝球后会过热 3 秒（触发开关信号），趁机吃掉 3 颗能量糖击败它！",
      en: "After firing 3 silk orbs, the boss overheats for 3s (switch signal HIGH). Eat 3 energy cubes to win!",
    },
    width: 26,
    height: 16,
    spawn: { x: 3.5, y: 8, angle: 0 },
    timeLimitTicks: 3600, // 60s
    walls: [],
    sugars: [
      { x: 13, y: 3.2 },
      { x: 19.5, y: 8 },
      { x: 13, y: 12.8 },
    ],
    spiders: [],
    boss: {
      center: { x: 14, y: 8 },
      orbitRx: 3.2,
      orbitRy: 2.2,
      patrolTicks: 150,
      windupTicks: 30,
      overheatTicks: 180,
      projectileSpeed: 0.14,
      energySugarsToKill: 3,
    },
    grantsLootDraft: false,
  },
];

// === 机械蛛母确定性状态机 ===

export type BossPhase = "PATROL" | "WINDUP" | "OVERHEAT";

export interface BossProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  ttl: number;
}

export interface BossRuntimeState {
  x: number;
  y: number;
  phase: BossPhase;
  phaseTick: number;
  orbitTick: number;
  hpSugarsLeft: number;
  switchActive: boolean; // 直接映射到果蝇大脑的 SWITCH_ACTIVE 信号
  projectiles: BossProjectile[];
}

export function createBossState(spec: BossMotherSpec): BossRuntimeState {
  return {
    x: spec.center.x,
    y: spec.center.y,
    phase: "PATROL",
    phaseTick: 0,
    orbitTick: 0,
    hpSugarsLeft: spec.energySugarsToKill,
    switchActive: false,
    projectiles: [],
  };
}

/**
 * 纯确定性单步推进机械蛛母（固定 60Hz 调用）
 */
export function stepBossMother(
  state: BossRuntimeState,
  spec: BossMotherSpec,
  flyPos: Vec2,
  arenaW: number,
  arenaH: number
): void {
  const enraged = state.hpSugarsLeft <= 1;
  const speedMul = enraged ? 1.25 : 1.0;
  const patrolDur = enraged ? Math.floor(spec.patrolTicks * 0.8) : spec.patrolTicks;

  state.phaseTick += 1;

  if (state.phase === "PATROL") {
    state.switchActive = false;
    state.orbitTick += 1;
    // 8 字参数曲线（确定性步进）
    const theta = (state.orbitTick * 0.035 * speedMul);
    state.x = spec.center.x + Math.sin(theta) * spec.orbitRx;
    state.y = spec.center.y + Math.sin(theta * 2) * spec.orbitRy * 0.65;

    if (state.phaseTick >= patrolDur) {
      state.phase = "WINDUP";
      state.phaseTick = 0;
    }
  } else if (state.phase === "WINDUP") {
    state.switchActive = false;
    if (state.phaseTick >= spec.windupTicks) {
      // 发射 3 枚扇形紫色丝球（直指果蝇及 ±22°）
      const baseAngle = Math.atan2(flyPos.y - state.y, flyPos.x - state.x);
      const spread = (22 * Math.PI) / 180;
      for (const offset of [-spread, 0, spread]) {
        const a = baseAngle + offset;
        state.projectiles.push({
          x: state.x,
          y: state.y,
          vx: Math.cos(a) * spec.projectileSpeed * speedMul,
          vy: Math.sin(a) * spec.projectileSpeed * speedMul,
          r: 0.42,
          ttl: 240,
        });
      }
      state.phase = "OVERHEAT";
      state.phaseTick = 0;
      state.switchActive = true;
    }
  } else if (state.phase === "OVERHEAT") {
    state.switchActive = true;
    if (state.phaseTick >= spec.overheatTicks) {
      state.phase = "PATROL";
      state.phaseTick = 0;
      state.switchActive = false;
    }
  }

  // 更新丝球并清理越界/过期弹幕
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.ttl -= 1;
    if (p.ttl <= 0 || p.x < 0 || p.x > arenaW || p.y < 0 || p.y > arenaH) {
      state.projectiles.splice(i, 1);
    }
  }
}
