import type { Metadata } from "next";
import { SiteNav, SiteFooter } from "../components/ui/Shell";
import { ledgerSummary } from "@/sim/bem-rewards";
import "./records.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "玩家战绩 — TapeFly",
  description: "TapeFly 的公开战绩：谁开过局、谁通关、谁领到了 BEM。通关由服务端重放确认。",
};

const short = (a: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
const utc = (ms: number) => `${new Date(ms).toISOString().replace("T", " ").slice(0, 16)} UTC`;
const bem = (units: string) => {
  const n = Number(units) / 1e8;
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString(undefined, { maximumFractionDigits: 8 });
};
const outcome = (r?: { outcome: "victory" | "defeat"; verified: boolean }, claimed = false) => {
  if (!r) return claimed
    ? { label: "通关（已领奖）", cls: "win" }
    : { label: "进行中 / 未上报", cls: "muted" };
  if (r.outcome === "victory") return { label: r.verified ? "通关（已重放确认）" : "胜利（未验证）", cls: "win" };
  return { label: "失败（自报）", cls: "loss" };
};

export default async function RecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ address?: string }>;
}) {
  const { address } = await searchParams;
  const data = await ledgerSummary(300);
  const filter = (address ?? "").trim();
  const valid = /^0x[0-9a-fA-F]{40}$/.test(filter);
  const wallet = filter.toLowerCase();
  const runs = valid ? data.runs.filter((r) => r.wallet === wallet) : data.runs;
  const players = valid ? data.players.filter((p) => p.wallet === wallet) : data.players;

  return (
    <main>
      <SiteNav here="/records" />
      <article className="page records">
        <p className="kicker">Records</p>
        <h1>玩家战绩</h1>
        <p className="lede">
          公开的开局、通关与奖励记录。通关一栏只认服务端重放确认的结果；
          失败是对局结束后客户端自报的，标注为「自报」。
        </p>

        <div className="rec-totals">
          <div><small>玩家钱包</small><b>{data.totals.wallets}</b></div>
          <div><small>开局数</small><b>{data.totals.runs}</b></div>
          <div><small>通关（重放确认）</small><b className="c-yeast">{data.totals.victories}</b></div>
          <div><small>已领取</small><b>{data.totals.claimed}</b></div>
          <div><small>已发 BEM</small><b className="c-agar">{bem(data.totals.bemPaid)}</b></div>
        </div>

        <form className="rec-lookup" method="get" action="/records">
          <input
            name="address"
            defaultValue={valid ? filter : ""}
            placeholder="输入钱包地址查看个人战绩（0x…）"
            spellCheck={false}
            autoComplete="off"
          />
          <button type="submit" className="run-btn primary">查询</button>
          {valid && <a className="run-btn" href="/records">看全部</a>}
        </form>
        {filter && !valid && <p className="rec-hint">地址格式不对：需要 0x 开头的 40 位十六进制。</p>}

        <h2 className="rec-h2">{valid ? `钱包 ${short(wallet)}` : "玩家排行（按通关、开局）"}</h2>
        <div className="rec-table-wrap">
          <table className="rec-table">
            <thead>
              <tr>
                <th>钱包</th>
                <th>开局</th>
                <th>通关</th>
                <th>累计击杀</th>
                <th>已领 BEM</th>
                <th>最近一局</th>
              </tr>
            </thead>
            <tbody>
              {players.slice(0, valid ? 1 : 25).map((p) => (
                <tr key={p.wallet}>
                  <td><a href={`/records?address=${p.wallet}`}>{short(p.wallet)}</a></td>
                  <td>{p.runs}</td>
                  <td className={p.victories > 0 ? "win" : ""}>{p.victories}</td>
                  <td>{p.kills.toLocaleString()}</td>
                  <td>{bem(p.bem)}</td>
                  <td>{utc(p.lastAt)}</td>
                </tr>
              ))}
              {players.length === 0 && (
                <tr><td colSpan={6} className="muted">还没有记录。</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <h2 className="rec-h2">最近的局</h2>
        <div className="rec-table-wrap">
          <table className="rec-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>钱包</th>
                <th>角色 / 危险</th>
                <th>结果</th>
                <th>波次</th>
                <th>击杀</th>
                <th>用时</th>
                <th>奖励 BEM</th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, valid ? 120 : 60).map((r) => {
                const o = outcome(r.result, r.amount !== "0");
                return (
                  <tr key={r.runId}>
                    <td>{utc(r.issuedAt)}</td>
                    <td><a href={`/records?address=${r.wallet}`}>{short(r.wallet)}</a></td>
                    <td>{r.character ?? "—"}{r.danger ? ` · D${r.danger}` : ""}</td>
                    <td className={o.cls}>{o.label}</td>
                    <td>{r.result ? `第 ${r.result.wave} 波` : "—"}</td>
                    <td>{r.result ? r.result.kills.toLocaleString() : "—"}</td>
                    <td>{r.result ? `${r.result.timeSec}s` : "—"}</td>
                    <td>{r.amount !== "0" ? bem(r.amount) : "—"}</td>
                  </tr>
                );
              })}
              {runs.length === 0 && (
                <tr><td colSpan={8} className="muted">还没有记录。</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="rec-hint">
          说明：失败记录来自玩家客户端上报，服务端无法证明「真的输了」；通关记录来自服务端重放，
          不可伪造。奖励金额以链上 claim 为准。
        </p>
      </article>
      <SiteFooter />
    </main>
  );
}
