import type { NandChipDef, PartDef, EnemyArchetype, TriggerEvent, ItemDef, CharacterDef, StatKey, Attrs } from "./types";

export const ARENA_RADIUS = 19.5;

/* ---------------------------------------------------------------------------
   Brotato pacing (the default "timer" mode)
   - square arena, no pillars; waves end when their timer runs out
   - enemies keep arriving in groups at random spots, each spot marked first
   - small fry die in 1-3 hits, so a wave is 30-120 kills, not 10-16
   - level-ups bank during the fight and are drafted when the wave ends
   - weapons aim at the nearest enemy in their own range and fire by themselves
   The older "clear" mode (round dish, pillars, quota) stays selectable.
   --------------------------------------------------------------------------- */
export type WaveMode = "timer" | "clear";
/** half the side of the square arena (world units) */
export const ARENA_HALF = 19.5;
export const SPAWN_WARN_SEC = 0.9;
export const SPAWN_MIN_DIST = 6.5;
/** small fry are much softer in timer mode: there are many more of them */
export const TIMER_HP_MULT: Record<string, number> = { mite: 0.5, charger: 0.7, scarab: 0.7, spitter: 0.6 };
export const TIMER_ELITE_MAX = 0.06;
/** the boss faces a far stronger build in timer mode (levels + 5x more kills) */
export const TIMER_BOSS_HP_MULT = 1.8;
/** kills for level n -> n+1: LEVEL_BASE_KILLS + LEVEL_STEP_KILLS * n */
export const LEVEL_BASE_KILLS = 15;
export const LEVEL_STEP_KILLS = 10;
/** where the weapons float around the fly, and how far each one auto-aims */
export const WEAPON_MOUNT_RADIUS = 1.15;
export const AUTO_AIM_RANGE: Record<string, number> = {
  needle_stinger: 13, twin_stinger: 11, acid_mortar: 14, arc_coil: 8, spore_shotgun: 7, sniper_needle: 22,
  wing_blade: 3.2, foreleg_claw: 2.6, proboscis_spear: 4.4, ovipositor_drill: 3.6, gfp_beam: 9,
};
export const AUTO_AIM_DEFAULT_RANGE = 12;

export interface TimerWaveTuning {
  durationSec: number;
  spawnEverySec: number;
  groupMin: number;
  groupMax: number;
  maxActive: number;
  /** enemy mix for timer mode (falls back to the wave spec's weights) */
  weights?: Partial<Record<EnemyArchetype, number>>;
  /** horde: extra swarmling packs; elite: elites are common */
  special?: "horde" | "elite";
  /** this wave ends when its boss dies (mini: a young MATRIARCH mid-run) */
  boss?: "mini" | "final";
  titleZh: string;
  titleEn: string;
  briefZh: string;
  briefEn: string;
}

/** The 12-wave timer campaign (Brotato runs are long; ours is ~9 minutes). */
export const TIMER_WAVES: TimerWaveTuning[] = [
  { durationSec: 20, spawnEverySec: 1.0, groupMin: 3, groupMax: 4, maxActive: 24, weights: { mite: 0.92, charger: 0.08 },
    titleZh: "第 1 波 · 培养皿增殖", titleEn: "Wave 1 · Dish Proliferation", briefZh: "成群幼螨涌来。只管走位，武器会自己开火。", briefEn: "Mites swarm in. Just move: your guns fire on their own." },
  { durationSec: 25, spawnEverySec: 1.0, groupMin: 3, groupMax: 4, maxActive: 30, weights: { mite: 0.6, swarmling: 0.2, charger: 0.2 },
    titleZh: "第 2 波 · 冲锋甲虫", titleEn: "Wave 2 · Charging Beetles", briefZh: "冲锋虫蓄力后直线冲撞——横向躲开，引它撞墙会眩晕。", briefEn: "Chargers wind up and ram in a line: sidestep, or bait them into a wall to stun them." },
  { durationSec: 30, spawnEverySec: 0.95, groupMin: 3, groupMax: 4, maxActive: 36, weights: { mite: 0.5, swarmling: 0.15, charger: 0.2, scarab: 0.15 },
    titleZh: "第 3 波 · 正面重盾", titleEn: "Wave 3 · Shield Wall", briefZh: "盾甲虫挡正面子弹。绕到侧后，或用电弧 / 酸液 / 穿透打它。", briefEn: "Scarabs block frontal shots. Flank them, or use arcs, acid or piercing." },
  { durationSec: 35, spawnEverySec: 0.85, groupMin: 3, groupMax: 5, maxActive: 46, special: "horde", weights: { mite: 0.35, swarmling: 0.35, charger: 0.15, spitter: 0.15 },
    titleZh: "第 4 波 · 虫潮", titleEn: "Wave 4 · Horde", briefZh: "大批蜂群幼虫涌入，一碰就死但数量惊人。范围武器的主场。", briefEn: "A flood of fragile swarmlings. Area weapons shine." },
  { durationSec: 40, spawnEverySec: 0.85, groupMin: 3, groupMax: 5, maxActive: 50, weights: { mite: 0.35, swarmling: 0.15, charger: 0.15, scarab: 0.1, spitter: 0.12, sniper: 0.13 },
    titleZh: "第 5 波 · 远程狙击", titleEn: "Wave 5 · Snipers", briefZh: "狙击虫远远瞄准你——看到红色瞄准线就横移。", briefEn: "Snipers aim from afar: when you see the red sight line, strafe." },
  { durationSec: 90, spawnEverySec: 1.3, groupMin: 3, groupMax: 4, maxActive: 30, boss: "mini", weights: { mite: 0.5, swarmling: 0.3, charger: 0.2 },
    titleZh: "第 6 波 · 幼年蛛母", titleEn: "Wave 6 · Young Matriarch", briefZh: "中期首领：幼年蛛母。打倒它本波结束。躲开扫射激光，等它散热口发亮时输出。", briefEn: "Mid-boss: the Young Matriarch. Down it to end the wave. Dodge the sweep, punish the glowing vent." },
  { durationSec: 45, spawnEverySec: 0.75, groupMin: 4, groupMax: 6, maxActive: 64, weights: { mite: 0.3, swarmling: 0.15, charger: 0.15, scarab: 0.1, spitter: 0.1, sniper: 0.11, brood: 0.04 },
    titleZh: "第 7 波 · 孵化母虫", titleEn: "Wave 7 · Brood Mothers", briefZh: "孵化母虫会不停生出幼虫——优先打掉它。", briefEn: "Brood mothers keep hatching swarmlings: kill them first." },
  { durationSec: 50, spawnEverySec: 0.75, groupMin: 4, groupMax: 6, maxActive: 66, special: "elite", weights: { mite: 0.3, swarmling: 0.1, charger: 0.15, scarab: 0.1, spitter: 0.1, sniper: 0.1, burrower: 0.15 },
    titleZh: "第 8 波 · 精英与钻地虫", titleEn: "Wave 8 · Elites & Burrowers", briefZh: "精英大量出现；钻地虫潜入地下，从你脚下钻出——看到地面裂开就跑。", briefEn: "Elites everywhere; burrowers dig under you — when the ground cracks, move." },
  { durationSec: 55, spawnEverySec: 0.7, groupMin: 4, groupMax: 6, maxActive: 72, weights: { mite: 0.25, swarmling: 0.15, charger: 0.12, scarab: 0.1, spitter: 0.1, sniper: 0.1, brood: 0.03, burrower: 0.1 },
    titleZh: "第 9 波 · 全兵种", titleEn: "Wave 9 · Combined Arms", briefZh: "所有虫种一起来。你的构筑该成型了。", briefEn: "Every species at once. Your build should be online by now." },
  { durationSec: 60, spawnEverySec: 0.6, groupMin: 5, groupMax: 7, maxActive: 80, special: "horde", weights: { mite: 0.25, swarmling: 0.35, charger: 0.1, spitter: 0.12, brood: 0.03, burrower: 0.1 },
    titleZh: "第 10 波 · 大虫潮", titleEn: "Wave 10 · Great Horde", briefZh: "满屏虫潮。", briefEn: "The dish fills up." },
  { durationSec: 60, spawnEverySec: 0.65, groupMin: 5, groupMax: 6, maxActive: 80, special: "elite", weights: { mite: 0.2, swarmling: 0.15, charger: 0.15, scarab: 0.12, spitter: 0.1, sniper: 0.12, brood: 0.03, burrower: 0.1 },
    titleZh: "第 11 波 · 精英集团", titleEn: "Wave 11 · Elite Pack", briefZh: "决战前最后一波。", briefEn: "The last wave before the end." },
  { durationSec: 150, spawnEverySec: 1.2, groupMin: 3, groupMax: 5, maxActive: 40, boss: "final", weights: { mite: 0.4, swarmling: 0.3, charger: 0.15, spitter: 0.15 },
    titleZh: "第 12 波 · 机械蛛母 MATRIARCH-08", titleEn: "Wave 12 · MATRIARCH-08", briefZh: "最终首领。打倒它就能流片。", briefEn: "The final boss. Down it to tape out." },
];
export const GRID_SIZE = 5;
export const CORE_X = 2;
export const CORE_Y = 2;
export const MAX_CHIPS = 4;

