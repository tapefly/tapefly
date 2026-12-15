"use client";

/* Victory BEM reward popup.

   After the final boss falls the modal appears; the first tap asks the server
   for a signed voucher (the amount is chosen server-side), shows how much BEM
   the player won, and the second tap submits the on-chain claim from their own
   wallet. Anti-farm (dedup, per-wallet caps, rate limits) lives on the server;
   on-chain caps and balance bound the payout. */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPublicClient, createWalletClient, custom, formatUnits, http, isAddress } from "viem";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";

const BEM_CLAIM_ABI = [
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "c",
        type: "tuple",
        components: [
          { name: "recipient", type: "address" },
          { name: "amount", type: "uint256" },
          { name: "deadline", type: "uint64" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "usedNonce",
    stateMutability: "view",
    inputs: [{ name: "nonce", type: "bytes32" }],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

interface EthereumProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  isOkxWallet?: boolean;
  isMetaMask?: boolean;
  providers?: EthereumProvider[];
}

type Stage = "idle" | "verifying" | "fetching" | "ready" | "claiming" | "done" | "error";

interface Props {
  runId: string;
  /** Server ticket issued when the run began. Required: the minimum-duration
      check measures from run start, so the popup must not mint a fresh one. */
  runToken: string | null;
  /**
   * Proof the server re-ran this fight and saw it end in a victory. This — not
   * anything the page can compute — is what sets the payout tier, which is why
   * there is deliberately no `danger` prop here: that figure is the multiplier
   * `amountForRun` uses, and it must never be something the client can send.
   */
  replayToken: string | null;
  /** Why the server refused to verify the run, when it did. */
  verifyError?: string | null;
  /**
   * The wallet the run was registered with. The server binds the ticket to it,
   * so claiming from any other account fails — better to use this one directly
   * than to prompt and possibly come back with a different account selected.
   */
  address: string | null;
  open: boolean;
  lang: "zh" | "en";
  onClose: () => void;
}

function provider(): EthereumProvider | null {
  const injected = globalThis as typeof globalThis & {
    ethereum?: EthereumProvider;
    okxwallet?: EthereumProvider;
  };
  const legacy = injected.ethereum?.providers ?? [];
  const okx = legacy.find((c) => c.isOkxWallet);
  if (okx) return okx;
  if (injected.okxwallet?.request) return injected.okxwallet;
  if (injected.ethereum?.isOkxWallet) return injected.ethereum;
  if (injected.ethereum?.request) return injected.ethereum;
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "unknown error";
}

export default function BemRewardPopup({ runId, runToken, replayToken, verifyError, address, open, lang, onClose }: Props) {
  const zh = lang === "zh";
  const t = (z: string, e: string) => (zh ? z : e);

  const contract = (process.env.NEXT_PUBLIC_BEMCLAIM_CONTRACT ?? "").trim() as `0x${string}`;
  const configured = /^0x[0-9a-fA-F]{40}$/.test(contract);

  const [stage, setStage] = useState<Stage>("idle");
  const [amount, setAmount] = useState<bigint | null>(null);
  const [signature, setSignature] = useState<`0x${string}` | null>(null);
  const [claimBody, setClaimBody] = useState<{
    recipient: `0x${string}`;
    amount: string;
    deadline: number;
    nonce: `0x${string}`;
  } | null>(null);
  const [hash, setHash] = useState<`0x${string}` | null>(null);
  const [error, setError] = useState("");
  const accountRef = useRef<`0x${string}` | null>(null);

  // Reset each time the popup opens for a new run.
  useEffect(() => {
    if (!open) return;
    setStage("idle");
    setAmount(null);
    setSignature(null);
    setClaimBody(null);
    setHash(null);
    setError("");
  }, [open, runId]);

  /**
   * The popup opens as soon as the boss falls, while the server may still be
   * replaying the run. Sit in a "verifying" state instead of failing, and
   * fetch the voucher the moment the proof arrives (or right away if it is
   * already here).
   */
  useEffect(() => {
    if (!open) return;
    if (replayToken && (stage === "idle" || stage === "verifying")) void fetchReward();
    else if (!replayToken) setStage("verifying");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, replayToken]);

  const fetchReward = useCallback(async () => {
    if (!configured) {
      setError(t("奖励未配置", "Rewards are not configured"));
      setStage("error");
      return;
    }
    setStage("fetching");
    setError("");
    try {
      // The run is already bound to the wallet that started it, so use that one.
      // Prompting here would let a player who switched accounts after the run
      // come back with an address the server will refuse — and the refusal
      // ("belongs to a different wallet") would look like a bug rather than the
      // rule it is.
      if (!address) {
        throw new Error(t("这局没有绑定钱包", "This run is not bound to a wallet"));
      }
      if (!isAddress(address)) throw new Error(t("钱包地址无效", "Invalid wallet address"));
      const account = address as `0x${string}`;
      accountRef.current = account;

      if (!runToken) {
        throw new Error(
          zh
            ? "这局还没在服务器登记好，请稍后再试"
            : "This run is not registered with the server yet — try again in a moment",
        );
      }
      if (!replayToken) {
        setStage("verifying");
        return;
      }

      const voucher = await fetch("/api/v1/claims/bem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "voucher", address: account, runId, runToken, replayToken }),
      });
      const signed = (await voucher.json()) as {
        claim?: { recipient: `0x${string}`; amount: string; deadline: number; nonce: `0x${string}` };
        signature?: `0x${string}`;
        error?: string;
      };
      if (!voucher.ok || !signed.claim || !signed.signature) {
        throw new Error(signed.error || "could not prepare this reward");
      }

      setClaimBody(signed.claim);
      setSignature(signed.signature);
      setAmount(BigInt(signed.claim.amount));
      setStage("ready");
    } catch (err) {
      setError(errorMessage(err));
      setStage("error");
    }
  }, [address, configured, replayToken, runId, runToken, t, zh]);

  const submitClaim = useCallback(async () => {
    if (!claimBody || !signature) return;
    setStage("claiming");
    setError("");
    try {
      const ethereum = provider();
      if (!ethereum) throw new Error(t("没有找到浏览器钱包", "No browser wallet found"));
      const account = accountRef.current;
      if (!account) throw new Error(t("请先连接钱包", "Connect a wallet first"));

      // make sure we are on X Layer before sending
      try {
        await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xc4" }] });
      } catch (switchError) {
        const code = switchError && typeof switchError === "object" && "code" in switchError
          ? (switchError as { code?: number }).code
          : undefined;
        if (code !== 4902) throw new Error(errorMessage(switchError));
        await ethereum.request({
          method: "wallet_addEthereumChain",
          params: [{
            chainId: "0xc4",
            chainName: "X Layer Mainnet",
            nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
            rpcUrls: ["https://rpc.xlayer.tech"],
            blockExplorerUrls: ["https://www.okx.com/web3/explorer/xlayer"],
          }],
        });
      }

      const publicClient = createPublicClient({
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });
      const walletClient = createWalletClient({ transport: custom(ethereum), chain: XLAYER_CLAIM_CHAIN, account });

      const args = [
        {
          recipient: claimBody.recipient,
          amount: BigInt(claimBody.amount),
          deadline: BigInt(claimBody.deadline),
          nonce: claimBody.nonce,
        },
        signature,
      ] as const;

      // the voucher is single-use on chain; if it is already spent, stop here
      const spent = await publicClient.readContract({
        address: contract,
        abi: BEM_CLAIM_ABI,
        functionName: "usedNonce",
        args: [claimBody.nonce],
      });
      if (spent) throw new Error(t("这份奖励已经领取过了", "This reward was already claimed"));

      await publicClient.estimateContractGas({
        address: contract,
        abi: BEM_CLAIM_ABI,
        functionName: "claim",
        args,
        account,
      });

      const tx = await walletClient.writeContract({
        address: contract,
        abi: BEM_CLAIM_ABI,
        functionName: "claim",
        args,
        account,
      });
      setHash(tx);
      setStage("done");
    } catch (err) {
      setError(errorMessage(err));
      setStage("error");
    }
  }, [claimBody, contract, signature, t]);

  if (!open || !configured) return null;

  // BEM has 8 decimals and the reward is a small share of the pool (1% of a
  // 0.38 BEM pool is 0.0038): rounding to 2 decimals printed "+0 BEM" for a
  // claim that really paid. Show the exact amount, trailing zeros trimmed.
  const bem = amount !== null ? formatUnits(amount, 8).replace(/\.?0+$/, "").replace(/^$/, "0") : null;

  return (
    <div className="run-modal-backdrop bem-reward-backdrop" role="dialog" aria-modal="true" aria-label={t("通关奖励", "Clear reward")}>
      <div className="run-modal-card bem-reward-card">
        <span className="run-specimen-tag">{t("BOSS 已击破", "BOSS DOWN")}</span>
        <h1>{t("战利品已锁定", "Loot secured")}</h1>

        {stage === "idle" && (
          <>
            <p className="bem-reward-lead">
              {t("你打过了最终 Boss。点击领取你的 BEM 奖励。", "You beat the final boss. Tap to claim your BEM reward.")}
            </p>
            <div className="run-modal-actions bem-reward-actions">
              <button type="button" className="run-btn primary" onClick={() => void fetchReward()}>
                {t("领取战利品", "Claim loot")}
              </button>
              <Link className="run-btn" href="/rewards" onClick={onClose}>
                {t("稍后再说（去领奖页）", "Later — open rewards page")}
              </Link>
            </div>
          </>
        )}

        {stage === "verifying" && (
          <>
            <p className="bem-reward-lead" aria-live="polite">
              {t(
                "服务器正在复盘这局，确认你真的打赢了…通常几秒。不要关页面。",
                "The server is replaying this run to confirm the win — usually a few seconds. Keep this page open.",
              )}
            </p>
            {verifyError && <p className="bem-reward-error">{verifyError}</p>}
            <div className="run-modal-actions bem-reward-actions">
              <button type="button" className="run-btn primary" onClick={() => void fetchReward()}>
                {t("再试一次", "Check again")}
              </button>
              <button type="button" className="run-btn" onClick={onClose}>
                {t("稍后再说", "Later")}
              </button>
            </div>
          </>
        )}

        {(stage === "fetching" || stage === "claiming") && (
          <p className="bem-reward-lead" aria-live="polite">
            {stage === "fetching"
              ? t("正在向服务器确认奖励…", "Confirming your reward with the server…")
              : t("请在钱包中确认领取交易…", "Confirm the claim in your wallet…")}
          </p>
        )}

        {stage === "ready" && bem && (
          <>
            <p className="bem-reward-amount">
              <b>+ {bem}</b> <span>BEM</span>
            </p>
            <p className="bem-reward-lead">
              {t("点下方领取，需支付少量 X Layer 手续费。", "Tap below to claim; a small X Layer fee applies.")}
            </p>
            <div className="run-modal-actions bem-reward-actions">
              <button type="button" className="run-btn primary" onClick={() => void submitClaim()}>
                {t("确认领取", "Confirm claim")}
              </button>
            </div>
          </>
        )}

        {stage === "done" && bem && (
          <>
            <p className="bem-reward-amount">
              <b>+ {bem}</b> <span>BEM</span>
            </p>
            <p className="bem-reward-lead">{t("奖励已发出。", "Reward sent.")}</p>
            {hash && (
              <p className="bem-reward-hash">
                <a href={`https://www.okx.com/web3/explorer/xlayer/tx/${hash}`} target="_blank" rel="noreferrer">
                  {hash.slice(0, 10)}…{hash.slice(-8)}
                </a>
              </p>
            )}
            <div className="run-modal-actions bem-reward-actions">
              <button type="button" className="run-btn" onClick={onClose}>
                {t("继续", "Continue")}
              </button>
            </div>
          </>
        )}

        {stage === "error" && (
          <>
            <p className="bem-reward-error">{error}</p>
            <div className="run-modal-actions bem-reward-actions">
              <button type="button" className="run-btn primary" onClick={() => void fetchReward()}>
                {t("重试", "Retry")}
              </button>
              <button type="button" className="run-btn" onClick={onClose}>
                {t("关闭", "Close")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
