import type { Metadata } from "next";
import { SiteFooter, SiteNav } from "../components/ui/Shell";
import RewardsClient from "./RewardsClient";
import "./rewards.css";

export const metadata: Metadata = {
  title: "待领奖励 — TapeFly",
  description: "通关奖励存在服务器，刷新页面也不会丢。",
};

export default function RewardsPage() {
  return (
    <main>
      <SiteNav here="/rewards" />
      <article className="page rewards-page">
        <p className="kicker">Rewards</p>
        <h1>通关奖励，不会丢。</h1>
        <p className="lede">
          打赢第 12 波后，服务端会重放整局并记住这次胜利。就算刷新页面、换设备或关掉弹窗，
          只要钱包持有 1 BEM，就能在这里领回奖励。金额以链上领取为准。
        </p>
        <RewardsClient />
      </article>
      <SiteFooter />
    </main>
  );
}
