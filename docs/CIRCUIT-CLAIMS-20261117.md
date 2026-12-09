# TapeFly Genesis Passport

TapeFly Workshop and Brain Brawl now share one optional X Layer claim flow.

> A Genesis Passport is a transferable ERC-721 credential that references a verified circuit hash. It is not a TapeOut Circuit NFT and does not add an on-chain `eval` function. Real executable circuits remain a separate TapeOut tape-out.

## Status on 2026-11-20

- Gameplay integration: implemented.
- Server-side Workshop and Brawl verification: implemented.
- EIP-712 voucher signing: implemented.
- Legacy ERC-1155 contract and historical tests remain available.
- Unified ERC-721 contract and Foundry tests are implemented and passing.
- Shareable claim page and metadata API: implemented.
- Legacy X Layer ERC-1155 deployment: `0x5b817e6f5c6f5d68339254b35746e0af97b2508a` at block `76313936`.
- Unified X Layer ERC-721 deployment: `0xa9dbC85dCd7B12fe122034D911739C56CCa74C1A` at block `76372005`.
- ERC-721 deployment transaction: `0x3e6e27997b7272c0e25788b36642edfc213ed139071c7c0147146712dfa30733`.
- The final legacy snapshot had 731 claims from 680 unique wallets. All 680
  addresses were migrated in 17 confirmed batches and verified as `claimed=true`.

## Player flow

### Workshop

1. The player clears three different formal Workshop levels in the current season.
2. The claim card appears on the level map and in the result dialog.
3. The server rejects the sandbox, stale clears, non-finite timestamps and duplicate levels.
4. The server re-runs all three levels and exhaustively checks each stored design.
5. The server returns a 10-minute, wallet-bound attempt token.
6. The wallet exchanges that token for an EIP-712 voucher, switches to X Layer and calls `claim`.

### Brain Brawl

1. The player wins at least three non-practice fights in one run during the season.
2. Brawl submits the order of shop purchases, sells, moves, rerolls and fights.
3. The server reconstructs the run from `newRun(date)` and replays every action.
4. The final brain is compiled again and its NAND bytes are hashed.
5. Only the current season is eligible; future and historical dates are rejected before replay.
6. A wallet can claim the unified Passport once; later qualifying runs do not create another token.
7. The server issues a short-lived attempt token before signing the EIP-712 voucher.

Practice fights are deliberately excluded from the action log.

## Contract

Current source: `contracts/src/TapeFlyPassport721.sol`

Properties:

- ERC-721 with one deterministic token ID per wallet across every game mode.
- Hard cap of 6,666 tokens.
- Transferable ownership and standard ERC-721 wallet support.
- User-supplied outcomes are not trusted.
- Claims require a server EIP-712 signature.
- A wallet can claim one Workshop or Brawl Passport in the unified collection.
- The owner can batch-migrate legacy ERC-1155 holders with
  `airdropBatch(address[])`; duplicate and already-claimed wallets are skipped.
- Snapshot holders are read from the current ERC-721 owner, so transfers are
  reflected naturally.
- The owner can pause claims and rotate the signer.
- Token metadata and artwork are generated onchain.

## Environment

Client-visible:

```bash
NEXT_PUBLIC_PASSPORT721_CONTRACT=0x...
```

Server-only:

```bash
TAPEFLY_CLAIM_SIGNER_KEY=0x...
TAPEFLY_CLAIM_ATTEMPT_SECRET=0x...
TAPEFLY_PASSPORT721_DEPLOY_BLOCK=<deployment block>
```

The signer key must never be exposed as `NEXT_PUBLIC_*`.

## Build and test

```bash
npm run contracts:test
npm run typecheck
npm test
npm run build
```

Contract:

```bash
cd contracts
forge test -vv
```

## X Layer deployment

1. Create a dedicated claim signer:

```bash
cast wallet new
```

2. Deploy with a separately funded deployer wallet:

