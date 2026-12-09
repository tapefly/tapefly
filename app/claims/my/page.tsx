import type { Metadata } from "next";
import { SiteFooter, SiteNav } from "@/app/components/ui/Shell";
import MyPassports from "./MyPassports";

export const metadata: Metadata = {
  title: "My Genesis Passports — TapeFly",
  description: "View the TapeFly Genesis ERC-721 Passports currently held by the connected wallet.",
};

export default function MyPassportsPage() {
  return (
    <main>
      <SiteNav here="/claims" />
      <article className="page claims-hub">
        <header className="claims-hub-head">
          <p className="kicker">MY COLLECTION</p>
          <h1>你的 Passport，不会因为换了设备就消失。</h1>
          <p className="lede">连接钱包，链上持有记录会重新找出当前地址实际拥有的每一枚 ERC-721 Passport。</p>
        </header>
        <MyPassports />
        <section className="claims-boundary">
          <b>读取边界</b>
          <p>本页不会查询其他钱包，也不会上传地址。浏览器只把当前连接的钱包地址发给 TapeFly API，用于读取该地址当前持有的公开 ERC-721 记录。</p>
        </section>
      </article>
      <SiteFooter />
    </main>
  );
}