/**
 * Proof-of-Design economics, mirrored from TapeOut (C = A × max(d,1)³). A build
 * is "lightweight" — and earns the in-game overclock premium — when its PoD cost
 * stays at or below POD_COST_CAP. The cap is set so a lean, shallow starter-style
 * brain clears it while stacking deep/wide chips does not, which keeps the
 * "cheap = powerful" trade-off a real decision. POD_CHASSIS_AREA is the area a
 * single mounted part adds to A (TapeOut counts a LATCH as 6 NAND; a part is
 * cheaper than a latch, priced here at a small fixed area).
 */
export const POD_COST_CAP = 180;
export const POD_CHASSIS_AREA = 6;

/* ---------------------------------------------------------------------------
   V2 gameplay tuning (docs/GAMEPLAY-DESIGN-V2.md §4). One place to tune.
   --------------------------------------------------------------------------- */

/** Q overclock only works while the compiled netlist stays at or under this many NAND gates. */
export const GATE_BUDGET = 18;
/** Every this many kills, combat pauses for a three-card upgrade draft. */
export const DRAFT_EVERY_KILLS = 4;
/** Real NAND gates one draft pick adds to the netlist (one inverter-pair buffer stage). */
export const UPGRADE_GATES = 2;
/** Sugar granted for skipping a draft (keeps the gate budget a real choice). */
export const DRAFT_SKIP_SUGAR = 6;
/** Combo: kill or graze keeps the chain alive this long. */
export const COMBO_WINDOW_SEC = 3;
/** Combo multiplier = 1 + floor(combo / COMBO_STEP) * COMBO_STEP_BONUS, capped. */
export const COMBO_STEP = 3;
export const COMBO_STEP_BONUS = 0.25;
export const COMBO_MAX_MULT = 2.5;
/** Circuit synergy: a chip firing within this window of another chip hits harder. */
export const SYNERGY_WINDOW_SEC = 0.5;
export const SYNERGY_MULT = 1.4;
/** Chip upgrade per level. */
export const CHIP_UPGRADE_POWER = 1.25;
export const CHIP_UPGRADE_COOLDOWN = 0.85;
/** Overtime: after the grace cap, leftover enemies move and attack this much faster. */
export const OVERTIME_SPEED = 1.25;
/** Autopilot handicap: aim error (world units, +/-) and how stale its view of bullets is (s). */
export const AI_AIM_JITTER = 0.6;
export const AI_REACTION_SEC = 0.25;
/** How far the pilots try to keep from enemies: the autopilot plays closer (greedier) than a careful human. */
export const AI_KEEP_AWAY = 4.0;
export const EXPERT_KEEP_AWAY = 6.5;
/** A scarab's frontal shield cracks after soaking this many blocked hits (2 s stun, double damage). */
export const SHIELD_BREAK_HITS = 8;
export const SHIELD_BREAK_STUN_SEC = 2.0;
/** Enemy HP grows this much per wave (keeps the swarm in step with a growing build). */
export const ENEMY_HP_PER_WAVE = 0.5;
/** Enemy move speed and contact / bullet damage growth per wave. */
export const ENEMY_SPEED_PER_WAVE = 0.06;
export const ENEMY_DAMAGE_PER_WAVE = 0.2;
/** MATRIARCH-08 base HP (sized so a wave-5 build fights her for ~30-60 s). */
export const BOSS_HP = 14000;
/** Seconds into overtime before leftovers start withering (no wave can hang forever). */
export const OVERTIME_WITHER_AFTER_SEC = 45;
/** Fraction of max HP a withering enemy loses per second. */
export const OVERTIME_WITHER_RATE = 0.05;

/** The trigger events in netlist input-bit order. This ordering is part of the
    compiled interface: changing it changes every brain's bytes, so keep it in
    step with the TriggerEvent union in types.ts. */
export const TRIGGER_EVENTS: TriggerEvent[] = [
  "DASH_END",
  "GRAZE",
  "KILL",
  "SUGAR_PICKUP",
  "PROXIMITY_THREAT",
  "LOW_HP",
  "SHIELD_HIT",
];

