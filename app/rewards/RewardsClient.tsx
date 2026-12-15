"use client";

/* Claim a verified clear reward after a refresh or on another device.
   The server keeps the replay proof; this page only authenticates the wallet
   and submits the on-chain claim. */

import { useCallback, useEffect, useState } from "react";
import { createPublicClient, createWalletClient, custom, formatUnits, http } from "viem";
import { injectedProvider, onAccountsChanged, requestAccount, silentAccount } from "@/app/run/wallet";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";

const ABI = [
  { type: "function", name: "claim", stateMutability: "nonpayable",
    inputs: [
      { name: "c", type: "tuple", components: [
        { name: "recipient", type: "address" }, { name: "amount", type: "uint256" },
        { name: "deadline", type: "uint64" }, { name: "nonce", type: "bytes32" },
      ] },
      { name: "signature", type: "bytes" },
    ], outputs: [] },
  { type: "function", name: "usedNonce", stateMutability: "view",
    inputs: [{ name: "nonce", type: "bytes32" }], outputs: [{ name: "", type: "bool" }] },
] as const;

interface Pending {
  runId: string; issuedAt: number; wave: number; kills: number; timeSec: number;
  danger: number; verifiedAt: number;
}
interface Signed {
  claim: { recipient: `0x${string}`; amount: string; deadline: number; nonce: `0x${string}` };
  signature: `0x${string}`;
}

export default function RewardsClient() {
  const [wallet, setWallet] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [tx, setTx] = useState<`0x${string}` | null>(null);
  const contract = (process.env.NEXT_PUBLIC_BEMCLAIM_CONTRACT ?? "").trim() as `0x${string}`;

  const load = useCallback(async (address: string) => {
    const r = await fetch("/api/v1/claims/bem", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pending", address }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error ?? "could not read rewards");
    setPending(data.rewards ?? []);
  }, []);

  useEffect(() => {
    let live = true;
    void silentAccount().then((a) => {
      if (!live || !a) return;
      setWallet(a);
      void load(a).catch((e) => setError(String(e.message ?? e)));
    });
    const off = onAccountsChanged((a) => {
      setWallet(a);
      setPending([]);
      setTx(null);
      if (a) void load(a).catch((e) => setError(String(e.message ?? e)));
    });
    return () => { live = false; off(); };
  }, [load]);

  const connect = async () => {
    setError("");
    try {
      const a = await requestAccount();
      setWallet(a);
      await load(a);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not connect a wallet");
    }
  };

  const claim = async (p: Pending) => {
    if (!wallet || !contract) return;
    setBusy(p.runId); setError(""); setTx(null);
    try {
      const r = await fetch("/api/v1/claims/bem", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim-later", address: wallet, runId: p.runId }),
      });
      const signed = await r.json() as Signed & { error?: string };
      if (!r.ok || !signed.claim || !signed.signature) throw new Error(signed.error ?? "could not prepare this reward");

      const provider = injectedProvider();
      if (!provider) throw new Error("no browser wallet found");
      try {
        await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xc4" }] });
      } catch (e) {
        const code = e && typeof e === "object" && "code" in e ? (e as { code?: number }).code : undefined;
        if (code !== 4902) throw e;
        await provider.request({ method: "wallet_addEthereumChain", params: [{
          chainId: "0xc4", chainName: "X Layer Mainnet",
          nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
          rpcUrls: ["https://rpc.xlayer.tech"],
          blockExplorerUrls: ["https://www.okx.com/web3/explorer/xlayer"],
        }] });
      }

      const publicClient = createPublicClient({ transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]) });
      const walletClient = createWalletClient({ transport: custom(provider), chain: XLAYER_CLAIM_CHAIN, account: wallet as `0x${string}` });
      const args = [
        { recipient: signed.claim.recipient, amount: BigInt(signed.claim.amount),
          deadline: BigInt(signed.claim.deadline), nonce: signed.claim.nonce },
        signed.signature,
      ] as const;
      if (await publicClient.readContract({ address: contract, abi: ABI, functionName: "usedNonce", args: [signed.claim.nonce] })) {
        throw new Error("this reward was already claimed");
      }
      await publicClient.estimateContractGas({ address: contract, abi: ABI, functionName: "claim", args, account: wallet as `0x${string}` });
      const hash = await walletClient.writeContract({ address: contract, abi: ABI, functionName: "claim", args });
      setTx(hash);
      await load(wallet);
    } catch (e) {
      setError(e instanceof Error ? e.message : "claim failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rewards-card">
      {!wallet ? (
        <div className="rewards-empty">
          <p>连接持有 1 BEM 的钱包，查看你还没领的通关奖励。</p>
          <button type="button" className="btn primary" onClick={() => void connect()}>连接钱包</button>
        </div>
      ) : (
        <>
          <p className="rewards-wallet">钱包 {wallet.slice(0, 6)}…{wallet.slice(-4)} · {pending.length} 个待领取</p>
          {pending.length === 0 && <p className="rewards-empty">没有待领取奖励。通关后这里会出现。</p>}
          {pending.map((p) => (
            <div className="rewards-row" key={p.runId}>
              <div><b>第 {p.wave} 波通关</b><span>{p.kills} 击杀 · {p.timeSec}s · 危险 {p.danger}</span></div>
              <button type="button" className="btn" disabled={!!busy} onClick={() => void claim(p)}>
                {busy === p.runId ? "领取中…" : "领取 BEM"}
              </button>
            </div>
          ))}
        </>
      )}
      {error && <p className="rewards-error" role="alert">{error}</p>}
      {tx && <p className="rewards-tx">已上链：<a href={`https://www.okx.com/web3/explorer/xlayer/tx/${tx}`} target="_blank" rel="noreferrer">{tx.slice(0, 12)}…{tx.slice(-6)}</a></p>}
    </section>
  );
}
