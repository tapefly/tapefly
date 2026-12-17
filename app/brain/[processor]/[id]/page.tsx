import type { Metadata } from "next";
import Link from "next/link";
import { isAddress, createPublicClient, http } from "viem";
import { SiteFooter, SiteNav } from "@/app/components/ui/Shell";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";
import { PROCESSOR_ABI } from "@/sim/onchain";
import { readBrains } from "@/sim/brain-index";
import "./brain.css";

export const metadata: Metadata = { title: "我的大脑 — TapeFly", description: "链上电路、设计者、网表哈希与流片证据。" };

const pub = createPublicClient({ chain: XLAYER_CLAIM_CHAIN, transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) }) as ReturnType<typeof createPublicClient>;

export default async function BrainPage({ params }: { params: Promise<{ processor: string; id: string }> }) {
  const { processor, id } = await params;
  const valid = isAddress(processor) && /^\d+$/.test(id);
  let netlist = "", owner = "", gates = 0;
  if (valid) {
    try {
      const [n, o] = await Promise.all([
        pub.readContract({ address: processor, abi: PROCESSOR_ABI, functionName: "netlist", args: [BigInt(id)] }) as Promise<`0x${string}`>,
        pub.readContract({ address: processor, abi: PROCESSOR_ABI, functionName: "ownerOf", args: [BigInt(id)] }) as Promise<`0x${string}`>,
      ]);
      netlist = n;
      owner = o;
      gates = Math.max(0, (n.length - 2) / 6);
    } catch { /* show the unavailable state below */ }
  }
  const entry = (await readBrains()).find((b) => b.processor.toLowerCase() === processor.toLowerCase() && b.circuitId === id);

  return (
    <main>
      <SiteNav here="/brains" />
      <article className="page brain-page">
        <p className="kicker">TapeOut circuit</p>
        <h1>链上大脑 #{id}</h1>
        {!netlist || netlist === "0x" ? (
          <p className="lede">这个电路在链上不存在，或暂时读不到。检查处理器地址和电路编号。</p>
        ) : (
          <>
            <p className="lede">设计者（电路 NFT 持有者）：<code>{owner}</code></p>
            <div className="brain-grid">
              <div><small>处理器</small><code>{processor}</code></div>
              <div><small>门数</small><b>{gates}</b></div>
              <div><small>流片交易</small>{entry ? <a href={`https://www.okx.com/web3/explorer/xlayer/tx/${entry.tx}`} target="_blank" rel="noreferrer"><code>{entry.tx.slice(0, 12)}…{entry.tx.slice(-6)}</code></a> : <span>未通过本站索引</span>}</div>
              <div><small>网表 SHA-256</small><code>{entry?.netlistSha256 || "—"}</code></div>
              <div><small>核验</small><b>4096 种输入可在 /verify 免费复核</b></div>
            </div>
            <p className="row"><Link className="btn" href="/verify">自己核验 →</Link><Link className="btn" href={`/tapeout?processor=${processor}`}>用这个处理器流片 →</Link></p>
            <div className="brain-card">
              <b>分享卡片</b>
              <p>TapeFly 链上大脑 #{id} · {gates} 门 · 设计者 {owner.slice(0, 6)}…{owner.slice(-4)}</p>
              <code>https://tapefly.xyz/brain/{processor}/{id}</code>
            </div>
          </>
        )}
      </article>
      <SiteFooter />
    </main>
  );
}