export const PART_CATALOG: Record<string, PartDef> = {
  wing_blade: {
    id: "wing_blade", nameZh: "翅刃", nameEn: "Wing Blade", category: "weapon", rarity: "common", costSugar: 14, width: 1, height: 1, meshKind: "saw_wing",
    descZh: "把翅膀磨成刀，近身横扫一片。", descEn: "Wings honed to an edge: a wide close sweep.",
    stats: { damage: 32, fireRate: 1.7, critChance: 0.08 },
    dmgType: "melee", scale: 1.0, melee: { mode: "swing", range: 2.7, arc: 2.0 },
  },
  foreleg_claw: {
    id: "foreleg_claw", nameZh: "前足钳", nameEn: "Foreleg Claw", category: "weapon", rarity: "common", costSugar: 12, width: 1, height: 1, meshKind: "saw_wing",
    descZh: "前足钳子快速连抓，范围小但手快。", descEn: "Fast forelimb snaps: short reach, quick hands.",
    stats: { damage: 15, fireRate: 3.4, critChance: 0.12 },
    dmgType: "melee", scale: 0.6, melee: { mode: "swing", range: 2.0, arc: 1.5 },
  },
  proboscis_spear: {
    id: "proboscis_spear", nameZh: "口器长矛", nameEn: "Proboscis Lance", category: "weapon", rarity: "rare", costSugar: 20, width: 1, height: 1, meshKind: "stinger",
    descZh: "口器向前猛刺，一条线上的虫全穿。", descEn: "The proboscis lunges: everything in a line is skewered.",
    stats: { damage: 46, fireRate: 1.25, critChance: 0.1 },
    dmgType: "melee", scale: 1.2, melee: { mode: "thrust", range: 3.8, width: 0.9 },
  },
  ovipositor_drill: {
    id: "ovipositor_drill", nameZh: "产卵钻", nameEn: "Ovipositor Drill", category: "weapon", rarity: "rare", costSugar: 24, width: 1, height: 1, meshKind: "stinger",
    descZh: "产卵管当钻头，重刺穿甲。", descEn: "The ovipositor as a drill: heavy, armour-piercing thrusts.",
    stats: { damage: 60, fireRate: 0.9, critChance: 0.15, armorPierce: 1 },
    dmgType: "melee", scale: 1.6, melee: { mode: "thrust", range: 3.0, width: 1.1 },
  },
  yeast_turret: {
    id: "yeast_turret", nameZh: "酵母炮台", nameEn: "Yeast Turret", category: "weapon", rarity: "rare", costSugar: 20, width: 1, height: 1, meshKind: "capacitor",
    descZh: "在身边种下会自己开火的酵母炮台（最多 2 座）。", descEn: "Plants yeast turrets that shoot by themselves (up to 2).",
    stats: { damage: 10, fireRate: 0.25 },
    dmgType: "engineering", scale: 1.0, builds: "turret",
  },
  egg_mine: {
    id: "egg_mine", nameZh: "卵雷", nameEn: "Egg Mine", category: "weapon", rarity: "common", costSugar: 14, width: 1, height: 1, meshKind: "capacitor",
    descZh: "沿路产下卵雷，虫子踩上就炸（最多 8 颗）。", descEn: "Lays egg mines as you go; they burst under bugs (up to 8).",
    stats: { damage: 30, fireRate: 0.45 },
    dmgType: "engineering", scale: 2.0, builds: "mine",
  },
  drone_fly: {
    id: "drone_fly", nameZh: "侦察无人蝇", nameEn: "Drone Fly", category: "weapon", rarity: "rare", costSugar: 22, width: 1, height: 1, meshKind: "capacitor",
    descZh: "放出一只绕着你飞、自动射击的小无人蝇。", descEn: "A little drone fly that circles you and shoots.",
    stats: { damage: 7, fireRate: 1.0 },
    dmgType: "engineering", scale: 0.8, builds: "drone",
  },
  gfp_beam: {
    id: "gfp_beam", nameZh: "荧光光束", nameEn: "GFP Beam", category: "weapon", rarity: "rare", costSugar: 20, width: 1, height: 1, meshKind: "arc_coil",
    descZh: "绿色荧光蛋白聚成光束，一条线上全部灼伤。", descEn: "Green fluorescent protein focused into a beam that burns a whole line.",
    stats: { damage: 11, fireRate: 2.0, critChance: 0.05 },
    dmgType: "elemental", scale: 1.0,
  },
  spore_shotgun: {
    id: "spore_shotgun",
    nameZh: "孢子霰弹",
    nameEn: "Spore Shotgun",
    category: "weapon",
    rarity: "rare",
    costSugar: 16,
    width: 1,
    height: 1,
    meshKind: "stinger",
    descZh: "近距离一次喷出 5 颗孢子弹，贴脸清群。",
    descEn: "Five spores per blast at close range: a crowd clearer.",
    stats: { damage: 8, fireRate: 1.25, critChance: 0.05 },
    dmgType: "ranged", scale: 0.5,
  },
  sniper_needle: {
    id: "sniper_needle",
    nameZh: "狙击长针",
    nameEn: "Sniper Needle",
    category: "weapon",
    rarity: "rare",
    costSugar: 22,
    width: 1,
    height: 1,
    meshKind: "stinger",
    descZh: "射程极远、穿透 3 只，单发重伤高暴击。",
    descEn: "Very long range, pierces 3, heavy crit-prone shots.",
    stats: { damage: 42, fireRate: 0.8, critChance: 0.25, armorPierce: 0.6 },
    dmgType: "ranged", scale: 2.0,
  },
  needle_stinger: {
    id: "needle_stinger",
    nameZh: "精密毒针炮",
    nameEn: "Precision Stinger",
    category: "weapon",
    rarity: "common",
    costSugar: 10,
    width: 1,
    height: 1,
    meshKind: "stinger",
    descZh: "高频连射生物毒针，稳定压制虫群。",
    descEn: "High-cadence bio-needle cannon for sustained suppression.",
    stats: { damage: 14, fireRate: 4.8, critChance: 0.08 },
    dmgType: "ranged", scale: 1.0,
  },
  twin_stinger: {
    id: "twin_stinger",
    nameZh: "双联穿甲针",
    nameEn: "Twin Piercer",
    category: "weapon",
    rarity: "rare",
    costSugar: 18,
    width: 2,
    height: 1,
    meshKind: "stinger",
    descZh: "穿透目标并附带 40% 破甲伤害，有效击穿甲虫护盾。",
    descEn: "Piercing twin darts with 40% armor penetration.",
    stats: { damage: 19, fireRate: 3.4, critChance: 0.14, armorPierce: 0.4 },
    dmgType: "ranged", scale: 0.8,
  },
  saw_wing: {
    id: "saw_wing",
    nameZh: "环绕电锯盘",
    nameEn: "Orbital Saw Rotor",
    category: "weapon",
    rarity: "rare",
    costSugar: 19,
    width: 1,
    height: 2,
    meshKind: "saw_wing",
    descZh: "高速旋转切割近身敌人，附带强击退与高频暴击。",
    descEn: "Orbiting micro-saw that shreds close enemies with heavy knockback.",
    stats: { damage: 22, fireRate: 2.0, critChance: 0.18, orbitSaw: true },
    dmgType: "melee", scale: 1.0,
  },
  arc_coil: {
    id: "arc_coil",
    nameZh: "高压电弧线圈",
    nameEn: "Arc Tesla Coil",
    category: "weapon",
    rarity: "epic",
    costSugar: 26,
    width: 1,
    height: 1,
    meshKind: "arc_coil",
    descZh: "发射直接无视正面盾牌的链式高压电弧。",
    descEn: "Fires chain arcs that bypass frontal directional shields.",
    stats: { damage: 26, fireRate: 1.5, critChance: 0.15, armorPierce: 1.0 },
    dmgType: "elemental", scale: 1.0,
  },
  acid_mortar: {
    id: "acid_mortar",
    nameZh: "酸液迫击腺",
    nameEn: "Acid Lob Gland",
    category: "weapon",
    rarity: "rare",
    costSugar: 20,
    width: 1,
    height: 2,
    meshKind: "acid_mortar",
    descZh: "越过掩体与盾牌抛射腐蚀酸液，在琼脂表面留下持续毒池。",
    descEn: "Lobs corrosive mortar over shields, leaving persistent acid pools.",
    stats: { damage: 28, fireRate: 0.95, armorPierce: 0.85 },
    dmgType: "elemental", scale: 1.2,
  },
  chitin_plate: {
    id: "chitin_plate",
    nameZh: "几丁质复合甲",
    nameEn: "Chitin Carapace",
    category: "armor",
    rarity: "common",
    costSugar: 11,
    width: 1,
    height: 1,
    meshKind: "carapace",
    descZh: "最大生命 +28，提升近战拉扯容错。",
    descEn: "+28 Max HP for aggressive close-range maneuvering.",
    stats: { hp: 28 },
  },
  compound_optics: {
    id: "compound_optics",
    nameZh: "红宝石复眼阵列",
    nameEn: "Ruby Optics Array",
    category: "organ",
    rarity: "rare",
    costSugar: 16,
    width: 1,
    height: 1,
    meshKind: "compound_eye",
    descZh: "全武器暴击率 +14%，暴击触发显著顿帧与充能。",
    descEn: "+14% global crit rate; crits accelerate overclock charge.",
    stats: { critChance: 0.14 },
  },
  vector_thruster: {
    id: "vector_thruster",
    nameZh: "矢量冲刺翼膜",
    nameEn: "Vector Dash Membrane",
    category: "organ",
    rarity: "common",
    costSugar: 14,
    width: 2,
    height: 1,
    meshKind: "thruster",
    descZh: "移动速度 +14%，冲刺冷却缩短 16%。",
    descEn: "+14% move speed and -16% dash cooldown.",
    stats: { speed: 1.35, dashCdMult: 0.84 },
  },
  flux_capacitor: {
    id: "flux_capacitor",
    nameZh: "琼脂稳压电容",
    nameEn: "Agar Flux Capacitor",
    category: "organ",
    rarity: "epic",
    costSugar: 24,
    width: 1,
    height: 1,
    meshKind: "capacitor",
    descZh: "全武器攻速 +18%，最大生命 +15。",
    descEn: "+18% global fire rate and +15 Max HP.",
    stats: { fireRate: 0.8, hp: 15 },
  },
};

