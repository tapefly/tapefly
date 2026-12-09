<div align="center">
  <a href="https://tapefly.xyz"><img src="./app/icon.svg" width="96" alt="TapeFly"></a>
  <h1>TapeFly</h1>
  <p><strong>A fruit fly with a real NAND brain. Players build it, fly it, tape it out — and a clear run pays BEM.</strong></p>
  <p>Deterministic engine · Full action-log replay · Verified X Layer circuit</p>
  <p>
    <a href="https://tapefly.xyz"><strong>Play</strong></a> ·
    <a href="https://tapefly.xyz/docs">Docs</a> ·
    <a href="https://tapefly.xyz/records">Player records</a> ·
    <a href="https://tapefly.xyz/tapeout">TapeOut</a> ·
    <a href="https://tapefly.xyz/agents">Agent API</a>
  </p>
  <p>
    <a href="https://github.com/tapefly/tapefly/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tapefly/tapefly/ci.yml?branch=main&label=CI" alt="CI"></a>
    <img src="https://img.shields.io/badge/tests-290%2F290-2ea44f" alt="290 tests passing">
    <img src="https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white" alt="Node 22">
    <img src="https://img.shields.io/badge/chain-X%20Layer%20196-7c5cff" alt="X Layer 196">
    <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  </p>
  <p><b>Language / 语言:</b> <a href="#english">English</a> · <a href="#chinese">中文</a></p>
</div>

<a id="english"></a>

## English

### What TapeFly is

TapeFly turns a NAND circuit into a game character. Six senses become a 12-bit input; a 50-gate brain returns a move plus an escape reflex. The input space is exactly 4,096 words, so every possible decision can be verified in one pass — there is no hidden model.

The official brain is taped out on X Layer through TapeOut's factory. Its bytes are committed and all 4,096 answers are checked through the chain's free read-only `eval`. Players can design their own brain, watch deterministic daily runs, race a friend, tape a circuit out, and — in the 12-wave expedition — clear a run for a BEM reward.

