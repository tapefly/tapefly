/* GET /api/v1/health — is the world alive, and how far does its ledger reach? */

import { FLY_VERSION, dayString } from "@/sim/engine";
import { COLONY_SIZE, todayColony } from "@/sim/colony";
import { ledgerThrough, committedThrough, lineageDays, LEDGER, foundingOn } from "@/sim/lineage";
import { BRAIN } from "@/sim/netlist";
import { claimContractAddress, claimSignerAccount } from "@/sim/circuit-claims-server";
import { configuredClaimStandard, PASSPORT_MAX_SUPPLY, passport721SoldOut } from "@/sim/circuit-claims";
import { ok } from "../json";

export const dynamic = "force-dynamic";

export function GET() {
  const date = dayString(new Date());
  const c = todayColony(new Date(), foundingOn(date));
  return ok({
    ok: true,
    version: FLY_VERSION,
    today: date,
    colonySize: COLONY_SIZE,
    champion: c.members[c.champion].name,
    brain: { version: BRAIN.version, gates: BRAIN.gates.length, nIn: BRAIN.nIn, nOut: BRAIN.nOut },
    ledger: { version: LEDGER.version, epoch: LEDGER.epoch, through: ledgerThrough(), committedThrough: committedThrough(), days: lineageDays().length },
    circuitClaims: {
      contractConfigured: !!claimContractAddress(),
      signerConfigured: !!claimSignerAccount(),
      attemptSecretConfigured: !!(
        process.env.TAPEFLY_CLAIM_ATTEMPT_SECRET?.trim() ||
        process.env.TAPEFLY_CLAIM_SIGNER_KEY?.trim()
      ),
      deployBlockConfigured: configuredClaimStandard() === "erc721"
        ? !!process.env.TAPEFLY_PASSPORT721_DEPLOY_BLOCK?.trim()
        : !!process.env.TAPEFLY_CLAIMS_DEPLOY_BLOCK?.trim(),
      standard: configuredClaimStandard(),
      maxSupply: configuredClaimStandard() === "erc721" ? PASSPORT_MAX_SUPPLY : null,
      soldOut: passport721SoldOut(),
      network: "X Layer",
      chainId: 196,
    }
  });
}