export const CHIP_CATALOG: Record<string, NandChipDef> = {
  dash_arc: {
    id: "dash_arc",
    nameZh: "冲刺放电核",
    nameEn: "Dash-End Arc Core",
    rarity: "common",
    gates: 4,
    depth: 2,
    costSugar: 14,
    event: "DASH_END",
    action: "CHAIN_LIGHTNING",
    cooldownSec: 0.55,
    power: 34,
    descZh: "[冲刺结束] 释放 360° 高压电弧，跳跃击中最多 4 个目标并无视正面盾。",
    descEn: "[On Dash End] Discharges 360-deg chain lightning across up to 4 targets, bypassing shields.",
  },
  prox_shield: {
    id: "prox_shield",
    nameZh: "贴脸自盾核",
    nameEn: "Proximity Nano-Shield",
    rarity: "common",
    gates: 5,
    depth: 3,
    costSugar: 15,
    event: "PROXIMITY_THREAT",
    action: "NANO_SHIELD",
    cooldownSec: 4.5,
    power: 28,
    descZh: "[危险迫近] 自动展开 28 点纳米护盾并推开近身虫潮。",
    descEn: "[On Proximity Threat] Deploys a 28-pt nano-shield and repels nearby swarmers.",
  },
  kill_acid: {
    id: "kill_acid",
    nameZh: "击杀毒爆核",
    nameEn: "Kill Acid-Nova Core",
    rarity: "rare",
    gates: 5,
    depth: 3,
    costSugar: 18,
    event: "KILL",
    action: "ACID_NOVA",
    cooldownSec: 0.35,
    power: 24,
    descZh: "[击杀目标] 尸体爆裂为腐蚀毒池，连锁引爆密集虫群。",
    descEn: "[On Kill] Ruptures enemy chassis into a corrosive acid pool.",
  },
  sugar_missile: {
    id: "sugar_missile",
    nameZh: "吸糖导弹核",
    nameEn: "Sugar-Seeker Core",
    rarity: "rare",
    gates: 4,
    depth: 2,
    costSugar: 17,
    event: "SUGAR_PICKUP",
    action: "HOMING_STINGERS",
    cooldownSec: 0.28,
    power: 20,
    descZh: "[拾取翡翠糖] 自动齐射 2 枚追踪穿甲毒刺。",
    descEn: "[On Sugar Pickup] Launches 2 homing armor-piercing stingers.",
  },
  ref_graze_counter: {
    id: "ref_graze_counter",
    nameZh: "[REF] 6门擦弹反击核",
    nameEn: "[REF] 6-Gate Graze Counter",
    rarity: "ref",
    gates: 6,
    depth: 3,
    costSugar: 22,
    event: "GRAZE",
    action: "GRAZE_COUNTER_SURGE",
    cooldownSec: 0.45,
    power: 44,
    refAuthor: "0x7aF...c91E",
    royaltyBps: 1500,
    descZh: "[冲刺擦弹] 立即返还 55% 冲刺冷却，并向弹幕发射者回敬高压反击雷。",
    descEn: "[On Dash Graze] Refunds 55% dash cooldown and strikes attackers with a counter-bolt.",
  },
  low_hp_overclock: {
    id: "low_hp_overclock",
    nameZh: "濒死超频核",
    nameEn: "Adrenaline Overclock",
    rarity: "epic",
    gates: 5,
    depth: 3,
    costSugar: 21,
    event: "LOW_HP",
    action: "OVERCLOCK_PULSE",
    cooldownSec: 8.0,
    power: 45,
    descZh: "[生命 < 40%] 瞬间注入 45% 超频能量并恢复 18 护盾。",
    descEn: "[On HP < 40%] Injects 45% overclock charge and restores 18 shield.",
  },
  shield_vent: {
    id: "shield_vent",
    nameZh: "破盾反震核",
    nameEn: "Shield Thermal Vent",
    rarity: "rare",
    gates: 4,
    depth: 2,
    costSugar: 16,
    event: "SHIELD_HIT",
    action: "THERMAL_VENT",
    cooldownSec: 1.4,
    power: 32,
    descZh: "[护盾受击] 向四周喷射热能冲击波，击晕附近敌虫 1.1 秒。",
    descEn: "[On Shield Hit] Emits a thermal shockwave that stuns nearby enemies for 1.1s.",
  },
};

export interface WaveSpec {
  wave: number;
  titleZh: string;
  titleEn: string;
  briefZh: string;
  briefEn: string;
  /** grace cap (s): after it no more spawns, and leftovers speed up; the wave still has to be cleared */
  durationSec: number;
  /** total enemies the wave spawns (the boss is extra); the wave ends when all are dead */
  spawnQuota: number;
  /** enemies arrive in packs from one side (Brotato-style groups), between these sizes */
  packMin: number;
  packMax: number;
  /** seconds between packs */
  spawnIntervalSec: number;
  maxActive: number;
  bossWave?: boolean;
  weights: Partial<Record<EnemyArchetype, number>>;
}

