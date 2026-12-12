import { SiteNav, SiteFooter } from "@/app/components/ui/Shell";
import { hatchery, BRAIN_SHA256 } from "@/sim/hatch/registry";
import config from "@/config/tapeout.json";
import { serverT } from "../i18n/server";
import HatchClient from "./HatchClient";

/* The shared petri dish: every visitor's post-quantum fly, and a place to hatch your own. */

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await serverT();
  return {
    title: t("孵化你的抗量子果蝇 — TapeFly", "Hatch a quantum-safe fly — TapeFly"),
    description: t(
      "用 ML-DSA-65 抗量子签名孵一只独一无二的果蝇，和所有人的果蝇住进同一个培养皿。量子计算机也伪造不出第二只。",
      "Sign with ML-DSA-65, the post-quantum signature X Layer now verifies, and hatch a one-of-a-kind fly into everyone's petri dish."
    )
  };
}

export default async function HatchPage() {
  const h = hatchery();
  return (
    <main>
      <SiteNav here="/hatch" />
      <HatchClient brainSha={BRAIN_SHA256} chainSha={config.bytesSha256} initialCount={h.count()} initialFlies={h.list(80)} />
      <SiteFooter />
    </main>
  );
}
