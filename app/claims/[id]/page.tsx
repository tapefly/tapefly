import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter, SiteNav } from "../../components/ui/Shell";
import { readCircuitClaim } from "@/app/api/v1/claims/read";
import { CLAIM_MODE } from "@/sim/circuit-claims";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TapeFly Genesis Passport",
  description: "A verified commemorative Genesis Passport from TapeFly.",
};

function brawlDate(activityCode: number) {
  const text = String(activityCode);
  return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export default async function CircuitClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const claim = await readCircuitClaim(id).catch(() => null);
  if (!claim) notFound();

  const workshop = claim.mode === CLAIM_MODE.workshop;
  const brawl = claim.mode === CLAIM_MODE.brawl;
  const legacy = claim.mode === CLAIM_MODE.legacy;
  const date = brawl ? brawlDate(claim.activityCode) : undefined;
  const title = workshop
    ? "Workshop · Three-Level Genesis Passport"
    : brawl
      ? `Brain Brawl Genesis Passport · ${date}`
      : "Legacy Genesis Passport · ERC-721 migration";
  const destination = workshop ? "/workshop" : brawl ? "/brawl" : "/claims";
  const shareText = workshop
    ? "I cleared three Workshop levels with three verified NAND brains in TapeFly."
    : brawl
      ? `I finished the ${date} Brain Brawl with a ${claim.gateCount}-gate NAND brain in TapeFly.`
      : "My early TapeFly Genesis Passport is now a transferable ERC-721 collectible.";
  const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(`https://tapefly.xyz/claims/${id}`)}`;

  return (
    <main>
      <SiteNav />
      <article className="page claim-page">
        <header className="claim-page-head">
          <p className="kicker">Verified commemorative Genesis Passport</p>
          <h1>{title}</h1>
          <p>
            The server reconstructed this result, compiled the circuit and attached its hash.
            The owner is <code>{shortAddress(claim.recipient)}</code>.
          </p>
        </header>

        <div className="claim-page-grid">
          <img className="claim-page-art" src={`/api/v1/claims/image/${id}`} alt={`Genesis Passport art for ${title}`} />
          <section className="panel claim-page-data">
            <span className="dtag live">X Layer · ERC-721 · transferable</span>
            <div className="claim-page-stats">
              <div><small>Mode</small><b>{workshop ? "Workshop" : brawl ? "Brain Brawl" : "Legacy migration"}</b></div>
              {!legacy && <div><small>Season</small><b>{claim.seasonId}</b></div>}
              {!legacy && <div><small>{workshop ? "Levels cleared" : "Date"}</small><b>{workshop ? claim.activityCode : date}</b></div>}
              {!legacy && <div><small>NAND gates</small><b>{claim.gateCount}</b></div>}
              {!legacy && <div><small>Logic depth</small><b>{claim.depth}</b></div>}
              {!legacy && <div><small>State bits</small><b>{claim.stateBits}</b></div>}
              {!legacy && <div><small>{workshop ? "Total clear time" : "Wins"}</small><b>{workshop ? `${(claim.score / 10).toFixed(1)}s` : claim.score}</b></div>}
            </div>
            <div className="claim-page-hash">
              <small>Circuit bytes hash</small>
              <code>{claim.circuitHash}</code>
            </div>
            <p className="fine">
              This is one of 6,666 transferable Genesis Passport NFTs. It is not a TapeOut Circuit
              NFT and does not provide an on-chain <code>eval</code> function.
            </p>
            <p className="fine">
              Future official TapeFly token airdrops will include Genesis Passport holders.
              Snapshot timing, allocation and claim rules will be announced separately.
            </p>
            <div className="row">
              <a className="btn primary" href={shareUrl} target="_blank" rel="noreferrer">Share on X</a>
              <Link className="btn" href={destination}>{workshop ? "Open Workshop" : brawl ? "Open Brain Brawl" : "Open Passport Hub"}</Link>
              <Link className="btn" href="/tapeout">Tape out a real Circuit NFT</Link>
              <a className="btn" href={`/api/v1/claims/token/${id}`} target="_blank" rel="noreferrer">Metadata JSON</a>
            </div>
          </section>
        </div>
      </article>
      <SiteFooter />
    </main>
  );
}