export const WAVE_SPECS: WaveSpec[] = [
  {
    wave: 1,
    titleZh: "第 1 波 · 培养皿增殖",
    titleEn: "Wave 1 · Dish Proliferation",
    briefZh: "成群幼螨涌来，还有首批冲锋甲虫。引它撞墙会眩晕破防。",
    briefEn: "Swarm mites and early chargers. Bait a charger into a wall to stun it.",
    durationSec: 20,
    spawnQuota: 10,
    packMin: 2,
    packMax: 3,
    spawnIntervalSec: 3.3,
    maxActive: 8,
    weights: { mite: 0.88, charger: 0.12 },
  },
  {
    wave: 2,
    titleZh: "第 2 波 · 正面重盾压境",
    titleEn: "Wave 2 · Frontal Shield Phalanx",
    briefZh: "盾甲虫正面弹反普通子弹。冲刺绕背击杀，或用电弧 / 酸液直接穿透。",
    briefEn: "Shield scarabs deflect frontal shots. Dash behind them or bypass with arcs and acid.",
    durationSec: 28,
    spawnQuota: 12,
    packMin: 2,
    packMax: 3,
    spawnIntervalSec: 2.6,
    maxActive: 13,
    weights: { mite: 0.42, charger: 0.28, scarab: 0.30 },
  },
  {
    wave: 3,
    titleZh: "第 3 波 · 酸液交叉火力",
    titleEn: "Wave 3 · Corrosive Crossfire",
    briefZh: "远射酸虫投掷毒球封走位。走位躲开毒球，冲刺擦弹触发反击电路。",
    briefEn: "Acid spitters deny ground with lobbed orbs. Keep moving and dash-graze bullets for counter procs.",
    durationSec: 30,
    spawnQuota: 14,
    packMin: 2,
    packMax: 4,
    spawnIntervalSec: 2.8,
    maxActive: 15,
    weights: { mite: 0.32, charger: 0.22, scarab: 0.22, spitter: 0.24 },
  },
  {
    wave: 4,
    titleZh: "第 4 波 · 复合高压围剿",
    titleEn: "Wave 4 · Composite Swarm Pressure",
    briefZh: "全兵种混编高压冲锋。蓄满 Q 键超频爆发清理盾阵与后排酸虫。",
    briefEn: "Full mixed-archetype wave. Trigger Q Overclock to crack shield formations.",
    durationSec: 32,
    spawnQuota: 16,
    packMin: 3,
    packMax: 4,
    spawnIntervalSec: 2.8,
    maxActive: 17,
    weights: { mite: 0.28, charger: 0.26, scarab: 0.24, spitter: 0.22 },
  },
  {
    wave: 5,
    titleZh: "第 5 波 · 机械蛛母 MATRIARCH-08",
    titleEn: "Wave 5 · Mech-Spider MATRIARCH-08",
    briefZh: "双激光扫射 + 抛物线毒球。等待其散热口过热发亮时全力输出双倍伤害。",
    briefEn: "Dual sweeping lasers and acid mortars. Punish the glowing abdominal overheat vent for 2x damage.",
    durationSec: 90,
    spawnQuota: 6,
    packMin: 2,
    packMax: 2,
    spawnIntervalSec: 6.0,
    maxActive: 7,
    bossWave: true,
    weights: { mite: 0.65, charger: 0.35 },
  },
];


/* ---------------------------------------------------------------------------
   Builds: attributes, items, weapon tiers & classes, characters, danger
   --------------------------------------------------------------------------- */
export const STAT_KEYS: StatKey[] = ["maxHp", "regen", "lifesteal", "damage", "melee", "ranged", "elemental", "engineering", "attackSpeed", "crit", "range", "armor", "dodge", "speed", "luck", "harvest", "logic", "pickup"];
export const ZERO_ATTRS = (): Attrs => ({ maxHp: 0, regen: 0, lifesteal: 0, damage: 0, melee: 0, ranged: 0, elemental: 0, engineering: 0, attackSpeed: 0, crit: 0, range: 0, armor: 0, dodge: 0, speed: 0, luck: 0, harvest: 0, logic: 0, pickup: 0 });
export const STAT_INFO: Record<StatKey, { zh: string; en: string; pct?: boolean; descZh: string; descEn: string; step: number }> = {
  maxHp: { zh: "最大生命", en: "Max HP", descZh: "生命上限", descEn: "Max HP", step: 5 },
  regen: { zh: "生命再生", en: "HP Regen", descZh: "每点每秒回 0.12", descEn: "0.12 HP/s per point", step: 2 },
  lifesteal: { zh: "吸血", en: "Life Steal", pct: true, descZh: "命中时按概率回 1 血", descEn: "chance to heal 1 on hit", step: 2 },
  damage: { zh: "伤害", en: "Damage", pct: true, descZh: "所有武器伤害", descEn: "all weapon damage", step: 5 },
  attackSpeed: { zh: "攻速", en: "Attack Speed", pct: true, descZh: "武器射速", descEn: "weapon fire rate", step: 5 },
  crit: { zh: "暴击", en: "Crit", pct: true, descZh: "暴击率（1.65 倍）", descEn: "crit chance (x1.65)", step: 3 },
  range: { zh: "射程", en: "Range", descZh: "自动瞄准范围，每 10 点 +1", descEn: "auto-aim reach, +1 per 10", step: 15 },
  armor: { zh: "护甲", en: "Armor", descZh: "减少受到的伤害", descEn: "reduces damage taken", step: 2 },
  dodge: { zh: "闪避", en: "Dodge", pct: true, descZh: "完全躲开一击（上限 60%）", descEn: "ignore a hit (cap 60%)", step: 3 },
  speed: { zh: "移速", en: "Speed", pct: true, descZh: "移动速度", descEn: "move speed", step: 3 },
  luck: { zh: "幸运", en: "Luck", descZh: "商店稀有度、掉落回血果和道具箱", descEn: "shop rarity, fruit & crate drops", step: 5 },
  harvest: { zh: "收获", en: "Harvesting", descZh: "每波结束得这么多糖，并逐波增长", descEn: "sugar at each wave's end, grows", step: 5 },
  logic: { zh: "逻辑", en: "Logic", pct: true, descZh: "NAND 芯片威力与冷却", descEn: "NAND chip power & cooldown", step: 8 },
  pickup: { zh: "拾取范围", en: "Pickup", descZh: "糖的吸取距离，每 10 点 +1", descEn: "sugar magnet reach, +1 per 10", step: 15 },
  melee: { zh: "近战伤害", en: "Melee Dmg", descZh: "加到近战武器（翅刃、口器、前足、旋锯）", descEn: "added to melee weapons", step: 2 },
  ranged: { zh: "远程伤害", en: "Ranged Dmg", descZh: "加到远程武器（毒针、霰弹、狙击）", descEn: "added to ranged weapons", step: 2 },
  elemental: { zh: "元素伤害", en: "Elemental Dmg", descZh: "加到电弧、酸液、荧光光束和爆炸", descEn: "added to arcs, acid, beams, blasts", step: 2 },
  engineering: { zh: "工程", en: "Engineering", descZh: "加到炮台、卵雷、无人蝇", descEn: "added to turrets, mines, drones", step: 2 },
};

