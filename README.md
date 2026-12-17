<div align="center">

<a href="https://tapefly.xyz"><img src="./docs/assets/readme/banner.svg" alt="TapeFly — a fruit fly whose entire brain is 50 NAND gates" width="100%"></a>

<h3>Give an on-chain circuit a job. Check every decision it makes.</h3>

<p>
<a href="https://tapefly.xyz/run"><b>Play</b></a> ·
<a href="https://tapefly.xyz/workshop">Workshop</a> ·
<a href="https://tapefly.xyz/tapeout">Verify on X Layer</a> ·
<a href="https://tapefly.xyz/agents">Agent API</a> ·
<a href="https://tapefly.xyz/docs">Docs</a> ·
<a href="./README.zh-CN.md">中文</a>
</p>

<p>
<a href="https://github.com/tapefly/tapefly/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tapefly/tapefly/ci.yml?branch=main&label=CI" alt="CI"></a>
<a href="https://tapefly.xyz/tapeout"><img src="https://img.shields.io/badge/X%20Layer-circuit%20%231%20·%204096%2F4096-7c5cff" alt="X Layer circuit #1, 4096/4096 answers verified"></a>
<a href="https://tapefly.xyz/api/v1/health"><img src="https://img.shields.io/badge/live-API-10b981" alt="Live API"></a>
<img src="https://img.shields.io/badge/tests-290%2F290-2ea44f" alt="290 tests passing">
<img src="https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white" alt="Node 22">
<a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

</div>

---

## Status (as of 2026-12-16)

**Chain:** X Layer mainnet (chain 196). Everything TapeFly puts on chain is on X Layer.

