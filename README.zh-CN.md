<div align="center">

<a href="https://tapefly.xyz"><img src="./docs/assets/readme/banner.svg" alt="TapeFly：一只大脑只有 50 个 NAND 门的果蝇" width="100%"></a>

<h3>给链上电路一份工作，再把它的每一个决定都算给你看。</h3>

<p>
<a href="https://tapefly.xyz/run"><b>开始玩</b></a> ·
<a href="https://tapefly.xyz/workshop">工坊</a> ·
<a href="https://tapefly.xyz/tapeout">在 X Layer 上验证</a> ·
<a href="https://tapefly.xyz/agents">Agent API</a> ·
<a href="https://tapefly.xyz/docs">文档</a> ·
<a href="./README.md">English</a>
</p>

<p>
<a href="https://github.com/tapefly/tapefly/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tapefly/tapefly/ci.yml?branch=main&label=CI" alt="CI"></a>
<a href="https://tapefly.xyz/tapeout"><img src="https://img.shields.io/badge/X%20Layer-circuit%20%231%20·%204096%2F4096-7c5cff" alt="X Layer 电路 #1，4096/4096 全部一致"></a>
<a href="https://tapefly.xyz/api/v1/health"><img src="https://img.shields.io/badge/live-API-10b981" alt="在线 API"></a>
<img src="https://img.shields.io/badge/tests-290%2F290-2ea44f" alt="290 tests passing">
<img src="https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white" alt="Node 22">
<a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT 协议"></a>
</p>

</div>

---

## 状态（截至 2026-12-16）

**链**：X Layer 主网（chain 196），TapeFly 所有上链内容都在 X Layer。

