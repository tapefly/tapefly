import type { Metadata } from "next";
import Link from "next/link";
import { createPublicClient, http } from "viem";
import { SiteFooter, SiteNav } from "../components/ui/Shell";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";
import { PROCESSOR_ABI } from "@/sim/onchain";
import { readBrains } from "@/sim/brain-index";
import "./brains.css";

export const metadata: Metadata = { title: "玩家大脑 — TapeFly", description: "玩家自己设计并流片到 X Layer 的 NAND 大脑。" };
export const dynamic = "force-dynamic";

const pub = createPublicClient({ chain: XLAYER_CLAIM_CHAIN, transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) }) as ReturnType<typeof createPublicClient>;

export default async function BrainsPage() {
  const all = await readBrains();
  const brains = await Promise.all(all.map(async (b) => {
    try {
      const [n, o] = await Promise.all([
        pub.readContract({ address: b.processor, abi: PROCESSOR_ABI, functionName: "netlist", args: [BigInt(b.circuitId)] }) as Promise<`0x${string}`>,
        pub.readContract({ address: b.processor, abi: PROCESSOR_ABI, functionName: "ownerOf", args: [BigInt(b.circuitId)] }) as Promise<`0x${string}`>,
      ]);
      return { ...b, verified: n !== "0x" && o.toLowerCase() === b.owner.toLowerCase(), gates: Math.max(0, (n.length - 2) / 6) };
    } catch { return { ...b, verified: false, gates: b.gates }; }
  }));
  return (
    <main>
      <SiteNav here="/brains" />
      <article className="page brains-page">
        <p className="kicker">Brains</p>
        <h1>玩家流片的大脑</h1>
        <p className="lede">这里只列通过本站流片的大脑，每条都从 X Layer 重新读取网表和持有者核对。链上电路不可变，任何人都能用 /verify 免费复算。</p>
        <p className="brains-count">{brains.length} 个玩家大脑 · 链上核验 {brains.filter((b) => b.verified).length} 个</p>
        <div className="brains-list">
          {brains.map((b) => (
            <Link className="brain-row" key={`${b.processor}-${b.circuitId}`} href={`/brain/${b.processor}/${b.circuitId}`}>
              <b>电路 #{b.circuitId}</b>
              <span>{b.gates} 门 · 设计者 {b.owner.slice(0, 6)}…{b.owner.slice(-4)}</span>
              <span className={b.verified ? "ok" : "bad"}>{b.verified ? "链上核验通过" : "链上读取失败"}</span>
            </Link>
          ))}
          {brains.length === 0 && <p>还没有玩家流片记录。你可以做第一个。</p>}
        </div>
        <p className="row"><Link className="btn primary" href="/tapeout">流片我的大脑 →</Link></p>
      </article>
      <SiteFooter />
    </main>
  );
}
