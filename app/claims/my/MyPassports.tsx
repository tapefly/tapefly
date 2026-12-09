"use client";

import { useState } from "react";
import { isAddress } from "viem";
import { useLang } from "@/app/i18n/client";

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
};

type OwnedPassport = {
  tokenId: string;
  txHash: `0x${string}`;
  blockNumber: string;
  mode: number;
  seasonId: number;
  activityCode: number;
  circuitHash: `0x${string}`;
  gateCount: number;
  depth: number;
  stateBits: number;
  score: number;
};

function provider(): EthereumProvider | null {
  const ethereum = (globalThis as typeof globalThis & { ethereum?: EthereumProvider }).ethereum;
  return ethereum ?? null;
}

export default function MyPassports() {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [items, setItems] = useState<OwnedPassport[] | null>(null);

  const load = async () => {
    const ethereum = provider();
    if (!ethereum) {
      setError(t("没有找到浏览器钱包。", "No browser wallet found."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const accounts = await ethereum.request({ method: "eth_requestAccounts" });
      const address = Array.isArray(accounts) && typeof accounts[0] === "string" && isAddress(accounts[0])
        ? accounts[0]
        : null;
      if (!address) throw new Error(t("钱包没有返回地址。", "The wallet did not return an address."));
      const response = await fetch(`/api/v1/claims/owned?address=${encodeURIComponent(address)}`);
      const body = await response.json() as { items?: OwnedPassport[]; error?: string };
      if (!response.ok) throw new Error(body.error || "could not load Passports");
      setAccount(address);
      setItems(body.items ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="my-passports">
      <div className="claims-how-head">
        <div>
          <p className="kicker">ONCHAIN COLLECTION</p>
          <h2>{t("我的 Genesis Passports", "My Genesis Passports")}</h2>
          <p>{t("读取当前钱包实际持有的 ERC-721 Passport；转入或转出后，这里会显示最新持有状态。", "Reads the ERC-721 Passports currently held by the connected wallet, including received transfers.")}</p>
        </div>
        <button type="button" className="btn primary" onClick={load} disabled={busy}>
          {busy ? t("读取中…", "Loading…") : account ? t("刷新", "Refresh") : t("连接钱包", "Connect wallet")}
        </button>
      </div>
      {account && <p className="fine claim-owner">{account}</p>}
      {error && <p className="bad">{error}</p>}
      {items && items.length === 0 && (
        <div className="claims-empty">
          <b>{t("这个钱包还没有 Passport", "No Passports in this wallet yet")}</b>
          <p>{t("完成工坊三关，或单局 Brawl 赢下三场后再回来；已经持有的 Passport 也可以从其他钱包转入。", "Clear three Workshop levels, win three fights in one Brawl run, or receive a Passport from another wallet.")}</p>
          <a className="btn" href="/workshop">{t("去工坊", "Open Workshop")}</a>
        </div>
      )}
      {items && items.length > 0 && (
        <div className="passport-grid">
          {items.map((item) => {
            const workshop = item.mode === 1;
            const brawl = item.mode === 2;
            const legacy = item.mode === 3;
            return (
              <a className="passport-card" key={item.tokenId} href={`/claims/${item.tokenId}`}>
                <span className="passport-mode">
                  {workshop ? "WORKSHOP / 3 LEVELS" : brawl ? "BRAWL / 3+ WINS" : "LEGACY / ERC-721 MIGRATION"}
                </span>
                <h3>
                  {workshop
                    ? t("工坊 Genesis Passport", "Workshop Genesis Passport")
                    : brawl
                      ? t("Brawl Genesis Passport", "Brawl Genesis Passport")
                      : t("Legacy Genesis Passport", "Legacy Genesis Passport")}
                </h3>
                {legacy ? (
                  <p>{t("旧版 ERC-1155 纪念凭证已统一迁移为可转让 ERC-721。", "The legacy ERC-1155 credential was migrated to the transferable ERC-721 collection.")}</p>
                ) : (
                  <>
                    <p>{t(`赛季 ${item.seasonId} · ${item.gateCount} 个 NAND 门`, `Season ${item.seasonId} · ${item.gateCount} NAND gates`)}</p>
                    <dl>
                      <div><dt>{t("深度", "Depth")}</dt><dd>{item.depth}</dd></div>
                      <div><dt>{t("状态位", "State")}</dt><dd>{item.stateBits}</dd></div>
                      <div><dt>{workshop ? t("用时", "Time") : t("胜场", "Wins")}</dt><dd>{workshop ? `${(item.score / 10).toFixed(1)}s` : item.score}</dd></div>
                    </dl>
                    <span className="passport-hash">{item.circuitHash.slice(0, 18)}…</span>
                  </>
                )}
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}