/** weapon tiers I..IV: damage, fire-rate and price multipliers */
export const WEAPON_TIER_DAMAGE = [1, 1.6, 2.5, 3.8];
export const WEAPON_TIER_RATE = [1, 1.08, 1.16, 1.26];
export const WEAPON_TIER_PRICE = [1, 2, 3.6, 6];
/** weapon classes: owning n >= 2 weapons of a class gives (n - 1) x the bonus */
export const WEAPON_CLASS: Record<string, "sting" | "blade" | "bio" | "arc" | "nest"> = {
  wing_blade: "blade",
  foreleg_claw: "blade",
  proboscis_spear: "blade",
  ovipositor_drill: "blade",
  yeast_turret: "nest",
  egg_mine: "nest",
  drone_fly: "nest",
  gfp_beam: "arc",
  needle_stinger: "sting",
  twin_stinger: "sting",
  sniper_needle: "sting",
  saw_wing: "blade",
  acid_mortar: "bio",
  spore_shotgun: "bio",
  arc_coil: "arc",
};
export const CLASS_INFO: Record<"sting" | "blade" | "bio" | "arc" | "nest", { zh: string; en: string; bonus: Partial<Attrs> }> = {
  sting: { zh: "针刺", en: "Sting", bonus: { crit: 4, ranged: 1 } },
  blade: { zh: "刃器", en: "Blade", bonus: { melee: 2, armor: 1, lifesteal: 2 } },
  bio: { zh: "生化", en: "Bio", bonus: { damage: 6 } },
  arc: { zh: "电光", en: "Arc", bonus: { elemental: 2, logic: 8 } },
  nest: { zh: "筑巢", en: "Nest", bonus: { engineering: 2 } },
};
export const MAX_WEAPONS = 6;

