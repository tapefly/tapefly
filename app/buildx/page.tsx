import type { Metadata } from "next";
import { SiteFooter, SiteNav } from "../components/ui/Shell";
import { buildxContent } from "./content";

export const metadata: Metadata = {
  title: "活动期间新增 — TapeFly",
  description: "TapeFly 在 X Layer TapeOut 开发者加速计划期间完成的新增开发，附可核验的链上地址与交易。",
};

export default function BuildXPage() {
  return (
    <main>
      <SiteNav here="/buildx" />
      <div dangerouslySetInnerHTML={{ __html: buildxContent }} />
      <SiteFooter />
    </main>
  );
}