```bash
cd contracts
forge create src/TapeFlyPassport721.sol:TapeFlyPassport721 \
  --rpc-url https://rpc.xlayer.tech \
  --private-key "$DEPLOYER_PRIVATE_KEY" \
  --constructor-args \
  "$CLAIM_SIGNER_ADDRESS"
```

3. Set:

```bash
NEXT_PUBLIC_PASSPORT721_CONTRACT=<deployed address>
TAPEFLY_CLAIM_SIGNER_KEY=<claim signer private key>
TAPEFLY_CLAIM_ATTEMPT_SECRET=<separate 32-byte hex secret>
TAPEFLY_PASSPORT721_DEPLOY_BLOCK=<deployment block>
```

4. Rebuild and restart TapeFly.

Until both values are configured, the claim card remains hidden and the voucher API returns `503`.

## Legacy ERC-1155 migration

Collect a fresh deduplicated holder snapshot:

```bash
npm run passport:holders -- \
  --out /tmp/tapefly-passport721-holders.json \
  --batch 40 \
  --rpc https://rpc.xlayer.tech
```

Prepare owner-only airdrop calldata without a private key:

```bash
npm run passport:airdrop -- \
  --snapshot /tmp/tapefly-passport721-holders.json \
  --contract <deployed ERC-721> \
  --out /tmp/tapefly-passport721-airdrop.json
```

Broadcast all batches from the owner wallet:

```bash
TAPEFLY_OWNER_PRIVATE_KEY=0x... npm run passport:airdrop -- \
  --snapshot /tmp/tapefly-passport721-holders.json \
  --contract <deployed ERC-721> \
  --send
```

`airdropBatch` skips zero addresses, duplicate addresses and wallets that have
already claimed an ERC-721 Passport.

After deployment, verify the live configuration without printing either key:

```bash
set -a
. /opt/tapefly/shared/claims.env
set +a
npm run claims:preflight
```

The preflight checks X Layer chain ID `196`, contract bytecode, configured signer
address, the on-chain signer, owner and paused state.

The production environment file is stored outside the release directory so a
new release can be built without copying secrets into source control:

```text
/opt/tapefly/shared/claims.env
```

When starting or restarting the production process manually, load this file
before `pm2 restart tapefly --update-env`.

## API

Prepare a verified, short-lived claim attempt:

```text
POST /api/v1/claims/attempt
```

Workshop:

```json
{
  "address": "0x...",
  "mode": "workshop",
  "payload": {
    "levels": [
      { "level": "level-id-1", "code": "encoded-design-1", "clearedAt": 1763520000000 },
      { "level": "level-id-2", "code": "encoded-design-2", "clearedAt": 1763520300000 },
      { "level": "level-id-3", "code": "encoded-design-3", "clearedAt": 1763520600000 }
    ]
  }
}
```

Exchange the returned `attemptToken` for the signed voucher:

```text
POST /api/v1/claims/voucher
```

```json
{
  "address": "0x...",
  "attemptToken": "<returned by /claims/attempt>"
}
```

Brawl:

```json
{
  "address": "0x...",
  "mode": "brawl",
  "payload": {
    "date": "2026-11-17",
    "actions": [
      { "kind": "buy", "slot": 0 },
      { "kind": "fight" }
    ]
  }
}
```

Metadata:

```text
GET /api/v1/claims/token/<tokenId>
GET /api/v1/claims/image/<tokenId>
GET /api/v1/claims/owned?address=<wallet>
```

## Security boundaries

- The browser cannot choose `cleared`, `winner`, gate count, depth or circuit hash.
- The server does not sign an invalid Workshop circuit.
- The server rejects sandbox, stale-season, duplicate and future-dated inputs.
- The server does not sign a Brawl run that fails deterministic replay.
- Attempt preparation is rate-limited by IP and wallet, is wallet-bound and expires after ten minutes.
- The contract enforces recipient binding, expiry, one-time claims and signer authorization.
- The contract itself does not promise financial value, yield or voting power.
- Future TapeFly token airdrops include Passport holders; snapshot timing,
  allocation and eligibility rules are announced separately.
