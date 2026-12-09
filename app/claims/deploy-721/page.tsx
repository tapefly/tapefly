import type { Metadata } from "next";
import { SiteFooter, SiteNav } from "@/app/components/ui/Shell";
import config from "@/config/tapeout.json";
import snapshot from "@/data/passport721-legacy-holders-20261120-final.json";
import DeployPassport721 from "./DeployPassport721";

export const metadata: Metadata = {
  title: "Deploy TapeFly Passport 721",
  robots: { index: false, follow: false },
};

export default function DeployPassport721Page() {
  return (
    <main>
      <SiteNav here="/claims" />
      <article className="page claims-hub">
        <header className="claims-hub-head">
          <span className="dtag next">Operator only · X Layer</span>
          <h1>部署统一 ERC-721 Genesis Passport</h1>
          <p className="lede">
            钱包将成为合约 owner。领取签名地址固定为服务器 signer，合约上限 6,666 枚，
            并带 owner-only 批量 airdrop 函数。
          </p>
        </header>
        <DeployPassport721
          contract={config.passport721Contract || undefined}
          airdropBatches={snapshot.batches}
          airdropComplete={config.legacyAirdropCompletedAt === "2026-11-20"}
        />
      </article>
      <SiteFooter />
    </main>
  );
}