| | |
|---|---|
| TapeFly public processor | [`0x484f232CdDF96E57F40527D947cbB67eb99F5AB8`](https://www.okx.com/web3/explorer/xlayer/address/0x484f232CdDF96E57F40527D947cbB67eb99F5AB8) |
| Official brain, Circuit #1 | taped out 2026-11-19 · [tx](https://www.okx.com/web3/explorer/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a) · 50 NAND, depth 9, 350 bytes · 4,096/4,096 verified on chain |
| Research brain | taped out 2026-11-27 · [tx](https://www.okx.com/web3/explorer/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017) · 337 gates · 11 inputs → 2,048 / 2,048 verified |
| Netlist SHA-256 | `a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd` |
| BEM clear rewards | project-funded prize pool on X Layer; free play, 1 BEM only for reward eligibility, verified wins claimable at `/rewards` |

**Built during X Layer TapeOut Accelerate (Nov 2026 – Dec 7, 2026):** dated, linked list at https://tapefly.xyz/buildx

**Verify (no wallet):** `npm ci && npm run judge:check`, or https://tapefly.xyz/verify

TapeFly turns a [TapeOut](https://tapefly.xyz/tapeout) circuit into a living game character. The fly's brain is a 50‑gate NAND netlist. Every decision it can ever make fits in a 4,096‑row table. The same 350 bytes run in your browser and as circuit #1 on X Layer, and anyone can check every answer through free, read‑only calls.

It is also a complete, MIT‑licensed toolkit for the next team that wants to put circuits into games: a rules‑to‑NAND compiler, a register‑aware workshop compiler, exhaustive verification, TapeOut byte export, a deterministic replay engine and an anti‑farm reward layer.

## Contents

- [Why TapeFly exists](#why-tapefly-exists)
- [At a glance](#at-a-glance)
- [Verify it yourself in one command](#verify-it-yourself-in-one-command)
- [What you can play](#what-you-can-play)
- [How it works](#how-it-works)
- [Build on TapeFly](#build-on-tapefly)
- [On-chain addresses](#on-chain-addresses)
- [Run, test and deploy](#run-test-and-deploy)
- [Enter a brain](#enter-a-brain)
- [What the proofs do and do not establish](#what-the-proofs-do-and-do-not-establish)
- [Roadmap](#roadmap)
- [Repository map](#repository-map)

## Why TapeFly exists

TapeFly answers two questions.

**Playing is free.** Every mode works without a wallet. Holding 1 BEM on X Layer only makes a `/run` eligible for the BEM clear reward — the game itself is exactly the same either way.

**What is an on-chain circuit for?** TapeOut turned NAND gates into on-chain assets. Most people cannot design a gate-level circuit, and a circuit whose only job is to mine has no reason to be good. TapeFly gives a circuit three things it lacked:

| | What TapeFly adds | Where it lives |
|---|---|---|
| **A reason to exist** | It is a character's brain. It flies a fruit fly through a roguelike, a physics workshop and a fighting arena. | `/run`, `/workshop`, `/brawl` |
| **A score** | The same interface, level and physics let brains be compared. How far it flies and how often it wins can be replayed by anyone. | `sim/expedition`, `sim/arena.ts` |
| **A cost** | Taping out burns one NAND per gate. Fewer gates means a cheaper tape-out and a better rank (gates × depth³). | `/tapeout`, `sim/tapeout.ts` |

**Can an AI decision be checked instead of trusted?** A large model has billions of parameters and its constraints live in a prompt that can be rewritten. TapeFly goes the other way: make the brain small enough to enumerate. Twelve input bits give exactly 4,096 situations. Every answer is public, the bytes are immutable once taped out, and the chain answers every question for free.

## At a glance

| Property | Value |
|---|---|
| Official brain | `FFW-NAND/1` · 50 NAND gates · depth 9 · 12 → 3 bits · no memory cells |
| Encoded size | 350 bytes · SHA-256 `a763117011fe4c4be7106d9b0d2c78fe79b81c15ccc2a6531c9263b4f443d4dd` |
| On-chain check | X Layer circuit #1 · stored bytes identical · `eval` answers 4,096 / 4,096 identical |
| Ranking cost | gates × depth³ = **36,450** |
| Design space at this interface | 8<sup>4,096</sup> ≈ 10<sup>3,699</sup> possible brains |
| Tape-out cost | NAND is 0.01 BEM on the TapeFly processor, so the official brain needs ≈ 0.5 BEM of NAND plus protocol and tape-out fees |
| Brain pilot | one circuit decision every 6 engine ticks (10 per second), every gate's 0/1 shown live |
| Action log | 5 bytes per step · 16 discrete operations · aim quantised to 1/64 world unit · deflate-compressed |
| Workshop | 21 levels in 3 chapters + sandbox (4 arenas) · 14 part types · sequential circuits with registers |
| Research brain | FlyWire-derived circuit, 337 gates, taped out on research processor `0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322`, 11 inputs → 2,048 / 2,048 answers verified |
| Quality gates | 30 test files · Foundry contract tests · CI re-asks every official circuit all 4,096 questions on chain |

<table>
<tr>
<td width="50%"><img src="./docs/assets/screens/expedition-wave10.png" alt="Petri Expedition, wave 10: a mechanical fly against a swarm"></td>
<td width="50%"><img src="./docs/assets/screens/expedition-sniper.png" alt="Petri Expedition: sniper lines and blade wings"></td>
</tr>
<tr>
<td align="center"><sub>Petri Expedition · twelve waves of swarm, a NAND brain at the controls</sub></td>
<td align="center"><sub>Every run is a pure function of seed and inputs, so it can be replayed</sub></td>
</tr>
<tr>
<td width="50%"><img src="./docs/assets/readme/workshop-bench.jpg" alt="Workshop bench: parts, thrust-to-weight, balance and gate count"></td>
<td width="50%"><img src="./docs/assets/readme/brain-brawl.jpg" alt="Brain Brawl: tactic chips priced in gates under a 16-gate budget"></td>
</tr>
<tr>
<td align="center"><sub>Workshop · wiring compiles to real NAND gates, live gate count</sub></td>
<td align="center"><sub>Brain Brawl · tactic chips are priced in gates ("bite" = 11)</sub></td>
</tr>
</table>

## Verify it yourself in one command

```bash
git clone https://github.com/tapefly/tapefly && cd tapefly
npm ci
npm run verify:onchain
```

The verifier reads `netlist(1)` from the TapeFly processor on X Layer, compares its SHA-256 with the committed 350 bytes, then calls `eval(1, input)` for all 4,096 possible inputs and compares each answer with the rules. It needs no wallet, private key, token or account.

`npm run judge:check` runs the content check, type check, every test, the ledger, board, anchor and arena checks, and a production build in one go.

<details>
<summary><b>What the 350 bytes look like</b></summary>
<br>
<img src="./docs/assets/readme/official-brain-bytes.jpg" alt="The official brain's 50 records: opcode 00 (NAND) followed by the two signals each gate reads">

Each 7-byte record is one NAND gate: opcode `00`, then the two signals it reads. Signals 0 and 1 are constants, 2–13 are the fly's 12 input bits, and each gate adds one more signal. The last three gates are the answer.
</details>

## What you can play

| Mode | Route | What it is | Where the circuit is |
|---|---|---|---|
| **Petri Expedition** | [`/run`](https://tapefly.xyz/run) | A roguelike: 12 waves, 11 fly strains, danger 0–5 (+8 % enemy HP and damage per level), final boss MATRIARCH‑08. Shop between waves, combine weapons, wire a NAND brain. | Press **E** or pick *Who flies: a NAND brain* and the circuit drives the fly. A cleared run's verified brain can be taped out directly from `/tapeout`. |
| **Workshop** | [`/workshop`](https://tapefly.xyz/workshop) | Build a robot fly from parts on a grid. Wing placement, ballast and mass are real physics; parts snap on impact. | Every nerve compiles to NAND. Memory cells, toggles and a metronome make sequential circuits (reference solutions 8 gates / 1 state bit up to 23 gates / 4 state bits). Chip view lights up live; export Verilog and TapeOut bytes. |
| **Brain Brawl** | [`/brawl`](https://tapefly.xyz/brawl) | 1v1 fights with wind-ups, shields, dodges and interrupts. 11 tactic chips, 6 body parts, 8 rivals, free practice, challenge links. | Chips are rules read top to bottom; the whole brain compiles to one netlist under a gate budget. Shared logic costs less. Write your own rules in [`/brawl/editor`](https://tapefly.xyz/brawl/editor). |
| **Tape out** | [`/tapeout`](https://tapefly.xyz/tapeout) | Buy NAND, tape a brain out from your own wallet, then have the site ask the new circuit all 4,096 questions. | The circuit NFT is the brain itself. |
| **Records** | [`/records`](https://tapefly.xyz/records) | Public ledger of runs. | Verified victories, self-reported defeats and BEM paid are listed separately. |
| **Agents** | [`/agents`](https://tapefly.xyz/agents) | Open JSON API (`/api/v1/*`) so outside agents can design, fight and prove brains. | `npm run agent:demo`, `npm run agent:proof` |
| **Research** | [`/research`](https://tapefly.xyz/research) | FlyOne lab: a circuit derived from the FlyWire fruit-fly connectome. | 337 gates, taped out on the research processor, 11 inputs → 2,048 / 2,048 answers verified. |

The lab archive (`/forage`, `/vs`, `/board`, `/build`, `/lab`, `/play`, `/evo`, `/calibrate`, `/verify`, `/lineage`) keeps the original daily-dish experiment, the 64 × 64 calibration board and the browser transcript verifier.

## How it works

### 1. One netlist, two places

A brain exists in exactly one form: a NAND netlist in TapeOut's byte format. The bytes that run in the game are the bytes stored on chain. There is no "game version" and "chain version".

```mermaid
flowchart LR
    A["Rules · wiring · tactic chips"] --> B["Compiler<br/>sim/compile.ts · sim/workshop/compile.ts"]
    B --> C["NAND netlist<br/>12 → 3 bits"]
    C --> D{"Exhaustive check<br/>all 4,096 inputs"}
    D -->|identical| E["TapeOut bytes<br/>7 bytes per gate"]
    E --> F["Game engine<br/>evaluates gate by gate"]
    E --> G["tapeout(bytes, 12, 3)<br/>X Layer · 1 NAND burned per gate"]
    G --> H["Circuit NFT<br/>free read-only eval"]
    H -. CI re-asks all 4096 questions .-> D
```

### 2. A deterministic engine anyone can replay

The engine is a pure function of `(seed, options, inputs)`. It reads no clock, and all randomness comes from the seed. If you log every input, anyone can re-run the exact fight. The wire format lives in [`sim/expedition/action-log.ts`](./sim/expedition/action-log.ts):

| Record | Layout | Size |
|---|---|---|
| `STEP` | flag byte (up · down · left · right · fire · autopilot · auto-aim) + `int16 aimX` + `int16 aimZ` | 5 bytes |
| `ACTION` | `0x80 \| code` + arguments; 16 codes: dash, overclock, draft, wave, buy, combine, reroll ×2, sell, move, remove chip, lock, retry, brain pilot on/off, pick a brain, **upload a whole netlist** | 1 byte + args |
| Player-built brain | the netlist itself, 4 bytes per gate | ≈ 200 bytes for 50 gates |
| Log | `base64url([codec][records])`, codec 1 = deflate-raw | — |

Aim is quantised to 1/64 world unit **before** it reaches the engine, so the browser and the server see the same number and a float printed by one runtime cannot drift in another.

### 3. Rewards only for wins the server replays itself

A client saying "I won" pays nothing. The server re-runs the whole log with the same engine and pays only for a victory it produced itself.

```mermaid
sequenceDiagram
    actor P as Player
    participant S as TapeFly server
    participant C as TapeFlyBEMClaim (X Layer)
    P->>S: start run (wallet)
    S->>S: sybil gate: hold ≥ 1 BEM (read fails → deny)
    S-->>P: run ticket (HMAC, binds wallet · runId · seed, 30 min)
    P->>P: play; recorder logs every step and action
    P->>S: action log
    S->>S: replay the full run with the same engine
    S-->>P: replay proof only on VICTORY (pins danger and seed)
    P->>S: request voucher
    S->>S: per-wallet caps · min run length · signer health
    S-->>P: EIP-712 voucher (15 min deadline, one-time nonce)
    P->>C: claim(voucher)
    C->>C: maxPerClaim · maxPerUser · maxTotal
    C-->>P: BEM
```

| Layer | Default (env var) |
|---|---|
| Amount | HMAC(runId) picks a tier: 70 % → 1 % of the pool, 25 % → 3 %, 5 % → 8 %; × (1 + 0.25 × danger); clamped to `maxPerClaim` and the pool |
| Runs per wallet per day | 3 (`TAPEFLY_BEM_DAILY_RUNS`) |
| BEM per wallet per day | 1.5 (`TAPEFLY_BEM_DAILY_WALLET`) |
| BEM per wallet, lifetime | 5 (`TAPEFLY_BEM_TOTAL_WALLET`) |
| Run length | at least 180 s, at most 6 h (`TAPEFLY_BEM_MIN_RUN_SEC`, `TAPEFLY_BEM_MAX_RUN_SEC`) |
| Who may play for rewards | anyone can play for free; a reward-eligible run needs ≥ 1 BEM (`TAPEFLY_BEM_GATE=bem`, `TAPEFLY_BEM_GATE_MIN`); `passport` and `none` also supported |
| Tampering | a danger‑0 win relabelled danger‑5 loses on replay; a verified victory cannot be overwritten; a voucher is refused if the server key and the contract's `signer()` differ |
| Contract | [`contracts/src/TapeFlyBEMClaim.sol`](./contracts/src/TapeFlyBEMClaim.sol): EIP-712, pausable, re-entrancy guarded, hard caps the owner can lower at once |

### 4. Gate count is cost, and smaller can be stronger

Taping out burns one NAND per gate and NAND is bought with BEM, so a 17-gate brain costs about a third of a 50-gate one. TapeOut ranks circuits by gates × depth³. In an internal bot sweep of the expedition (12 runs per brain), a 17-gate brain reached wave 10.8 on average, further than the 50-gate official brain at 9.8. Compressing a brain without losing behaviour is a real design problem with a real payoff.

## Build on TapeFly

Everything below is MIT licensed and tested. Take the piece you need.

| You want | Start here |
|---|---|
| Rules → NAND, with a 4,096-input equivalence proof | [`sim/program.ts`](./sim/program.ts), [`sim/compile.ts`](./sim/compile.ts), [`sim/netlist.ts`](./sim/netlist.ts) |
| Visual wiring → NAND with registers (stateful circuits) | [`sim/workshop/compile.ts`](./sim/workshop/compile.ts), [`sim/workshop/brain.ts`](./sim/workshop/brain.ts) |
| TapeOut byte export and on-chain verification | [`sim/tapeout.ts`](./sim/tapeout.ts), [`scripts/tapeout.ts`](./scripts/tapeout.ts) |
| A circuit driving a real-time game | [`sim/expedition/pilot.ts`](./sim/expedition/pilot.ts), [`sim/expedition/engine.ts`](./sim/expedition/engine.ts) |
| Replayable action logs | [`sim/expedition/action-log.ts`](./sim/expedition/action-log.ts), [`sim/expedition/replay.ts`](./sim/expedition/replay.ts) |
| Anti-farm on-chain rewards | [`sim/bem-rewards.ts`](./sim/bem-rewards.ts), [`contracts/src/TapeFlyBEMClaim.sol`](./contracts/src/TapeFlyBEMClaim.sol) |
| A shared brain interface other apps can load | [`docs/tap/`](./docs/tap) · profiles `FLY-12x3/1` (foraging) and `DUEL-12x3/1` (fighting) |
| An agent that designs and proves brains | [`docs/AGENTS.md`](./docs/AGENTS.md), `GET /api/v1/brawl`, `POST /api/v1/workshop/agent` |

## On-chain addresses

All on-chain features run on **X Layer mainnet (chain 196)**. The committed source of truth is [`config/tapeout.json`](./config/tapeout.json).

| What | Address / transaction |
|---|---|
| TapeOut factory | [`0x1f09daefa827f02cbb40967cc91b259763760761`](https://www.oklink.com/xlayer/address/0x1f09daefa827f02cbb40967cc91b259763760761) |
| TapeFly public processor | [`0x484f232CdDF96E57F40527D947cbB67eb99F5AB8`](https://www.oklink.com/xlayer/address/0x484f232CdDF96E57F40527D947cbB67eb99F5AB8) |
| Processor NAND (transistors) | [`0x23772dab67EE8293698E32AEeB685D49C9f1AE51`](https://www.oklink.com/xlayer/address/0x23772dab67EE8293698E32AEeB685D49C9f1AE51) |
| Official brain · circuit #1 tape-out (2026‑11‑19) | [`0x1c2954…4e214a`](https://www.oklink.com/xlayer/tx/0x1c295419960bb4711d4e9229e34247218f0d9cb21ca4749f1765a9542c4e214a) |
| Research processor | [`0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322`](https://www.oklink.com/xlayer/address/0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322) |
| Research brain tape-out (2026‑11‑27) | [`0xf0dc45…33d017`](https://www.oklink.com/xlayer/tx/0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017) |
| BEM token (8 decimals) | [`0x60e62efa9405d6873c5deabd4e6cc91c25363952`](https://www.oklink.com/xlayer/address/0x60e62efa9405d6873c5deabd4e6cc91c25363952) |
| BEM clear-reward contract | [`0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF`](https://www.oklink.com/xlayer/address/0x087cca8DB0B6D1c17Ba837e2629127A2C3D3d0cF) · `maxPerClaim` 3 BEM · `maxPerUser` 5 BEM · `maxTotal` 100 BEM |

## Run, test and deploy

Requires **Node.js 22**. Contract tests also need [Foundry](https://book.getfoundry.sh/).

```bash
npm ci
npm run dev          # http://localhost:3000
npm run check        # everything CI runs, plus the build
```

<details>
<summary><b>Useful scripts</b></summary>

| Script | What it does |
|---|---|
| `npm test` | All 30 test files under `tests/` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run verify:onchain` | Compare stored bytes and ask circuit #1 all 4,096 questions |
| `npm run tapeout -- bytes` | Print the exact TapeOut call arguments |
| `npm run replay -- 2026-10-16 --check` | Replay one daily transcript byte for byte |
| `npm run lineage -- --check` | Recompute the lineage ledger from the founder |
| `npm run board -- --check --show` | Validate every brain under `challengers/` and recompute scores |
| `npm run contracts:test` | Foundry tests for the claim contracts |
| `npm run agent:demo` | An agent that builds a Brawl brain through the API alone |
| `npm run agent:proof` | Workshop level + exhaustive circuit proof from an external process |
</details>

**CI** ([`ci.yml`](./.github/workflows/ci.yml)) runs on every push and pull request: type check → tests → lineage recompute → replay and re-hash every agent record → validate every challenger brain and recompute its score from the circuit → ask every official on-chain circuit all 4,096 questions → check the TapeOut bytes still hash to the committed value → production build. CodeQL and dependency review run alongside it.

**Production** is one Node process behind an HTTPS reverse proxy, no database: published designs and the reward ledger are append-only files. See [DEPLOY.md](./DEPLOY.md).

<details>
<summary><b>Environment variables</b></summary>

| Name | Needed | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | recommended | Public address for share cards and the sitemap |
| `PORT` | optional | Port for `npm start` (default 3000) |
| `WORKSHOP_DATA_DIR` | recommended | Published designs and verified X Layer records |
| `XLAYER_RPC` | optional | RPC for reading back player transactions |
| `NEXT_PUBLIC_TAPEFLY_CLAIMS_CONTRACT`, `TAPEFLY_CLAIMS_DEPLOY_BLOCK` | claims only | Circuit claim contract |
| `TAPEFLY_CLAIM_SIGNER_KEY`, `TAPEFLY_CLAIM_ATTEMPT_SECRET` | claims and rewards | Server signer and attempt-token secret |
| `NEXT_PUBLIC_BEMCLAIM_CONTRACT` | rewards only | `TapeFlyBEMClaim` address |
| `TAPEFLY_BEM_REWARD_SECRET` | rewards only | HMAC secret for tickets, proofs and tiers |
| `TAPEFLY_BEM_DATA_DIR` | rewards only | Reward ledger location |
| `TAPEFLY_BEM_*` | optional | Caps and gate, see [How it works §3](#3-rewards-only-for-wins-the-server-replays-itself) |

A complete commented list is in [`.env.example`](./.env.example). No private key belongs in this repository.
</details>

## Enter a brain

1. Build a brain in [`/build`](https://tapefly.xyz/build), [`/brawl/editor`](https://tapefly.xyz/brawl/editor) or the [Workshop](https://tapefly.xyz/workshop).
2. Export the entry JSON (rule programs, netlist JSON and TapeOut hex are all accepted).
3. Add it as `challengers/<github-handle>/<name>.json` and open a pull request.

CI recomputes every score from the circuit itself. A number in your entry is never trusted.

## What the proofs do and do not establish

**They establish** that the deployed circuit was produced from the committed bytes, that it returns the same three bits as the rules for every possible input, that a paid victory is one the server replayed itself, and that anyone can repeat the on-chain check for free.

**They do not establish** that the circuit is a full biological connectome, that the 85.30 % agreement with the reference implementation `FLY-LIF/0` is anything more than an internal calibration, that a run was played by a human (handing control to the circuit is part of the game, which is why rewards are capped), or that any circuit or token has financial value. TapeFly has not issued a token, and nothing here promises yield or returns.

A smaller claim that can be checked is worth more than a larger one that cannot.

## Roadmap

**Live:** Petri Expedition with brain pilot · Workshop (21 levels + sandbox) · Brain Brawl · open agent API · tape-out panel · official brain on X Layer · server-replayed BEM rewards · public records.

**Next:** daily seeds from X Layer block hashes · Brawl brains taped out from the result screen · daily board · TAP interface draft submitted to TapeOut · lineage hashes on chain.

**Planned:** agent league and live matches · brains with LATCH memory · Brawl brains offered as NPC brains to other TapeOut games.

## Repository map

```text
app/          Next.js 15 app: pages, open API (/api/v1), share cards
sim/          deterministic engines, compilers, netlists, ledgers, rewards
  expedition/   roguelike engine, brain pilot, action log, replay
  workshop/     physics, stateful brain, register-aware compiler
contracts/    Foundry: TapeFlyBEMClaim, circuit claims, tests and deploy scripts
scripts/      replay, lineage, board, calibration, tape-out and agent tools
tests/        30 test files: engine, circuits, replay, rewards, routes, chain format
config/       committed processor, circuit and contract addresses
challengers/  public brains and frozen season records
docs/         TAP interface draft, agent protocol, design and research notes
deweb-proof/  static, script-free proof page
```

## Community

- Contribute: [CONTRIBUTING.md](./CONTRIBUTING.md) · Code of conduct: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- Security: [SECURITY.md](./SECURITY.md), preferably through GitHub private vulnerability reporting
- History: [CHANGELOG.md](./CHANGELOG.md) · Bugs and ideas: [Issues](https://github.com/tapefly/tapefly/issues)

TapeFly is an independent project built for the TapeOut ecosystem. It is not an official TapeOut, OKX or X Layer product.

## License

[MIT](./LICENSE)