| | |
|---|---|
| TapeFly 公共处理器 | [`0x484f232CdDF96E57F40527D947cbB67eb99F5AB8`](https://www.okx.com/web3/explorer/xlayer/address/0x484f232CdDF96E57F40527D947cbB67eb99F5AB8) |
| 官方大脑 Circuit #1 | 2026-11-19 流片 · [交易](https://www.okx.com/web3/explorer/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a) · 50 门 / 深度 9 / 350 字节 · 链上 4,096/4,096 核验 |
| 研究大脑 | 2026-11-27 流片 · [交易](https://www.okx.com/web3/explorer/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017) · 337 门 · 11 位输入 → 2,048 / 2,048 核验 |
| 网表 SHA-256 | `a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd` |
| BEM 通关奖励 | 项目方自己出资的 X Layer 奖池；免费游玩，1 BEM 只是领奖资格；已验证的胜利可在 `/rewards` 稍后领取 |

**X Layer TapeOut 加速计划期间新增（2026-11 至 2026-12-07）**：按日期列在 https://tapefly.xyz/buildx

**自己核验（不需要钱包）**：`npm ci && npm run judge:check`，或 https://tapefly.xyz/verify

TapeFly 把一张 [TapeOut](https://tapefly.xyz/tapeout) 电路变成了一个活的游戏角色。果蝇的大脑是一张 50 门的 NAND 网表，它这辈子可能做出的所有决定，都装在一张 4,096 行的表里。同样的 350 个字节，在你的浏览器里运行，也作为 1 号电路存在 X Layer 上。任何人都可以用免费的只读调用，把它的每一个答案核对一遍。

它同时也是一套完整的、MIT 协议的工具箱，给下一个想把电路放进游戏的团队：规则→NAND 编译器、支持寄存器的工坊编译器、穷举验证、TapeOut 字节导出、确定性重放引擎，以及防刷的奖励层。

## 目录

- [TapeFly 为什么存在](#tapefly-为什么存在)
- [关键数字](#关键数字)
- [一条命令自己验证](#一条命令自己验证)
- [可以玩什么](#可以玩什么)
- [它是怎么工作的](#它是怎么工作的)
- [在 TapeFly 上继续开发](#在-tapefly-上继续开发)
- [链上地址](#链上地址)
- [运行、测试与部署](#运行测试与部署)
- [提交一颗大脑](#提交一颗大脑)
- [证明了什么，没有证明什么](#证明了什么没有证明什么)
- [路线图](#路线图)
- [目录结构](#目录结构)

## TapeFly 为什么存在

TapeFly 回答两个问题。

**游戏本身免费。** 所有模式都可以不连钱包直接玩；X Layer 上持有 1 BEM 只是让 `/run` 这一局**有领奖资格**，两边的游玩体验完全一样。

**链上电路到底拿来干什么？** TapeOut 把 NAND 门变成了链上资产。但大多数人不会设计门级电路，而一张只用来挖矿的电路，也没有理由变得更好。TapeFly 给了电路三样它原本没有的东西：

| | TapeFly 补上了什么 | 在哪里 |
|---|---|---|
| **存在的理由** | 它是一个角色的大脑：在肉鸽、物理工坊和格斗场里驾驶一只果蝇。 | `/run`、`/workshop`、`/brawl` |
| **好坏的标准** | 同一个接口、同一个关卡、同一套物理，大脑之间可以比较。飞多远、赢几次，任何人都能重放。 | `sim/expedition`、`sim/arena.ts` |
| **成本** | 流片时每个门烧掉一个 NAND。门越少，流片越便宜，排名越高（门数 × 深度³）。 | `/tapeout`、`sim/tapeout.ts` |

**AI 的决定能不能不靠相信，而是靠验算？** 大模型有几十亿参数，约束写在随时能改的提示词里。TapeFly 走反方向：把大脑做小到可以被穷举。12 位输入正好 4,096 种处境，每一个答案都公开，流片后字节不可修改，链上免费回答每一个问题。

## 关键数字

| 项目 | 数值 |
|---|---|
| 官方大脑 | `FFW-NAND/1` · 50 个 NAND 门 · 深度 9 · 12 → 3 位 · 无记忆单元 |
| 编码大小 | 350 字节 · SHA-256 `a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd` |
| 链上核对 | X Layer 电路 #1 · 存储字节一致 · `eval` 答案 4,096 / 4,096 一致 |
| 排名成本 | 门数 × 深度³ = **36,450** |
| 该接口下可能的大脑数 | 8<sup>4,096</sup> ≈ 10<sup>3,699</sup> |
| 流片成本 | TapeFly 处理器上 NAND 为 0.01 BEM，官方大脑约需 0.5 BEM 的 NAND，另加协议费与流片费 |
| 大脑驾驶 | 引擎每 6 帧让电路做一次决定（每秒 10 次），实时显示每个门的 0/1 |
| 操作日志 | 每步 5 字节 · 16 种离散操作 · 瞄准量化到 1/64 世界单位 · deflate 压缩 |
| 工坊 | 3 章 21 关 + 沙盒（4 个场地）· 14 种部件 · 支持带寄存器的时序电路 |
| 研究大脑 | 源自 FlyWire 果蝇连接组的电路，337 门，已在研究处理器 `0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322` 上流片，11 位输入 → 2,048 / 2,048 答案一致 |
| 质量关卡 | 30 个测试文件 · Foundry 合约测试 · CI 每次都在链上把官方电路的 4,096 个问题重新问一遍 |

<table>
<tr>
<td width="50%"><img src="./docs/assets/screens/expedition-wave10.png" alt="培养皿远征第 10 波：机械果蝇对抗虫潮"></td>
<td width="50%"><img src="./docs/assets/screens/expedition-sniper.png" alt="培养皿远征：狙击线与刃翼"></td>
</tr>
<tr>
<td align="center"><sub>培养皿远征 · 12 波虫潮，可以把方向盘交给 NAND 大脑</sub></td>
<td align="center"><sub>每一局都是种子和输入的纯函数，因此可以逐帧重放</sub></td>
</tr>
<tr>
<td width="50%"><img src="./docs/assets/readme/workshop-bench.jpg" alt="工坊搭建台：部件、推重比、平衡与门数"></td>
<td width="50%"><img src="./docs/assets/readme/brain-brawl.jpg" alt="Brain Brawl：战术芯片按门数计价，预算 16 门"></td>
</tr>
<tr>
<td align="center"><sub>工坊 · 接线即编译成真实的 NAND 门，门数实时显示</sub></td>
<td align="center"><sub>Brain Brawl · 战术芯片按门数计价（"咬"= 11 门）</sub></td>
</tr>
</table>

## 一条命令自己验证

```bash
git clone https://github.com/tapefly/tapefly && cd tapefly
npm ci
npm run verify:onchain
```

验证脚本从 X Layer 上的 TapeFly 处理器读出 `netlist(1)`，把它的 SHA-256 和仓库里提交的 350 字节比对，再对全部 4,096 种输入调用 `eval(1, input)`，逐一和规则比对。不需要钱包、私钥、代币或账号。

`npm run judge:check` 一次跑完内容检查、类型检查、全部测试、血统/榜单/锚点/竞技场检查和生产构建。

<details>
<summary><b>这 350 个字节长什么样</b></summary>
<br>
<img src="./docs/assets/readme/official-brain-bytes.jpg" alt="官方大脑的 50 条记录：操作码 00（NAND）加上它读取的两个信号">

每条 7 字节的记录就是一个 NAND 门：操作码 `00`，后面是它读取的两个信号。信号 0 和 1 是常量，2–13 是果蝇的 12 位输入，每个门再新增一个信号。最后三个门就是答案。
</details>

## 可以玩什么

| 模式 | 路由 | 是什么 | 电路在哪里 |
|---|---|---|---|
| **培养皿远征** | [`/run`](https://tapefly.xyz/run) | 肉鸽：12 波虫潮、11 种果蝇品系、危险等级 0–5（每级敌人血量和伤害 +8%）、最终 Boss MATRIARCH‑08。波次之间逛商店、合成武器、给 NAND 大脑接线。 | 按 **E**，或在"谁来飞"里选"NAND 大脑"，方向盘就交给电路。通关后这局验证过的大脑可以在 `/tapeout` 直接流片。 |
| **工坊** | [`/workshop`](https://tapefly.xyz/workshop) | 在网格上用部件拼一只机器果蝇。翅膀位置、配重和质量都是真实物理，撞击时部件会断。 | 每一根神经都编译成 NAND。记忆格、翻转格和节拍器能做出时序电路（参考解从 8 门 / 1 位状态到 23 门 / 4 位状态）。芯片视图实时点亮，可导出 Verilog 和 TapeOut 字节。 |
| **Brain Brawl** | [`/brawl`](https://tapefly.xyz/brawl) | 1v1 格斗：蓄力、举盾、闪避、打断。11 种战术芯片、6 种身体部件、8 个对手，可免费练习、发挑战链接。 | 芯片是从上往下读的规则，整颗大脑编译成一张网表，受门数预算约束；共享逻辑更省门。在 [`/brawl/editor`](https://tapefly.xyz/brawl/editor) 自己写规则。 |
| **流片** | [`/tapeout`](https://tapefly.xyz/tapeout) | 买 NAND，用自己的钱包把大脑流片，再让网站把 4,096 个问题全部问一遍。 | 电路 NFT 就是这颗大脑本身。 |
| **战绩** | [`/records`](https://tapefly.xyz/records) | 公开的对局账本。 | 重放验证过的胜利、自报的失败、已发放的 BEM 分开列出。 |
| **Agent** | [`/agents`](https://tapefly.xyz/agents) | 开放 JSON API（`/api/v1/*`），外部 agent 可以设计、对战、证明大脑。 | `npm run agent:demo`、`npm run agent:proof` |
| **研究** | [`/research`](https://tapefly.xyz/research) | FlyOne 研究室：源自 FlyWire 果蝇连接组的电路。 | 337 门，已在研究处理器上流片，11 位输入 → 2,048 / 2,048 答案一致。 |

实验存档（`/forage`、`/vs`、`/board`、`/build`、`/lab`、`/play`、`/evo`、`/calibrate`、`/verify`、`/lineage`）保留了最初的每日培养皿实验、64 × 64 校准面板和浏览器内的记录验证器。

## 它是怎么工作的

### 1. 一张网表，两个地方

一颗大脑只有一种形态：TapeOut 字节格式的 NAND 网表。游戏里跑的字节，就是链上存的字节，没有"游戏版"和"链上版"之分。

```mermaid
flowchart LR
    A["规则 · 接线 · 战术芯片"] --> B["编译器<br/>sim/compile.ts · sim/workshop/compile.ts"]
    B --> C["NAND 网表<br/>12 → 3 位"]
    C --> D{"穷举核对<br/>全部 4,096 种输入"}
    D -->|一致| E["TapeOut 字节<br/>每门 7 字节"]
    E --> F["游戏引擎<br/>逐门求值"]
    E --> G["tapeout(bytes, 12, 3)<br/>X Layer · 每门烧 1 个 NAND"]
    G --> H["电路 NFT<br/>免费只读 eval"]
    H -. CI 每次重问 4096 个问题 .-> D
```

### 2. 任何人都能重放的确定性引擎

引擎是 `(seed, options, inputs)` 的纯函数，不读时钟，所有随机都来自种子。只要把每一个输入记下来，任何人都能把同一场战斗原样再跑一遍。线格式在 [`sim/expedition/action-log.ts`](./sim/expedition/action-log.ts)：

| 记录 | 结构 | 大小 |
|---|---|---|
| `STEP` | 标志字节（上 · 下 · 左 · 右 · 开火 · 自动驾驶 · 自动瞄准）+ `int16 aimX` + `int16 aimZ` | 5 字节 |
| `ACTION` | `0x80 \| code` + 参数；16 种：冲刺、超频、选卡、开波、购买、合成、刷新 ×2、出售、移动、拆芯片、锁定、重来、大脑驾驶开关、选择大脑、**上传整张网表** | 1 字节 + 参数 |
| 玩家自建大脑 | 直接写网表，每门 4 字节 | 50 门约 200 字节 |
| 日志 | `base64url([codec][records])`，codec 1 = deflate-raw | — |

瞄准坐标在进入引擎**之前**就量化到 1/64 世界单位。浏览器和服务器拿到的是同一个数，一个运行时打印的浮点数不会在另一个运行时里漂一丝。

### 3. 只为服务器自己跑出来的胜利发奖

客户端说"我赢了"，一分钱都拿不到。服务器用同一份引擎把整段日志重跑一遍，只为它自己跑出来的胜利付钱。

```mermaid
sequenceDiagram
    actor P as 玩家
    participant S as TapeFly 服务器
    participant C as TapeFlyBEMClaim（X Layer）
    P->>S: 开局（钱包）
    S->>S: 女巫门槛：持有 ≥ 1 BEM（读不到余额 → 拒绝）
    S-->>P: 运行票据（HMAC，绑定钱包 · runId · seed，30 分钟）
    P->>P: 游玩；记录器写下每一步和每个操作
    P->>S: 操作日志
    S->>S: 用同一份引擎完整重放
    S-->>P: 只有 VICTORY 才发重放凭证（锁定危险等级和种子）
    P->>S: 申请领奖凭证
    S->>S: 每钱包上限 · 最短局时 · 签名私钥健康检查
    S-->>P: EIP-712 凭证（15 分钟有效，nonce 一次性）
    P->>C: claim(凭证)
    C->>C: maxPerClaim · maxPerUser · maxTotal
    C-->>P: BEM
```

| 关卡 | 默认值（环境变量） |
|---|---|
| 金额 | HMAC(runId) 抽档：70% 拿奖池的 1%，25% 拿 3%，5% 拿 8%；× (1 + 0.25 × 危险等级)；再受 `maxPerClaim` 和奖池余额约束 |
| 每钱包每天局数 | 3（`TAPEFLY_BEM_DAILY_RUNS`） |
| 每钱包每天 BEM | 1.5（`TAPEFLY_BEM_DAILY_WALLET`） |
| 每钱包累计 BEM | 5（`TAPEFLY_BEM_TOTAL_WALLET`） |
| 局时 | 至少 180 秒，最多 6 小时（`TAPEFLY_BEM_MIN_RUN_SEC`、`TAPEFLY_BEM_MAX_RUN_SEC`） |
| 谁能玩奖励局 | 任何人都能免费玩；奖励局需要持有 ≥ 1 BEM（`TAPEFLY_BEM_GATE=bem`、`TAPEFLY_BEM_GATE_MIN`）；也支持 `passport` 和 `none` |
| 防篡改 | 危险 0 的胜利改标成危险 5，重放会直接输；验证过的胜利不能被覆盖；服务器私钥和合约 `signer()` 不一致时拒绝签发 |
| 合约 | [`contracts/src/TapeFlyBEMClaim.sol`](./contracts/src/TapeFlyBEMClaim.sol)：EIP-712、可暂停、防重入、owner 可随时下调的硬上限 |

### 4. 门数就是成本，更小也可能更强

流片每个门烧一个 NAND，NAND 用 BEM 买，所以 17 门的大脑成本约是 50 门的三分之一。TapeOut 用门数 × 深度³ 给电路排名。在远征的内部机器人测试中（每颗大脑 12 局），17 门的大脑平均打到第 10.8 波，比 50 门的官方大脑（9.8 波）更远。在不损失行为的前提下压缩大脑，是一个有真实回报的真实设计问题。

## 在 TapeFly 上继续开发

下面每一块都是 MIT 协议、有测试覆盖的，拿你需要的那块即可。

| 你想要 | 从这里开始 |
|---|---|
| 规则 → NAND，附 4,096 输入等价证明 | [`sim/program.ts`](./sim/program.ts)、[`sim/compile.ts`](./sim/compile.ts)、[`sim/netlist.ts`](./sim/netlist.ts) |
| 可视化接线 → 带寄存器的 NAND（有状态电路） | [`sim/workshop/compile.ts`](./sim/workshop/compile.ts)、[`sim/workshop/brain.ts`](./sim/workshop/brain.ts) |
| TapeOut 字节导出与链上核对 | [`sim/tapeout.ts`](./sim/tapeout.ts)、[`scripts/tapeout.ts`](./scripts/tapeout.ts) |
| 让电路实时驾驶游戏角色 | [`sim/expedition/pilot.ts`](./sim/expedition/pilot.ts)、[`sim/expedition/engine.ts`](./sim/expedition/engine.ts) |
| 可重放的操作日志 | [`sim/expedition/action-log.ts`](./sim/expedition/action-log.ts)、[`sim/expedition/replay.ts`](./sim/expedition/replay.ts) |
| 防刷的链上奖励 | [`sim/bem-rewards.ts`](./sim/bem-rewards.ts)、[`contracts/src/TapeFlyBEMClaim.sol`](./contracts/src/TapeFlyBEMClaim.sol) |
| 其他应用也能加载的大脑接口 | [`docs/tap/`](./docs/tap) · 规范 `FLY-12x3/1`（觅食）与 `DUEL-12x3/1`（格斗） |
| 能设计并证明大脑的 agent | [`docs/AGENTS.md`](./docs/AGENTS.md)、`GET /api/v1/brawl`、`POST /api/v1/workshop/agent` |

## 链上地址

所有链上功能都在 **X Layer 主网（chain 196）**。以仓库里的 [`config/tapeout.json`](./config/tapeout.json) 为准。

| 项目 | 地址 / 交易 |
|---|---|
| TapeOut 工厂 | [`0x1f09daefa827f02cbb40967cc91b259763760761`](https://www.oklink.com/xlayer/address/0x1f09daefa827f02cbb40967cc91b259763760761) |
| TapeFly 公共处理器 | [`0x484f232CdDF96E57F40527D947cbB67eb99F5AB8`](https://www.oklink.com/xlayer/address/0x484f232CdDF96E57F40527D947cbB67eb99F5AB8) |
| 处理器 NAND（晶体管） | [`0x23772dab67EE8293698E32AEeB685D49C9f1AE51`](https://www.oklink.com/xlayer/address/0x23772dab67EE8293698E32AEeB685D49C9f1AE51) |
| 官方大脑 · 电路 #1 流片（2026‑11‑19） | [`0x1c2954…4e214a`](https://www.oklink.com/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a) |
| 研究处理器 | [`0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322`](https://www.oklink.com/xlayer/address/0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322) |
| 研究大脑流片（2026‑11‑27） | [`0xf0dc45…33d017`](https://www.oklink.com/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017) |
| BEM 代币（8 位小数） | [`0x60e62efa9405d6873c5deabd4e6cc91c25363952`](https://www.oklink.com/xlayer/address/0x60e62efa9405d6873c5deabd4e6cc91c25363952) |
| BEM 通关奖励合约 | [`0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF`](https://www.oklink.com/xlayer/address/0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF) · 单笔上限 3 BEM · 每钱包 5 BEM · 全池 100 BEM |

## 运行、测试与部署

需要 **Node.js 22**。合约测试另需 [Foundry](https://book.getfoundry.sh/)。

```bash
npm ci
npm run dev          # http://localhost:3000
npm run check        # CI 跑的全部检查，加上构建
```

<details>
<summary><b>常用脚本</b></summary>

| 脚本 | 作用 |
|---|---|
| `npm test` | 跑 `tests/` 下全部 30 个测试文件 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run verify:onchain` | 比对存储字节，并把 4,096 个问题全部问一遍电路 #1 |
| `npm run tapeout -- bytes` | 打印精确的 TapeOut 调用参数 |
| `npm run replay -- 2026-10-16 --check` | 逐字节重放某一天的记录 |
| `npm run lineage -- --check` | 从始祖重新计算血统账本 |
| `npm run board -- --check --show` | 校验 `challengers/` 下每颗大脑并重算分数 |
| `npm run contracts:test` | 领奖合约的 Foundry 测试 |
| `npm run agent:demo` | 一个只靠 API 搭建 Brawl 大脑的 agent |
| `npm run agent:proof` | 从外部进程跑工坊关卡 + 穷举电路证明 |
</details>

**CI**（[`ci.yml`](./.github/workflows/ci.yml)）在每次推送和 PR 时运行：类型检查 → 测试 → 重算血统账本 → 重放并重新哈希每条 agent 记录 → 校验每颗挑战者大脑并从电路重算分数 → 在链上把每个官方电路的 4,096 个问题全部问一遍 → 确认 TapeOut 字节的哈希没变 → 生产构建。CodeQL 和依赖审查同时运行。

**生产环境**是一个 Node 进程，前面接 HTTPS 反向代理，没有数据库：已发布的设计和奖励账本都是只追加的文件。详见 [DEPLOY.md](./DEPLOY.md)。

<details>
<summary><b>环境变量</b></summary>

| 名称 | 是否需要 | 用途 |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | 建议 | 分享卡片和 sitemap 使用的公开地址 |
| `PORT` | 可选 | `npm start` 的端口（默认 3000） |
| `WORKSHOP_DATA_DIR` | 建议 | 已发布设计和已验证的 X Layer 记录 |
| `XLAYER_RPC` | 可选 | 读取玩家交易用的 RPC |
| `NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT`、`TAPEFLY_CLAIMS_DEPLOY_BLOCK` | 仅领取功能 | 电路领取合约 |
| `TAPEFLY_CLAIM_SIGNER_KEY`、`TAPEFLY_CLAIM_ATTEMPT_SECRET` | 领取与奖励 | 服务器签名私钥与尝试令牌密钥 |
| `NEXT_PUBLIC_BEMCLAIM_CONTRACT` | 仅奖励 | `TapeFlyBEMClaim` 地址 |
| `TAPEFLY_BEM_REWARD_SECRET` | 仅奖励 | 票据、凭证和抽档用的 HMAC 密钥 |
| `TAPEFLY_BEM_DATA_DIR` | 仅奖励 | 奖励账本位置 |
| `TAPEFLY_BEM_*` | 可选 | 上限与门槛，见[工作原理第 3 节](#3-只为服务器自己跑出来的胜利发奖) |

完整带注释的列表见 [`.env.example`](./.env.example)。任何私钥都不应该出现在这个仓库里。
</details>

## 提交一颗大脑

1. 在 [`/build`](https://tapefly.xyz/build)、[`/brawl/editor`](https://tapefly.xyz/brawl/editor) 或[工坊](https://tapefly.xyz/workshop)里做一颗大脑。
2. 导出参赛 JSON（规则程序、网表 JSON 和 TapeOut 十六进制都可以）。
3. 放到 `challengers/<github-handle>/<name>.json`，提交 PR。

CI 会从电路本身重新计算每一个分数，参赛文件里写的数字永远不会被采信。

## 证明了什么，没有证明什么

**证明了**：链上部署的电路正是由仓库里提交的字节生成；对每一种可能的输入，它返回的 3 位答案都和规则一致；被发奖的胜利是服务器自己重放出来的；任何人都可以免费重复链上核对。

**没有证明**：这张电路是一个完整的生物连接组；与参考实现 `FLY-LIF/0` 85.30% 的吻合度不只是内部校准；某一局一定是真人在玩（把方向盘交给电路本来就是玩法的一部分，所以奖励设了上限）；任何电路或代币具有金融价值。TapeFly 没有发行代币，这里的任何内容都不承诺收益或回报。

一个能被验证的小结论，比一个验证不了的大口号更有价值。

## 路线图

**已上线**：带大脑驾驶的培养皿远征 · 工坊（21 关 + 沙盒）· Brain Brawl · 开放 agent API · 流片面板 · X Layer 上的官方大脑 · 服务器重放验证的 BEM 奖励 · 公开战绩。

**下一步**：用 X Layer 区块哈希做每日种子 · 在结算页直接把 Brawl 大脑流片 · 每日榜单 · 向 TapeOut 提交 TAP 接口草案 · 血统哈希上链。

**计划中**：agent 联赛与实时对战 · 带 LATCH 记忆的大脑 · 把 Brawl 大脑作为 NPC 大脑提供给其他 TapeOut 游戏。

## 目录结构

```text
app/          Next.js 15 应用：页面、开放 API（/api/v1）、分享卡片
sim/          确定性引擎、编译器、网表、账本、奖励
  expedition/   肉鸽引擎、大脑驾驶、操作日志、重放
  workshop/     物理、有状态大脑、支持寄存器的编译器
contracts/    Foundry：TapeFlyBEMClaim、电路领取合约、测试与部署脚本
scripts/      重放、血统、榜单、校准、流片与 agent 工具
tests/        30 个测试文件：引擎、电路、重放、奖励、路由、链上格式
config/       已提交的处理器、电路与合约地址
challengers/  公开的大脑与冻结的赛季记录
docs/         TAP 接口草案、agent 协议、设计与研究笔记
deweb-proof/  静态、无脚本的证明页
```

## 社区

- 参与贡献：[CONTRIBUTING.md](./CONTRIBUTING.md) · 行为准则：[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- 安全问题：[SECURITY.md](./SECURITY.md)，优先使用 GitHub 私密漏洞报告
- 版本历史：[CHANGELOG.md](./CHANGELOG.md) · 问题与建议：[Issues](https://github.com/tapefly/tapefly/issues)

TapeFly 是为 TapeOut 生态打造的独立项目，不是 TapeOut、OKX 或 X Layer 的官方产品。

## 许可证

[MIT](./LICENSE)
