import { SiteNav } from "../components/ui/Shell";
import { serverT } from "../i18n/server";
import ExpeditionClient from "./ExpeditionClient";
import "./run.css";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await serverT();
  return {
    title: t("培养皿远征 3D — TapeFly", "Petri Expedition 3D — TapeFly"),
    description: t(
      "3D 显微实验室动作肉鸽：改装机械果蝇与 NAND 触发大脑，击败机械蛛母后在 X Layer 流片成 Circuit NFT。",
      "3D microscope laboratory action roguelike: refit your mechanical fly and NAND trigger brain, defeat MATRIARCH-08, and tape out on X Layer."
    ),
  };
}

export default function RunPage() {
  return (
    <main>
      <SiteNav here="/run" />
      <ExpeditionClient />
    </main>
  );
}
