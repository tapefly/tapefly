# PvE × TapeOut — 路演无懈可击清单

Date: 2026-11-23

Purpose: 记录"培养皿远征 3D（`/run`）与 TapeOut 结合程度"的现状评估，以及路演前
每个维度必须守住 / 补齐的项。附件级内容，供内部对齐与外部答辩使用。

对外身份统一为 **Richard / TapeFly**；不出现任何后台品牌名。

## 0. 一句话定位（对外话术）

> 别人的链游把 AI 行为写死在服务器里；TapeFly 把怪兽的大脑变成一张可穷举验证、
> 可上链的 NAND 施工图（netlist）。

英文：Others ship your enemies' behavior as a closed server binary. TapeFly ships it
as an exhaustively-verified, tape-out-ready NAND netlist.

## 1. 现状：真的 vs 假的（诚实分账）

### 真·可信（路演要打的硬牌）

| 项 | 证据 |
| --- | --- |
| 远征大脑是真 NAND 网表 | `sim/expedition/compiler.ts`：11 输入（7 事件位 + 4 槽就绪位）→ 4 输出，`fire[slot] = NAND(NAND(event, ready))` |
| 真 TapeOut wire 格式 | 7 字节/门（`0x00 + u24 a + u24 b`），`sim/tapeout.ts` |
| 真 SHA-256 | `sim/hash.ts` 纯 JS 实现，报告里是完整 64 hex |
| 全量逐位验证 | 2^11 = 2,048 个输入词全部 `evalWord` 求值并比对参考规则，`mismatch===null` 才允许流片 |
| 与引擎语义一致 | 网表输出与 `fireNandEvent` 的 `event AND ready` 判据逐位一致 |
| 官方大脑已真上链 | `config/tapeout.json`：circuit #1、真 txHash、真 bytesSha256、4,096 全验 |
| REF 创作者分润 | `catalog.ts` 的 `refAuthor` / `royaltyBps`，报告汇总进 `refRoyalties` |
| Genesis Passport | ERC-721 参与凭证 6,666 已售罄（`config/tapeout.json`），真链上记录 |

### 浅 / 断（路演绝不能含糊的地方）

1. **游玩不读链**：操作、敌人行为、芯片触发都是本地确定性仿真，TapeOut 不实时影响玩法。
2. **网表驱动的是"触发核"不是"飞行 AI"**：远征网表描述的是芯片开火规则（starter 5 门），
   飞行/瞄准由 AI 驱动。**不可宣称"这颗大脑打完了这场仗"**。
3. **流片不落链（直到本次闭环补上）**：`/run` 通关弹窗只准备 payload 并跳 `/tapeout`；
   而且 `/tapeout` 面板默认流的是官方 50 门大脑，**不是你在 `/run` 里通关的那颗**——
   这是本次修的最小闭环（见 §3）。
4. **BEM 只是显示**：Run 内不扣款；真扣款发生在 `/tapeout` 钱包签名。
5. **处理器不能挖矿**：`0x484f…` 不能挖 $BEM（生态 1,266 处理器仅 2 个可挖）。
   **禁止用"流片=挖矿赚钱"叙事**，一处说错就露馅。

## 2. 路演维度逐条

| 维度 | 现状 | 漏洞 | 路演前动作 |
| --- | --- | --- | --- |
| 技术真实性 | 强（真编译真验证） | 话术易夸大 | 口径精确到"可验证触发核" |
| PvE↔TapeOut 结合 | 断（本轮补 A 路线） | 结构性洞 | 打通 /run→真上链→链上回验 |
| 演示可靠性 | 中 | RPC/gas/黑帧/旧构建 | 预录 60s demo + 固定版本生产服 |
| 价值捕获 | 弱 | BEM 不流通、非矿机 | 口径钉死"流片通道"，收入=流片费+NFT 二级+REF 版税 |
| 差异化叙事 | 强 | — | 用 CreeDAO netlist 五作用作蓝本 |
| 证据可复现 | 强 | 远征缺证据链 | seed+报告+bytes+SHA+tx 一屏摆出 |

## 3. 本次闭环（A 路线，最小、不碰玩法内核）

目标：把"我在游戏里造的电路真的上了 X Layer"从话术变事实。

步骤：

1. `/run` 通关大脑编译出真 `Netlist`（`buildExpeditionNetlist`），打上远征 profile。
2. 通关弹窗把这份网表（nIn=11, nOut=4, gates, bytes, sha256）写入 `localStorage`
   （如 `tapefly.expedition`），并把"烧录/复制"按钮改为携带它的真实字节。
3. `/tapeout` 面板新增来源："本次远征大脑（我的）"，读 `tapefly.expedition`，
   用同一套 `tapeout(bytes, 11, 4)` 让钱包签名真上链。
4. 上链后 `verifyCircuit` 用 `eval` 免费回验全部 2^11 个答案 + 链上存储字节一致。
5. 弹窗与面板都显示真 circuit id / txHash / 全验结果。

不可变约束：

- 不新增 `Math.random` / `Date.now` / `performance.now` 到仿真层。
- 不新增外部资产请求、钱包/登录以外的依赖、不装改 node_modules。
- 暂不改 `/tapeout` 现有官方大脑流程，只做"新增来源"。
- 提交者 `yanqing <dev@tapefly.xyz>`，未经业主确认不 push。

## 4. 第二点（深耦合，搁置下周）

让链上网表成为权威开火规则：玩法直接 `eval` 或逐位镜像链上电路，使"链上验证的大脑
= 真正在打的怪兽"。周期长、牵动玩法架构，业主已明确下周再说。

## 5. 答辩速查（被追问时）

- "这电路真上链了吗？" → 现场：通关 → 弹窗复制/烧录 → `/tapeout` 签名 → 链上 eval 回验。
- "网表决定战斗结果吗？" → 诚实：决定芯片触发核，飞行由 AI 驱动；两者都是确定性可复现。
- "能挖矿吗？" → 不能，这是可验证大脑的流片通道（0.01 BEM/NAND 费用），非矿机。
- "凭什么信？" → 全量 2^11 逐位验证 + 真 SHA-256 + 链上 eval 免费复核 + 真 txHash。