const it = (id: string, nameZh: string, nameEn: string, tier: 1 | 2 | 3 | 4, price: number, mods: Partial<Attrs>, maxStack?: number): ItemDef => ({ id, nameZh, nameEn, tier, price, mods, maxStack });
/** Items: most good things cost something, like Brotato's. */
export const ITEM_CATALOG: Record<string, ItemDef> = Object.fromEntries(
  [
    // tier I
    it("chitin_chip", "甲壳碎片", "Chitin Chip", 1, 14, { armor: 2 }),
    it("sugar_cube", "方糖", "Sugar Cube", 1, 14, { maxHp: 8 }),
    it("wing_wax", "翅膀蜡", "Wing Wax", 1, 15, { speed: 6 }),
    it("sharp_bristle", "尖刚毛", "Sharp Bristle", 1, 16, { damage: 6 }),
    it("twitch_muscle", "快肌纤维", "Twitch Fiber", 1, 16, { attackSpeed: 6 }),
    it("lens_drop", "复眼液", "Lens Drop", 1, 15, { crit: 4 }),
    it("antenna_tip", "触角尖", "Antenna Tip", 1, 14, { range: 20 }),
    it("yeast_jar", "酵母罐", "Yeast Jar", 1, 15, { regen: 3 }),
    it("clover_spore", "四叶孢子", "Clover Spore", 1, 14, { luck: 8 }),
    it("nectar_pouch", "花蜜囊", "Nectar Pouch", 1, 16, { harvest: 6 }),
    it("magnet_hair", "磁感毛", "Magnet Hair", 1, 12, { pickup: 30 }),
    it("logic_bead", "逻辑珠", "Logic Bead", 1, 16, { logic: 10 }),
    // tier II
    it("fang_ring", "獠牙环", "Fang Ring", 2, 32, { lifesteal: 4, maxHp: -4 }),
    it("heavy_shell", "重型背甲", "Heavy Shell", 2, 30, { armor: 4, speed: -4 }),
    it("adrenal_gland", "肾上腺", "Adrenal Gland", 2, 34, { attackSpeed: 12, maxHp: -5 }),
    it("glass_wings", "琉璃翅", "Glass Wings", 2, 30, { dodge: 8, armor: -1 }),
    it("venom_sac", "毒囊", "Venom Sac", 2, 34, { damage: 12, regen: -2 }),
    it("long_antenna", "长触角", "Long Antenna", 2, 28, { range: 35, attackSpeed: -3 }),
    it("fat_body", "脂肪体", "Fat Body", 2, 30, { maxHp: 18, speed: -3 }),
    it("gold_pollen", "金花粉", "Gold Pollen", 2, 32, { harvest: 12, damage: -3 }),
    it("nand_socket", "NAND 插座", "NAND Socket", 2, 34, { logic: 20, crit: 2 }),
    it("lucky_spot", "幸运斑", "Lucky Spot", 2, 30, { luck: 15, crit: 2 }),
    // tier III
    it("berserk_gland", "狂暴腺", "Berserk Gland", 3, 58, { damage: 22, armor: -3 }),
    it("titan_carapace", "巨人甲", "Titan Carapace", 3, 60, { armor: 8, maxHp: 15, attackSpeed: -8 }),
    it("hunter_eyes", "猎手复眼", "Hunter Eyes", 3, 58, { crit: 12, range: 25 }),
    it("vampire_proboscis", "吸血口器", "Vampire Proboscis", 3, 62, { lifesteal: 9, regen: 3 }),
    it("jet_glands", "喷射腺", "Jet Glands", 3, 55, { speed: 15, dodge: 6, maxHp: -8 }),
    it("overclock_core", "超频内核", "Overclock Core", 3, 64, { attackSpeed: 22, damage: -6 }),
    it("logic_array", "逻辑阵列", "Logic Array", 3, 60, { logic: 40, damage: 6 }),
    it("queen_jelly", "蜂王浆", "Queen Jelly", 3, 56, { maxHp: 25, regen: 6 }, 2),
    // tier IV
    it("apex_predator", "顶级掠食者", "Apex Predator", 4, 100, { damage: 30, attackSpeed: 15, crit: 8, maxHp: -15 }, 1),
    it("immortal_jelly", "不朽胶质", "Immortal Jelly", 4, 95, { maxHp: 40, armor: 6, regen: 8, speed: -6 }, 1),
    it("phantom_wings", "幻影翅", "Phantom Wings", 4, 100, { dodge: 20, speed: 18, armor: -4 }, 1),
    it("golden_genome", "黄金基因组", "Golden Genome", 4, 90, { luck: 40, harvest: 25 }, 1),
    it("singularity_gate", "奇点门", "Singularity Gate", 4, 105, { logic: 80, damage: 10, attackSpeed: -10 }, 1),
    it("leg_spur", "足刺", "Leg Spur", 1, 14, { melee: 2 }),
    it("needle_oil", "针油", "Needle Oil", 1, 14, { ranged: 2 }),
    it("glow_gland", "发光腺", "Glow Gland", 1, 14, { elemental: 2 }),
    it("silk_spinneret", "吐丝器", "Silk Spinneret", 1, 14, { engineering: 2 }),
    it("mantis_arm", "螳臂", "Mantis Arm", 2, 32, { melee: 5, attackSpeed: -3 }),
    it("compound_scope", "复眼瞄具", "Compound Scope", 2, 32, { ranged: 4, range: 15 }),
    it("ion_wing", "离子翅", "Ion Wing", 2, 32, { elemental: 4, speed: 4 }),
    it("hive_blueprint", "蜂巢蓝图", "Hive Blueprint", 2, 32, { engineering: 5, damage: -4 }),
    it("thorax_engine", "胸节引擎", "Thorax Engine", 3, 58, { melee: 6, ranged: 6, maxHp: -6 }),
    { id: "spore_bomb", nameZh: "爆裂孢子囊", nameEn: "Spore Bomb", tier: 2, price: 34, mods: { elemental: 1 }, effect: "spore_bomb", descZh: "击杀时 20% 几率炸开孢子（范围伤害，吃元素）", descEn: "Kills have a 20% chance to burst into spores (area, scales with elemental)" } as ItemDef,
    { id: "nest_beacon", nameZh: "筑巢信标", nameEn: "Nest Beacon", tier: 2, price: 36, mods: { engineering: 2 }, effect: "nest_beacon", descZh: "每波开始免费种下 1 座酵母炮台", descEn: "Each wave starts with a free yeast turret" } as ItemDef,
    { id: "egg_layer", nameZh: "产卵器", nameEn: "Egg Layer", tier: 2, price: 30, mods: { engineering: 1 }, effect: "egg_layer", descZh: "每 8 秒自动产下 1 颗卵雷", descEn: "Lays an egg mine every 8 s" } as ItemDef,
    { id: "sugar_hoard", nameZh: "糖仓", nameEn: "Sugar Hoard", tier: 2, price: 30, mods: {}, effect: "sugar_hoard", descZh: "手里每有 10 糖 +1% 伤害（最多 +40%）", descEn: "+1% damage per 10 sugar held (max +40%)", maxStack: 1 } as ItemDef,
    { id: "honey_comb", nameZh: "储蜜巢", nameEn: "Honey Comb", tier: 2, price: 28, mods: { harvest: 3 }, effect: "interest", descZh: "每波结束时，手里的糖生 12% 利息（最多 40）", descEn: "At each wave's end, held sugar earns 12% interest (max 40)", maxStack: 1 } as ItemDef,
    { id: "thorn_shell", nameZh: "刺甲", nameEn: "Thorn Shell", tier: 2, price: 32, mods: { armor: 2 }, effect: "thorns", descZh: "受伤时反击周围敌人（10 + 护甲×3）", descEn: "When hit, strike back at nearby bugs (10 + 3 x armor)" } as ItemDef,
    { id: "static_antenna", nameZh: "静电触角", nameEn: "Static Antenna", tier: 2, price: 30, mods: { elemental: 1 }, effect: "static", descZh: "每次拾糖，电一下最近的虫（6 + 元素）", descEn: "Every sugar picked up zaps the nearest bug (6 + elemental)" } as ItemDef,
    { id: "acid_mist", nameZh: "酸雾腺", nameEn: "Acid Mist", tier: 3, price: 56, mods: { pickup: 20 }, effect: "acid_aura", descZh: "拾取范围一半内的虫持续受酸蚀伤害", descEn: "Bugs inside half your pickup range take steady acid damage" } as ItemDef,
    { id: "drone_hive", nameZh: "无人蝇巢", nameEn: "Drone Hive", tier: 3, price: 60, mods: { engineering: 3 }, effect: "drone", descZh: "多一只绕身飞行、自动射击的无人蝇", descEn: "One more drone fly circling and shooting" } as ItemDef,
    { id: "frenzy_gland", nameZh: "狂热腺", nameEn: "Frenzy Gland", tier: 2, price: 34, mods: {}, effect: "frenzy", descZh: "本波每击杀 1 只 +0.5% 攻速（最多 +40%，每波清零）", descEn: "+0.5% attack speed per kill this wave (max +40%, resets)", maxStack: 1 } as ItemDef,
    { id: "lucky_lens", nameZh: "幸运晶体", nameEn: "Lucky Crystal", tier: 1, price: 18, mods: { luck: 3 }, effect: "lucky_crit", descZh: "暴击时 15% 几率掉 1 糖", descEn: "Crits have a 15% chance to drop sugar" } as ItemDef,
    { id: "frost_eye", nameZh: "冰霜复眼", nameEn: "Frost Eye", tier: 2, price: 32, mods: { crit: 2 }, effect: "frost", descZh: "命中 12% 几率冻慢敌人 2 秒", descEn: "Hits have a 12% chance to slow a bug for 2 s" } as ItemDef,
    { id: "venom_gland", nameZh: "剧毒腺", nameEn: "Venom Gland", tier: 2, price: 32, mods: { elemental: 1 }, effect: "venom", descZh: "命中 15% 几率叠一层毒（每 0.5 秒掉血）", descEn: "Hits have a 15% chance to add a poison stack" } as ItemDef,
    { id: "berserk_blood", nameZh: "狂暴血", nameEn: "Berserk Blood", tier: 3, price: 56, mods: { maxHp: 5 }, effect: "berserk", descZh: "生命低于 50% 时 +35% 伤害、+20% 攻速", descEn: "Below 50% HP: +35% damage, +20% attack speed", maxStack: 1 } as ItemDef,
    { id: "chitin_battery", nameZh: "甲壳电池", nameEn: "Chitin Battery", tier: 2, price: 30, mods: { armor: 1 }, effect: "battery", descZh: "每波开始 +40 护盾，护盾上限 +20", descEn: "Each wave starts with +40 shield; max shield +20" } as ItemDef,
    { id: "afterburner", nameZh: "尾焰腺", nameEn: "Afterburner", tier: 2, price: 32, mods: { speed: 3 }, effect: "afterburner", descZh: "冲刺穿过的虫受到灼烧（25 + 元素×1.5）", descEn: "Bugs you dash through burn (25 + 1.5 x elemental)" } as ItemDef,
    { id: "bounty_nose", nameZh: "赏金嗅觉", nameEn: "Bounty Nose", tier: 2, price: 30, mods: { luck: 5 }, effect: "bounty", descZh: "精英和首领掉 2 倍糖，道具箱几率翻倍", descEn: "Elites and bosses drop 2x sugar; crate chance x2", maxStack: 1 } as ItemDef,
    { id: "cocoon", nameZh: "茧化", nameEn: "Cocoon", tier: 2, price: 28, mods: { maxHp: 4 }, effect: "cocoon", descZh: "每波开始 5 秒内受到伤害 -60%", descEn: "First 5 s of each wave: take 60% less damage", maxStack: 1 } as ItemDef,
    { id: "hive_mind", nameZh: "蜂群意志", nameEn: "Hive Mind", tier: 3, price: 58, mods: {}, effect: "hive_mind", descZh: "每持有 1 把武器 +4% 伤害", descEn: "+4% damage per weapon owned", maxStack: 1 } as ItemDef,
    { id: "split_needle", nameZh: "分裂针", nameEn: "Split Needle", tier: 3, price: 56, mods: { ranged: 2 }, effect: "split", descZh: "远程命中 12% 几率分裂出 2 根针", descEn: "Ranged hits have a 12% chance to split into 2 needles" } as ItemDef,
    { id: "rot_acid", nameZh: "腐尸酸", nameEn: "Rot Acid", tier: 2, price: 30, mods: { elemental: 1 }, effect: "acid_corpse", descZh: "击杀 15% 几率留下一滩酸液", descEn: "Kills have a 15% chance to leave an acid pool" } as ItemDef,
  ].map((d) => [d.id, d])
);

