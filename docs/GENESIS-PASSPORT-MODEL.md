# TapeFly Genesis Passport

## What the asset is

TapeFly Genesis Passport is a transferable ERC-721 participation credential
on X Layer. It records that a server-verified Workshop or Brain Brawl result
produced a particular circuit hash, gate count and depth.

It is **not** an executable TapeOut Circuit NFT. It has no on-chain `eval`
function. A real circuit continues to use the separate TapeOut tape-out flow.

## Supply policy

- One unified Genesis Passport per wallet across Workshop, Brain Brawl and the
  legacy migration.
- The collection is capped at 6,666 tokens.
- Passports are transferable ERC-721 tokens.
- Existing ERC-1155 holders are migrated with the owner-only
  `airdropBatch(address[])` function.

This prevents repeated low-value claims while allowing the Passport to become a
normal, transferable collectible.

## Future ecosystem snapshot

Genesis Passport holder addresses enter the candidate set for future TapeFly
ecosystem reward snapshots. Snapshot ownership is read from the current ERC-721
owner.

The eventual snapshot should be generated from `CircuitClaimed` events using:

```bash
export XLAYER_RPC=https://rpc.xlayer.tech
export NEXT_PUBLIC_PASSPORT721_CONTRACT=0x...
export TAPEFLY_PASSPORT721_DEPLOY_BLOCK=<deployment block>
npm run claims:snapshot
```

The output contains unique holder addresses, passport modes and token IDs. Future
distribution terms should use that output rather than manually collecting wallet
addresses.

## Wording boundary

Acceptable:

> Future official TapeFly token airdrops will include Genesis Passport holders.
> Snapshot timing, allocation and eligibility rules will be announced separately.

Not acceptable unless a separate legal and product decision explicitly supports
it:

- a guaranteed airdrop;
- a guaranteed token amount;
- a guaranteed price or resale value;
- profit, yield or revenue from holding a passport.

The strong expectation comes from being an early participant and snapshot
candidate, not from presenting the passport as an investment.
