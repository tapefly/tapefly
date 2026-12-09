# TapeFly 3D 远征 · Brotato 换皮重构方案 V2（定稿交接版）

日期：2026-11-28
状态：**方案定稿；交给下一位工程师实现。不改代码、不部署、不 push。**

## 0. 快速开始（接手先看这里）

```text
项目根目录：/Users/yanqing/Documents/fashion-trending-services/vendor/tapefly-claims-visible
线上地址：  https://tapefly.xyz/run   （当前部署的是本仓库 HEAD 之前的版本）
git：       main 分支；本地领先 GitHub origin/main 15 个提交（origin/main 停在 2026-11-17）
Node：      /usr/local/Cellar/node@22/22.22.0/bin（临时环境 PATH 里没有 node，需手动 export）
```

```bash
export PATH="/usr/local/Cellar/node@22/22.22.0/bin:$PATH"
cd /Users/yanqing/Documents/fashion-trending-services/vendor/tapefly-claims-visible
npm run typecheck     # 零错误
npm test              # 当前 199 个测试（其中 12 个是 3D 引擎测试）
npm run build
# 本地预览（不是部署）：npx next start -p 3311 → http://localhost:3311/run
```

**重要边界**：工作区里另有别的会话正在做的改动（`/tapeout`、`/research`、i18n、onchain、config 等约 15 项），接手者**只改本文档第 8 节列出的文件**，不要提交/覆盖别人的工作。

## 1. 为什么要重构（问题与证据）

线上实测与无头扫描：

- AI 托管能满血过第 1 波（120 种子扫描：开局即开 AI 时 0/120 死亡，最低 HP 100）→ **玩家操作不产生结果差异**。
- 波次靠 `waveTimer >= waveDuration` 结束（20–32 秒倒计时）→ **没有"打赢"的瞬间**，常在空场里熬时间。
- 构筑只有伤害/血量/暴击数字增加 → **没有"这套构筑改变打法"的质变**。
- 芯片/TapeOut 只在结算页显示数字 → **门数与流片成本没有反过来影响战斗选择**。

商业依据：Brotato（《土豆兄弟》，$4.99 买断，2023 年发行）第三方估算 Steam 销量约 300–600 万份、毛收入 1,000–2,000 万美元、开发者净入 500–1,000 万美元，96% 好评、12 万条评价、发行三年后仍在线 1.3 万人。这套"轻量买断 + 短波次 roguelite"是被验证过的生意模型。

目标：**玩家操作和构筑都明显改变结果；NAND 门数/流片成本成为"越精简越值钱"的长期动机。**

## 2. 参照与换皮映射（照抄 Brotato 骨架）

用户已明确"抄内容可、换皮也可以"，并让我选定参照：**Brotato**。抄机制/循环/数值区间；换皮换素材；TapeFly 护城河是 NAND 网表与真实流片成本。

| Brotato 骨架（照抄） | TapeFly 换皮 |
|---|---|
| 俯视角竞技场、双摇杆、自动开火、成群敌人 | 果蝇 + 培养皿 + 虫群 |
| 每波 20–30 秒、清场胜利、波间商店与刷新 | 清场制（见 4.1）+ 糖/NAND 双币商店 |
| 最多 6 武器 + 6 被动道具、属性协同 | 5×5 底盘零件（武器/器官/装甲）+ 4 槽 NAND 芯片（被动） |
| 属性：伤害/攻速/暴击/移速/最大生命/拾取范围/护甲/闪避 | 同名属性照搬，显示成机械/电路术语 |
| 敌人组合 + 精英变体 + 每 5 波 Boss | 幼螨/冲锋甲虫/盾甲虫/酸虫 + 精英 + MATRIARCH-08 |
| 角色特性（开局属性差异） | 3 套底盘预设（莽夫/逻辑/邪道） |
| 危险度等级解锁与更高奖励 | 路线 A/B + 后续难度档 |
| 波中升级三选一 | 芯片/改装三选一，升级计入网表门数 |

不抄：美术资源、角色形象、UI 像素布局、音乐音效、商标、关卡数据文件。

## 3. 新核心循环（单局 3–5 分钟）

```text
[开始闸门/操作表]
 → [波前简报：敌人构成 + 破解提示] 2 秒
 → [战斗：清场制]
     · 自动开火；WASD 走位；空格冲刺（无敌帧 + 擦弹充能）
     · 连杀 Combo → 糖倍率↑ / 超频充能↑
     · 每 4 杀 → 波中三选一（暂停战斗）
     · 门数 > 18 → 超频失效（门数预算成为真实牺牲）
 → [刷怪配额清空且场上无敌] → 立即结算进工坊
 → [工坊：5×5 底盘 + 4 芯片槽 + 双币商店/刷新]
 → 第 2–4 波 → 第 5 波 MATRIARCH-08 多阶段 Boss
 → [结算：真实 NAND 网表 / 校验 / BEM 成本] → /tapeout 流片
```

## 4. 系统与数值（第一版实现规格）

### 4.1 清场制（替代计时生存）
- `WaveSpec` 增加 `spawnQuota`：第 1 波 10、第 2 波 12、第 3 波 14、第 4 波 16、Boss 波 1 Boss + 6 小怪。
- 按 `spawnIntervalSec` 刷到配额耗尽；配额为 0 且 `state.enemies` 为空 → 立即 WORKSHOP / VICTORY。
- `durationSec` 改为**宽限上限**：超时后停止刷怪并让剩余敌人移速/攻速 ×1.25，仍必须清完；不再超时即通关。
- 结算数据加：本波击杀数、用时、最高连杀。