/** Starting characters: each changes one rule, like Brotato's. */
export const CHARACTER_CATALOG: Record<string, CharacterDef> = {
  standard: {
    id: "standard", nameZh: "野生型果蝇", nameEn: "Wild-type Fly",
    descZh: "红眼、黄褐身、两片翅——实验室的标准品系，没有特点也没有弱点。", descEn: "Red eyes, tan body, two wings: the lab's standard strain. No quirks.",
    mods: {}, startWeapons: ["needle_stinger"], startParts: ["vector_thruster"], startChips: ["dash_arc"], rules: {},
  },
  brute: {
    id: "brute", nameZh: "黑檀体突变", nameEn: "Ebony Mutant",
    descZh: "+40 生命 +5 护甲，自带旋锯；移速 -12%，冲刺冷却 +50%。", descEn: "+40 HP, +5 armor, starts with a saw; -12% speed, dash cooldown +50%.",
    mods: { maxHp: 40, armor: 5, speed: -12 }, startWeapons: ["saw_wing", "needle_stinger"], startParts: [], startChips: [], rules: { dashCdMult: 1.5 },
  },
  logician: {
    id: "logician", nameZh: "蘑菇体增强", nameEn: "Mushroom-Body Fly",
    descZh: "+40 逻辑，门数预算 26，开局两块芯片；武器伤害 -18%。", descEn: "+40 logic, 26-gate budget, two starting chips; weapon damage -18%.",
    mods: { logic: 40, damage: -18 }, startWeapons: ["needle_stinger"], startParts: [], startChips: ["dash_arc", "kill_acid"], rules: { gateBudget: 26 },
  },
  rogue: {
    id: "rogue", nameZh: "黄体突变", nameEn: "Yellow Mutant",
    descZh: "+20% 闪避 +15% 移速 +8% 暴击，双联针刺开局；最大生命 -45。", descEn: "+20% dodge, +15% speed, +8% crit, twin stinger; -45 max HP.",
    mods: { dodge: 20, speed: 15, crit: 8, maxHp: -45 }, startWeapons: ["twin_stinger"], startParts: [], startChips: ["dash_arc"], rules: {},
  },
  lone: {
    id: "lone", nameZh: "棒眼突变", nameEn: "Bar-eye Mutant",
    descZh: "只能装 1 把武器；武器伤害 ×2.5，攻速 +40%，子弹多穿透 2 只。", descEn: "One weapon only; weapon damage x2.5, +40% attack speed, shots pierce 2 more.",
    mods: { attackSpeed: 40 }, startWeapons: ["needle_stinger"], startParts: [], startChips: ["dash_arc"], rules: { maxWeapons: 1, weaponDamageMult: 2.5, pierceBonus: 2 },
  },
};
Object.assign(CHARACTER_CATALOG, {
  curly: {
    id: "curly", nameZh: "卷翅突变", nameEn: "Curly Mutant",
    descZh: "翅膀卷成了刀：近战伤害 +6、护甲 +6、生命 +20，开局翅刃 + 前足钳；远程伤害 ×0.5。", descEn: "Wings curled into blades: +6 melee, +6 armor, +20 HP, starts with blades; ranged damage x0.5.",
    mods: { melee: 6, armor: 6, maxHp: 20 }, startWeapons: ["wing_blade", "foreleg_claw"], startParts: [], startChips: ["dash_arc"], rules: { typeMult: { ranged: 0.5 } },
  },
  antennapedia: {
    id: "antennapedia", nameZh: "触角足突变", nameEn: "Antennapedia",
    descZh: "头上长出了两条腿，擅长搭建：工程 +8、开局酵母炮台、建筑伤害 ×1.25；武器伤害 -10%。", descEn: "Legs where its antennae should be, a born builder: +8 engineering, starts with a turret, structures x1.25; -10% damage.",
    mods: { engineering: 8, damage: -10 }, startWeapons: ["yeast_turret", "needle_stinger"], startParts: [], startChips: ["dash_arc"], rules: { typeMult: { engineering: 1.25 } },
  },
  gfp: {
    id: "gfp", nameZh: "GFP 荧光果蝇", nameEn: "GFP Glow Fly",
    descZh: "转了绿色荧光蛋白基因，通体发光：元素伤害 +5、开局荧光光束、元素武器 ×1.2；最大生命 -10。", descEn: "Carries the green fluorescent protein gene: +5 elemental, starts with a GFP beam, elemental x1.2; -10 max HP.",
    mods: { elemental: 5, maxHp: -10 }, startWeapons: ["gfp_beam"], startParts: [], startChips: ["dash_arc"], rules: { typeMult: { elemental: 1.2 } },
  },
  vampire: {
    id: "vampire", nameZh: "刺吸口器突变", nameEn: "Piercing-Mouth Mutant",
    descZh: "口器变成了吸管：吸血 +22%、近战 +3、开局口器长矛 + 前足钳；生命再生 -3。", descEn: "Its mouthparts became a straw: +22% life steal, +3 melee, starts with a lance and claws; -3 regen.",
    mods: { lifesteal: 22, regen: -3, armor: 3, melee: 3 }, startWeapons: ["proboscis_spear", "foreleg_claw"], startParts: [], startChips: ["dash_arc"], rules: {},
  },
  yeastfarmer: {
    id: "yeastfarmer", nameZh: "酵母农场蝇", nameEn: "Yeast Farmer",
    descZh: "果蝇本来就吃酵母：收获 +15、开局多 40 糖、商店 8.5 折；武器伤害 -10%。", descEn: "Fruit flies eat yeast anyway: +15 harvesting, +40 starting sugar, shop 15% off; -10% damage.",
    mods: { harvest: 15, damage: -10 }, startWeapons: ["needle_stinger"], startParts: [], startChips: ["dash_arc"], rules: { shopDiscount: 0.85, startSugar: 40 },
  },
  bithorax: {
    id: "bithorax", nameZh: "双胸四翅突变", nameEn: "Bithorax (Four-wing)",
    descZh: "多长出一对翅膀：最多 8 把武器、移速 +15%；每把武器 -4% 伤害。", descEn: "An extra pair of wings: up to 8 weapons, +15% speed; -4% damage per weapon.",
    mods: { speed: 15 }, startWeapons: ["needle_stinger", "foreleg_claw"], startParts: [], startChips: ["dash_arc"], rules: { maxWeapons: 8, damagePerWeapon: -4 },
  },
} satisfies Record<string, CharacterDef>);
export const CHARACTER_ORDER = ["standard", "brute", "rogue", "curly", "antennapedia", "gfp", "vampire", "yeastfarmer", "logician", "bithorax", "lone"];

/** Danger 0..5: per level enemy hp +8%, damage +8%, spawn rate +4%, elites +2% (phased in over waves 1-3) */
export const DANGER_MAX = 5;
export const DANGER_HP = 0.08;
export const DANGER_DMG = 0.08;
export const DANGER_SPAWN = 0.04;
export const DANGER_ELITE = 0.02;

/** fruit and crates from kills (timer mode) */
export const FRUIT_CHANCE = 0.012;
export const FRUIT_HEAL = 8;
export const CRATE_CHANCE = 0.003;