**Status (9 December 2026):** the site is live at [tapefly.xyz](https://tapefly.xyz). Most pages are wallet-free; the `/run` expedition requires a wallet holding **1 BEM** on X Layer (holding only — it is not spent). BEM rewards are funded by a prize pool, not minted.

### What was added in December 2026

| Feature | What it does |
|---|---|
| `/run` expedition | 12 waves, a mid-run boss and the final MATRIARCH-08. Pick upgrades between waves; die and refit from the wave you fell on. |
| Brain pilot | Let your NAND circuit fly the fly, or take over at any moment with `E`. The chosen brain and every switch are recorded in the run log. |
| BEM clear rewards | Server-replayed victories pay BEM from a funded contract via EIP-712 vouchers. The client never chooses the amount. |
| `/records` | Public player records: verified wins, self-reported defeats, kills, time and BEM paid. |
| Mobile UX | Foldable brain panel, thumb controls, full-screen mode, and wallet onboarding for in-app browsers. |
| Contracts | `TapeFlyBEMClaim.sol` with hard on-chain caps (`maxPerClaim`, `maxPerUser`, `maxTotal`). |

### Product surface

| Route | Purpose |
|---|---|
| `/` | Today's dish: eight flies, one brain, deterministic from the UTC date |
| `/run` | 12-wave expedition with upgrades, refit-on-death and BEM clear rewards |
| `/workshop`, `/workshop/gallery` | Build the fly, wire its senses, publish a design |
| `/build` | Rule editor → compiler → TapeOut-compatible NAND bytes |
| `/play` | Brain School: learn to read a circuit |
| `/brawl`, `/vs` | 1v1 auto ranking and two-player deterministic challenge |
| `/board` | Seven-day season board; scores are recomputed from circuits |
| `/tapeout` | Buy NAND, tape out, verify bytes and all 4,096 answers |
| `/verify`, `/proof`, `/calibrate` | Rebuild a transcript, inspect the proof, compare brains |
| `/lineage` | Champions and optional on-chain anchors |
| `/records` | Player and per-run records |
| `/agents` | Open JSON API for outside agents |

### How a clear reward works

1. A wallet holding at least **1 BEM** on X Layer starts a run. The server registers a `runId` and a signed ticket containing that run's seed.
2. The client records every input and discrete action (draft, shop, dash, wave, retry, pilot switch, loaded brain) as a compact base64url log.
3. On victory, the server **re-runs the log through its own engine** and only issues a replay proof when the engine reaches `VICTORY` on its own. Console-edited state cannot survive this.
4. The payout is a HMAC-weighted share of the **live prize pool** — 1% / 3% / 8%, multiplied by the danger bonus — then clamped to both the contract's `maxPerClaim` (3 BEM) and the actual pool balance. An empty pool refuses to sign.
5. An EIP-712 voucher is signed server-side and redeemed on-chain by `TapeFlyBEMClaim`.

Honest limits: the 1 BEM requirement is an **economic** gate, not identity; defeats are self-reported in records because a loss cannot be replay-proven; the reward contract is deployed but **not audited**; the pool size determines the payout, so a small pool pays a tiny reward. Per-wallet caps are 3 runs/day, 1.5 BEM/day and 5 BEM lifetime.

| Item | Value |
|---|---|
| BEM token (X Layer) | `0x60e62efa9405d6873c5deabd4e6cc91c25363952` (8 decimals) |
| Reward contract | `0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF` |
| Chain | X Layer mainnet, chain ID 196, RPC `https://rpc.xlayer.tech` |
| Gate | 1 BEM held, not spent |

### On-chain proof snapshot

| Property | Verified value |
|---|---|
| Brain profile | `FFW-NAND/1` |
| Inputs → outputs | `12 → 3` |
| NAND gates | `50` |
| Circuit depth | `9` |
| Serialized size | `350 bytes` |
| Netlist SHA-256 | `a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd` |
| On-chain circuit | X Layer circuit **#1** on TapeFly's public processor |
| Processor | `0x484f232CdDF96E57F40527D947cbB67eb99F5AB8` |
| Tape-out transaction | `0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a` |
| Exhaustive check | `4,096 / 4,096` answers identical |
| Stored bytes | Identical |

Reproduce it locally:

```bash
npm ci
npm run verify:onchain
```

### Architecture

```mermaid
graph TD
    S["12-bit sense word"] --> C["NAND circuit (50 gates)"]
    C --> A["Move + escape reflex"]
    A --> E["Integer-only deterministic engine"]
    E --> H["SHA-256 tick chain"]
    H --> R["Replayable transcript"]

    P["Player rules"] --> K["Rule compiler"]
    K --> V["Exhaustive 4,096-input equivalence"]
    V --> B["TapeOut netlist bytes"]
    B --> T["TapeOut processor on X Layer"]
    T --> Q["Circuit NFT + free eval"]

    L["Action log"] --> RR["Server replay"]
    RR --> W["Victory proof"]
    W --> VOU["EIP-712 BEM voucher"]
    VOU --> CL["TapeFlyBEMClaim contract"]
```

### Quick start

Requires **Node.js 22**. Contract tests also require Foundry.

```bash
npm ci
npm run dev          # http://localhost:3000
```

```bash
npm run typecheck    # tsc --noEmit
npm test             # 290 tests
npm run check        # everything CI runs, plus build
npm run contracts:test
npm run verify:onchain
```

Production is a single Node process (see [DEPLOY.md](./DEPLOY.md)). Do not use cluster mode: the reward ledger is process-local and file-backed.

### Configuration

All variables are optional for local play. Copy [.env.example](./.env.example) as a starting point.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Public site URL for share cards and sitemap |
| `NEXT_PUBLIC_BEMCLAIM_CONTRACT` | Deployed reward contract address |
| `TAPEFLY_CLAIM_SIGNER_KEY` | Private key used to sign vouchers (server only; never commit) |
| `TAPEFLY_BEM_REWARD_SECRET` | HMAC secret for amount rolls (server only; never commit) |
| `TAPEFLY_BEM_DATA_DIR` | Directory for the reward ledger |
| `TAPEFLY_BEM_GATE` | `bem`, `passport`, or `none` (default `bem`) |
| `TAPEFLY_BEM_GATE_MIN` | Minimum BEM balance to start (default `100000000` = 1 BEM) |
| `TAPEFLY_BEM_MIN_RUN_SEC`, `TAPEFLY_BEM_MAX_RUN_SEC` | Run duration window |
| `WORKSHOP_DATA_DIR` | Directory for published workshop designs |

### Repository map

```text
app/          Next.js pages, API routes and UI components
sim/          deterministic engine, circuits, compiler, ledgers, replay and rewards
contracts/    Solidity claim, Passport and circuit contracts with Foundry tests
tests/        engine, circuit, replay, reward, route and chain-format tests
scripts/      replay, lineage, board, calibration and tape-out tools
config/       committed processor and circuit proof
docs/         architecture, protocol, design and submission research
challengers/  public brains and frozen season records
anchors/      optional daily lineage anchors
```

### Verification boundaries

The on-chain check proves the deployed circuit came from the committed bytes and returns the same three-bit answer for every possible 12-bit input. It does **not** prove a biological connectome, scientific validity, a third-party certification, or any financial value. The replay proof proves the logged inputs produced a victory under the stock rules; it does not prove a human played. These limits are deliberate — a smaller true claim is more useful than a larger unverifiable one.

### Contributing

Contributions are welcome: [CONTRIBUTING.md](./CONTRIBUTING.md), [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md), [SECURITY.md](./SECURITY.md), [CHANGELOG.md](./CHANGELOG.md), [issues](https://github.com/tapefly/tapefly/issues).

To submit a brain, add a rule program or netlist JSON under `challengers/<github-handle>/<name>.json` and open a PR; CI recomputes every score from the circuit.

### Team and license

Independent project by **Richard**, built for the TapeOut ecosystem. TapeFly is not an official TapeOut, OKX or X Layer product. [MIT](./LICENSE).

---

<a id="chinese"></a>

## 中文

### TapeFly 是什么

TapeFly 把 NAND 电路变成游戏角色。六路感官编成 12 位输入，50 门大脑输出一个移动方向加一个逃逸反射。输入空间只有 4,096 种，因此可以穷举验证每一个决策——背后没有黑箱模型。

官方大脑已经在 X Layer 上通过 TapeOut 工厂流片：链上字节固定，4,096 个答案全部通过只读 `eval` 核对。玩家可以自己设计大脑、看确定性的每日对局、和朋友对战、把电路流片；在 12 波远征里通关还能领取 BEM 奖励。

**当前状态（2026-12-09）**：站点运行在 [tapefly.xyz](https://tapefly.xyz)。大部分页面不需要钱包；`/run` 远征需要 X Layer 上持有 **1 BEM** 的钱包（只是持仓，不会扣掉）。BEM 奖励来自奖池，不新铸造代币。

### 2026 年 12 月新增

| 功能 | 作用 |
|---|---|
| `/run` 远征 | 12 波虫潮、中期首领和最终机械蛛母；波间升级，死亡后从本波整备重来 |
| 大脑驾驶 | 让 NAND 电路替你飞，随时按 `E` 接管；选了哪颗大脑、何时切换都会写进日志 |
| BEM 通关奖励 | 服务端重放确认胜利后，用 EIP-712 凭据从合约发 BEM；金额由服务器算，客户端说了不算 |
| `/records` | 公开战绩：已验证通关、自报失败、击杀、时长、已发 BEM |
| 手机端 | 可收纳大脑面板、摇杆与动作键、全屏模式，以及钱包 App 内浏览器的连接引导 |
| 合约 | `TapeFlyBEMClaim.sol`，链上硬上限 `maxPerClaim` / `maxPerUser` / `maxTotal` |

### 页面一览

`/` 每日培养皿 · `/run` 12 波远征 · `/workshop` 装配工坊 · `/build` 规则编译器 · `/play` 大脑学校 · `/brawl` `/vs` 对战 · `/board` 赛季榜 · `/tapeout` 流片验证 · `/verify` `/proof` `/calibrate` 证明与校准 · `/lineage` 传承 · `/records` 战绩 · `/agents` Agent API。

### 通关奖励怎么发

1. X Layer 上持有至少 **1 BEM** 的钱包开局；服务端登记 `runId`，并签发包含本局 seed 的票据。
2. 客户端把每一步输入和离散操作（选卡、购物、冲刺、开波、重来、切换大脑、载入哪颗大脑）记成紧凑的 base64url 日志。
3. 胜利时服务端**用自己的引擎重放整局**，只有引擎自己走到 `VICTORY` 才发重放证明。控制台改状态没用。
4. 金额是**当前奖池**的 HMAC 加权份额：1% / 3% / 8%，乘以危险加成，再夹在链上 `maxPerClaim`（3 BEM）和实际余额之间。池子为空就拒绝签名。
5. 服务端签 EIP-712 凭据，玩家在链上用 `TapeFlyBEMClaim` 领取。

诚实边界：1 BEM 是**经济门槛**，不是身份认证；失败只做自报记录（服务端无法证明"真的输了"）；奖励合约已部署但**未经审计**；奖池多大就发多少，池子小奖励就很小。每钱包上限：每天 3 局、每天 1.5 BEM、终身 5 BEM。

| 项目 | 值 |
|---|---|
| BEM 代币（X Layer） | `0x60e62efa9405d6873c5deabd4e6cc91c25363952`（8 位小数） |
| 奖励合约 | `0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF` |
| 链 | X Layer 主网，chain ID 196，RPC `https://rpc.xlayer.tech` |
| 门槛 | 持有 1 BEM，不扣除 |

### 链上证明快照

官方大脑 `FFW-NAND/1`，12 输入 → 3 输出，**50 门 NAND**，深度 9，序列化 **350 字节**，SHA-256 `a7631170…443d4dd`，X Layer 电路 **#1**，处理器 `0x484f232C…99F5AB8`，交易 `0x1c295419…4e214a`，**4,096 / 4,096** 答案一致。本地复现：`npm ci && npm run verify:onchain`。

### 本地开发

需要 **Node.js 22**；合约测试还需要 Foundry。

```bash
npm ci
npm run dev          # http://localhost:3000
npm run typecheck
npm test             # 290 个测试
npm run check        # CI 的全部检查 + build
npm run contracts:test
```

生产环境是**单 Node 进程**（见 [DEPLOY.md](./DEPLOY.md)），不要开 cluster 模式：奖励账本是按进程本地文件维护的。

### 配置

本地试玩无需任何环境变量；`.env.example` 是起点。`NEXT_PUBLIC_BEMCLAIM_CONTRACT` 是奖励合约地址；`TAPEFLY_CLAIM_SIGNER_KEY` 和 `TAPEFLY_BEM_REWARD_SECRET` 只在服务端使用，**绝不提交**；`TAPEFLY_BEM_DATA_DIR` 是账本目录；`TAPEFLY_BEM_GATE` 默认 `bem`，`TAPEFLY_BEM_GATE_MIN` 默认 `100000000`（1 BEM）。

### 仓库结构

`app/` 页面与 API · `sim/` 引擎、编译、账本、重放与奖励 · `contracts/` Solidity 合约与 Foundry 测试 · `tests/` 测试 · `scripts/` 工具 · `config/` 链上证明 · `docs/` 设计与协议文档 · `challengers/` 社区大脑 · `anchors/` 每日传承锚点。

### 证明的边界

链上检查证明的是：部署的电路来自提交的字节，且对全部 4,096 种输入返回同样的三位答案。它**不**证明生物连接组、科学有效性、第三方认证或任何金融价值。重放证明"这些输入在标准规则下真的赢了"，不证明背后是人。这些边界是刻意保留的：小而真实的声明比大而不可验证的声明更有用。

### 贡献与许可

欢迎贡献：[CONTRIBUTING.md](./CONTRIBUTING.md)、[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)、[SECURITY.md](./SECURITY.md)、[issues](https://github.com/tapefly/tapefly/issues)。提交大脑请把规则或网表 JSON 放到 `challengers/<github-handle>/<name>.json` 并开 PR，CI 会从电路重新计算分数。

独立项目，作者 **Richard**，为 TapeOut 生态而做。TapeFly 不是 TapeOut、OKX 或 X Layer 的官方产品。许可 [MIT](./LICENSE)。