### 4.2 Combo（操作回报）
- `ExpeditionState` 加 `combo`、`comboTimer`、`bestCombo`。
- 击杀或擦弹时 `combo += 1`，`comboTimer = 3s`；受击 `combo = 0`。
- 倍率 `1 + floor(combo / 3) * 0.25`，上限 2.5×；作用于击杀掉糖 `value` 与超频充能增量。
- HUD 顶部显示大号连杀数与倍率，断连淡出。

### 4.3 波中三选一（决策进战斗）
- 每累计 4 杀触发（即 `combo`/击杀计数里程碑），暂停 60Hz 步进但**不破坏引擎确定性**：客户端循环停止调用 `stepExpedition`，引擎状态原样保留。
- 用 `rngState` 确定性抽 3 张卡：
  1. 芯片升级：指定芯片 `power ×1.25`、`cooldown ×0.85`
  2. 器官改装：移速 +12% / 冲刺 CD −15% / 最大 HP +20（三选一内随机）
  3. 电路协同：两个同事件芯片同刻触发时伤害 ×1.4
- 每次升级给芯片组增加 1–3 个门，计入 `compileExpeditionBrain` 的网表与 BEM 成本。
- UI：新组件 `app/run/components/UpgradeDraft.tsx`，风格沿用 `run.css` 的工坊/结算面板。

### 4.4 AI 托管降级
- `computeAutopilotInput` 瞄准加 ±0.6 单位抖动、擦弹反应延迟 0.25s，不再满血清场。
- 定位为演示/挂机；每日榜人工赛道不得计入 AI 托管成绩（复用 `/api/v1/run/verify` 的反脚本字段）。
- 保持新手容错：第一波即使 8 秒后才开 AI 也不能秒死（现有 120 种子扫描基线）。

### 4.5 芯片 / TapeOut 显化（护城河）
- 实时 HUD 显示 `compileExpeditionBrain` 的门数 / 深度 / `checkedStates` / `bemCost`。
- `overclockBonus`（≤18 门）直接决定 Q 超频是否可用——玩家在工坊堆芯片时要付出战斗代价。
- 同型协同在 `fireNandEvent` 内判定。
- 结算与 `/tapeout` 展示"为升级多花了多少门 / 多少 BEM"——链上部分已由别的会话接通，**不要重复实现 viem/合约**。
- 关键循环：堆芯片→门数多→流片贵→下一局追求更少门数通关。

### 4.6 Boss
- 保留现有扫射激光 + 3 秒过热破防（伤害 ×2）；清场制下"击败"取代计时结束。

## 5. 实施顺序（每步都跑 typecheck + 测试）

1. **Step 1 清场制**：`sim/expedition/catalog.ts` 加 `spawnQuota`；`engine.ts` 改刷怪与清场判定、超时加速；测试第 1 波在 12–25s 清场。
2. **Step 2 Combo**：`types.ts` 加字段；`engine.ts` 击杀/擦弹/受击路径接入；`OscilloscopeHUD.tsx` 显示。
3. **Step 3 波中三选一**：客户端暂停 + `UpgradeDraft.tsx` + `rngState` 抽卡 + 升级写入 `ChipRuntime`。
4. **Step 4 AI 降级与数值回归**：120 种子扫描，"真人模拟输入"优于 AI，第一波新手存活。
5. **Step 5 芯片/TapeOut 显化**：门数预算、同型协同、升级入网表、HUD/结算显示差额。
6. **Step 6 整体验证**：typecheck + 全量测试 + build + 浏览器试玩 + 截图。

## 6. 硬约束

- **确定性铁律**：仿真里禁 `Math.random`/日期/时间源，随机一律走 `ExpeditionState.rngState`（mulberry32）；每步加无头重放测试。渲染层粒子随机不受限。
- 禁钱包/登录/外链；本阶段纯离线游戏。
- 设计语言：`#06191E` 台面、`#F2B64B` 琼脂、`#A3E36A` 糖/酸、`#F0454F` 危险、`#86A7D6` 纳米盾；无 emoji。
- **不部署、不 push**；不要碰其他会话的 `/tapeout`、`/research`、i18n、onchain、config 改动。
- 小步提交，提交者 `yanqing <dev@tapefly.xyz>`，坏了可回滚。

## 7. 验收标准

- 第 1 波清场时间 12–25 秒；AI 托管不再满血，但新手不会秒死。
- 熟练玩家可在 3 秒窗口内保持 ≥5 连杀，糖收益明显增加。
- 一局至少经历 4 次波中三选一 + 3 次战后商店选择。
- 通关结算明确显示门数 / BEM 成本 / 升级增加的成本。
- 浏览器试玩 0 控制台错误；typecheck + 测试 + build 全绿。

## 8. 文件地图（接手者只改这些）

```text
sim/expedition/types.ts              # 加 combo / 升级 / 配额字段
sim/expedition/catalog.ts            # WaveSpec.spawnQuota、升级池
sim/expedition/engine.ts             # 清场、Combo、抽卡、AI、同型协同
tests/expedition3d.test.ts           # 回归测试（确定性、清场、Combo、AI）
app/run/ExpeditionClient.tsx         # 波中暂停 / 升级卡调度
app/run/components/OscilloscopeHUD.tsx  # 连杀 / 门数 / BEM 显示
app/run/components/UpgradeDraft.tsx  # 新增：波中三选一
app/run/components/TapeOutModal.tsx  # 结算增加成本差额（只改显示，不碰链上逻辑）
app/run/run.css                      # 新 UI 样式
```

参考但不改：`docs/3D-ASSET-SPEC.md`（美术规范）、`HANDOFF-3D-VISUALS.md`（视觉线索）、`app/tapeout/*`（他人负责）。
