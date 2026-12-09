"use client";

import { useMemo, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  isAddress,
} from "viem";
import {
  CIRCUIT_CLAIMS_ABI,
  PASSPORT721_ABI,
  XLAYER_CLAIM_CHAIN,
  configuredClaimStandard,
  configuredClaimContract,
  passport721SoldOut,
  type SerializableCircuitClaim,
} from "@/sim/circuit-claims";
import type { RunAction } from "@/sim/arena";
import { useLang } from "../i18n/client";

type ClaimPayload =
  | { mode: "workshop"; levels: { level: string; code: string; clearedAt: number }[] }
  | { mode: "brawl"; date: string; actions: RunAction[] };

type AttemptResponse = {
  attemptToken: string;
  expiresAt: number;
  mode: number;
  seasonId: number;
  payloadHash: string;
  summary: Record<string, unknown>;
  error?: string;
};

type VoucherResponse = {
  claim: SerializableCircuitClaim;
  signature: `0x${string}`;
  tokenId: string;
  contract: `0x${string}`;
  chainId: number;
  error?: string;
};

type PendingClaim = {
  account: `0x${string}`;
  contract: `0x${string}`;
  tokenId: string;
  hash: `0x${string}`;
  createdAt: number;
};

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  isOkxWallet?: boolean;
  isMetaMask?: boolean;
  providers?: EthereumProvider[];
};

type WalletSelection = { provider: EthereumProvider; name: string };

function provider(): WalletSelection | null {
  const injected = globalThis as typeof globalThis & {
    ethereum?: EthereumProvider;
    okxwallet?: EthereumProvider;
  };
  const legacy = injected.ethereum?.providers ?? [];
  const okx = legacy.find((candidate) => candidate.isOkxWallet);
  if (okx) return { provider: okx, name: "OKX Wallet" };
  if (injected.okxwallet?.request) return { provider: injected.okxwallet, name: "OKX Wallet" };
  if (injected.ethereum?.isOkxWallet) return { provider: injected.ethereum, name: "OKX Wallet" };
  if (injected.ethereum?.request) return { provider: injected.ethereum, name: "Browser wallet" };
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object") {
    const value = error as { message?: unknown; reason?: unknown; data?: unknown; cause?: unknown; code?: unknown };
    if (typeof value.message === "string" && value.message) return value.message;
    if (typeof value.reason === "string" && value.reason) return value.reason;
    if (value.data && typeof value.data === "object") {
      const data = value.data as { message?: unknown };
      if (typeof data.message === "string" && data.message) return data.message;
    }
    if (value.cause) {
      const cause = errorMessage(value.cause);
      if (cause !== "unknown wallet error") return cause;
    }
    if (typeof value.code === "number") return `wallet error ${value.code}`;
  }
  return "unknown wallet error";
}

function isRejected(error: unknown): boolean {
  if (!error || typeof error !== "object") return /user rejected|4001/i.test(String(error));
  const value = error as { code?: unknown; message?: unknown; cause?: unknown };
  return value.code === 4001 ||
    /user rejected|4001/i.test(typeof value.message === "string" ? value.message : "") ||
    (!!value.cause && isRejected(value.cause));
}

async function walletRequest(
  ethereum: EthereumProvider,
  method: string,
  params?: unknown[],
  timeoutMs = 45_000,
): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      ethereum.request({ method, params }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(
          "钱包没有响应。请打开 OKX Wallet，确认已登录并将网络切到 X Layer，然后关闭旧弹窗后重试。",
        )), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

const PENDING_KEY = "tapefly.claims.pending.v1";

function pendingStorageKey(contract: string, account: string) {
  return `${PENDING_KEY}:${contract.toLowerCase()}:${account.toLowerCase()}`;
}

function readPending(contract: string, account: string): PendingClaim | null {
  try {
    const raw = localStorage.getItem(pendingStorageKey(contract, account));
    if (!raw) return null;
    const value = JSON.parse(raw) as PendingClaim;
    return value.account.toLowerCase() === account.toLowerCase() && value.contract.toLowerCase() === contract.toLowerCase()
      ? value
      : null;
  } catch {
    return null;
  }
}

function savePending(value: PendingClaim) {
  try {
    localStorage.setItem(pendingStorageKey(value.contract, value.account), JSON.stringify(value));
  } catch {
    // The mint can still succeed when browser storage is unavailable.
  }
}

function clearPending(contract: string, account: string) {
  try {
    localStorage.removeItem(pendingStorageKey(contract, account));
  } catch {
    // Nothing else to do.
  }
}

export default function CircuitClaimButton({ payload }: { payload: ClaimPayload }) {
  const { t } = useLang();
  const contract = useMemo(() => configuredClaimContract(), []);
  const standard = useMemo(() => configuredClaimStandard(), []);
  const soldOut = useMemo(() => passport721SoldOut(), []);
  const claimAbi = standard === "erc721" ? PASSPORT721_ABI : CIRCUIT_CLAIMS_ABI;
  const is721 = standard === "erc721";
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ hash: `0x${string}`; tokenId: string } | null>(null);
  const [pending, setPending] = useState<PendingClaim | null>(null);

  if (!contract || soldOut) {
    return (
      <section className="claim-card claim-pending" aria-live="polite">
        <div>
          <p className="kicker">{t("Genesis Passport · X Layer", "Genesis Passport · X Layer")}</p>
          <h3>
            {soldOut
              ? t("首轮 6,666 枚 Genesis Passport 已全部领取", "The first 6,666 Genesis Passports have all been claimed")
              : t("这次结果已记录，Genesis Passport 即将开放", "Result recorded. The Genesis Passport is coming.")}
          </h3>
          <p className="fine">
            {t(
              soldOut
                ? "链上合约已经达到 6,666 枚上限，新的领取签名与 mint 已关闭。之后的 Passport 方案会另行公布。"
                : "工坊在当前赛季通关 3 个不同关卡，或在当前 Brawl 赛季的单局赢下 3 场后，服务器会重算结果。合约接入后，这里会变成正式领取按钮。",
              soldOut
                ? "The on-chain collection has reached its 6,666-token cap. New claim signatures and mints are closed; any future Passport plan will be announced separately."
                : "Clear three different Workshop levels in the current season, or win three fights in one current-season Brawl run. The server recomputes the result before issuing a claim.",
            )}
          </p>
          <p className="fine">
            {t(
              "未来 TapeFly 官方 token 发行时，将向 Genesis Passport 持有人空投；快照与分配规则以正式公告为准。",
              "Future official TapeFly token airdrops will include Genesis Passport holders. Snapshot and allocation rules will be announced separately.",
            )}
          </p>
        </div>
        <div className="claim-actions">
          <button type="button" className="btn primary" disabled>
            {soldOut ? t("首轮已全部领取", "First collection minted out") : t("Genesis Passport 即将开放", "Genesis Passport coming soon")}
          </button>
          <a className="btn small" href="/claims">{t("查看纪念凭证说明", "See how Genesis Passports work")}</a>
          <a className="btn small" href="/tapeout">{t("去流片一张真正的 Circuit NFT", "Tape out a real Circuit NFT")}</a>
        </div>
      </section>
    );
  }

  const claim = async () => {
    setBusy(true);
    setStatus(t("正在查找钱包…", "Looking for a wallet…"));
    setError("");
    const selected = provider();
    if (!selected) {
      setError(t(
        "没有找到浏览器钱包。请打开 OKX Wallet 等支持 X Layer 的钱包后重试。",
        "No browser wallet found. Open a wallet that supports X Layer, such as OKX Wallet, and try again.",
      ));
      setBusy(false);
      setStatus("");
      return;
    }

    const ethereum = selected.provider;
    setStatus(t(`正在连接 ${selected.name}…`, `Connecting to ${selected.name}…`));
    let account: `0x${string}` | null = null;
    try {
      const accounts = await walletRequest(ethereum, "eth_requestAccounts");
      account = Array.isArray(accounts) && typeof accounts[0] === "string" && isAddress(accounts[0])
        ? accounts[0]
        : null;
      if (!account) throw new Error("wallet did not return an address");
      const recovered = readPending(contract, account);
      setPending(recovered);

      setStatus(t("请在钱包中确认切换到 X Layer…", "Confirm the switch to X Layer in your wallet…"));
      try {
        await walletRequest(ethereum, "wallet_switchEthereumChain", [{ chainId: "0xc4" }]);
      } catch (switchError) {
        const code = switchError && typeof switchError === "object" && "code" in switchError
          ? (switchError as { code?: number }).code
          : undefined;
        if (code !== 4902) throw new Error(errorMessage(switchError));
        await walletRequest(ethereum, "wallet_addEthereumChain", [{
            chainId: "0xc4",
            chainName: "X Layer Mainnet",
            nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
            rpcUrls: ["https://rpc.xlayer.tech"],
            blockExplorerUrls: ["https://www.okx.com/web3/explorer/xlayer"],
        }]);
      }

      const client = createPublicClient({
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });

      if (recovered) {
        const receipt = await client.getTransactionReceipt({ hash: recovered.hash }).catch(() => null);
        if (receipt?.status === "success") {
          setResult({ hash: recovered.hash, tokenId: recovered.tokenId });
          clearPending(contract, account);
          setPending(null);
          return;
        }
        if (!receipt) {
          setPending(recovered);
          throw new Error(t(
            "上一笔领取仍可能处于待确认状态。请查看交易，不要重复提交。",
            "The previous claim may still be pending. Inspect that transaction instead of submitting another one.",
          ));
        }
        clearPending(contract, account);
        setPending(null);
      }

      setStatus(t("正在向服务器验证关卡…", "Verifying your levels with the server…"));
      const attemptResponse = await fetch("/api/v1/claims/attempt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: account, mode: payload.mode, payload }),
      });
      const attempt = await attemptResponse.json() as AttemptResponse;
      if (!attemptResponse.ok) throw new Error(attempt.error || "could not verify the claim attempt");

      setStatus(t("正在生成领取签名…", "Preparing the claim signature…"));
      const response = await fetch("/api/v1/claims/voucher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: account, attemptToken: attempt.attemptToken }),
      });
      const voucher = await response.json() as VoucherResponse;
      if (!response.ok) throw new Error(voucher.error || "could not prepare the claim");
      if (voucher.chainId !== XLAYER_CLAIM_CHAIN.id) throw new Error("claim was signed for the wrong chain");

      const alreadyClaimed = is721
        ? await client.readContract({
            address: contract,
            abi: PASSPORT721_ABI,
            functionName: "claimed",
            args: [account],
          })
        : await client.readContract({
            address: contract,
            abi: CIRCUIT_CLAIMS_ABI,
            functionName: "totalSupply",
            args: [BigInt(voucher.tokenId)],
          }) > 0n;
      if (alreadyClaimed) {
        setResult({ hash: "0x", tokenId: voucher.tokenId });
        clearPending(contract, account);
        setPending(null);
        return;
      }

      const args = [{ ...voucher.claim, deadline: BigInt(voucher.claim.deadline) }, voucher.signature] as const;
      await client.estimateContractGas({
        address: contract,
        abi: claimAbi,
        functionName: "claim",
        args,
        account,
      });

      setStatus(t("请在 OKX Wallet 中确认领取交易…", "Confirm the claim transaction in OKX Wallet…"));
      const wallet = createWalletClient({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        transport: custom(ethereum),
      });
      const hash = await wallet.writeContract({
        address: contract,
        abi: claimAbi,
        functionName: "claim",
        args,
        account,
      });

      const marker: PendingClaim = {
        account,
        contract,
        tokenId: voucher.tokenId,
        hash,
        createdAt: Date.now(),
      };
      savePending(marker);
      setPending(marker);

      setStatus(t("交易已提交，正在等待 X Layer 确认…", "Transaction sent. Waiting for X Layer confirmation…"));
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") {
        clearPending(contract, account);
        setPending(null);
        throw new Error("the claim transaction reverted");
      }
      clearPending(contract, account);
      setPending(null);
      setResult({ hash, tokenId: voucher.tokenId });
    } catch (claimError) {
      const message = errorMessage(claimError);
      const rejected = isRejected(claimError);
      if (!pending && account) {
        const stored = readPending(contract, account);
        if (stored) setPending(stored);
      }
      setError(rejected
        ? t("你取消了钱包确认。", "You cancelled the wallet confirmation.")
        : t(`领取失败：${message}`, `Claim failed: ${message}`));
    } finally {
      setBusy(false);
      setStatus("");
    }
  };

  const pendingReceipt = pending
    ? `https://www.okx.com/web3/explorer/xlayer/tx/${pending.hash}`
    : "";

  return (
    <section className={`claim-card ${result ? "claimed" : ""}`} aria-live="polite">
      <div>
        <p className="kicker">{t("Genesis Passport · X Layer", "Genesis Passport · X Layer")}</p>
        <h3>{result ? t("Genesis Passport 已领取", "Genesis Passport minted") : t("把这颗大脑留作纪念", "Keep this brain as a Genesis Passport")}</h3>
        <p className="fine">
          {t(
            is721
              ? "记录本次服务器验证过的 NAND 门数、深度和电路哈希。它是可转让的统一 ERC-721 Genesis Passport，限量 6666 张；不是可在 TapeOut 上直接调用 eval 的 Circuit NFT。"
              : "记录本次服务器验证过的 NAND 门数、深度和电路哈希。它是纪念型 Genesis Passport，不是可在 TapeOut 上直接调用 eval 的 Circuit NFT。",
            is721
              ? "It records the NAND gate count, depth and circuit hash verified by the server. It is a transferable unified ERC-721 Genesis Passport capped at 6,666 tokens, not a TapeOut Circuit NFT with on-chain eval."
              : "It records the NAND gate count, depth and circuit hash verified by the server. This is a commemorative Genesis Passport, not a TapeOut Circuit NFT with on-chain eval.",
          )}
        </p>
      </div>
      {result ? (
        <div className="claim-actions">
          {result.hash !== "0x" && (
            <a className="btn small" href={`https://www.okx.com/web3/explorer/xlayer/tx/${result.hash}`} target="_blank" rel="noreferrer">
              {t("查看交易", "View transaction")}
            </a>
          )}
          <a className="btn small" href={`/claims/${result.tokenId}`}>
            {t("打开 Genesis Passport", "Open Genesis Passport")}
          </a>
          <a className="btn small" href="/claims/my">{t("我的 Passport", "My Passports")}</a>
          <a className="btn small" href="/tapeout">{t("流片成真电路", "Tape out a real circuit")}</a>
        </div>
      ) : (
        <div className="claim-actions">
          <button type="button" className="btn primary" onClick={claim} disabled={busy}>
            {busy ? status || t("处理中…", "Working…") : t("领取 Genesis Passport", "Claim Genesis Passport")}
          </button>
          {busy && <span className="fine">{t("如果钱包没有自动弹出，请打开 OKX Wallet 扩展查看待确认请求。", "If your wallet does not open automatically, open the OKX Wallet extension and check for a pending request.")}</span>}
          <span className="fine">{is721
            ? t("用户支付 X Layer gas；全站每个钱包统一限领一张，可自由转让。", "You pay X Layer gas. Each wallet can claim one unified Passport, and it is freely transferable.")
            : t("用户支付 X Layer gas；每个钱包每个工坊赛季或 Brawl 赛季限领一次。", "You pay X Layer gas; one claim per wallet per Workshop season or Brawl season.")}</span>
          <span className="fine">{t("未来 TapeFly 官方 token 发行时会向 Passport 持有人空投；快照和分配规则以后公布。", "Future official TapeFly token airdrops will include Passport holders. Snapshot and allocation rules will be announced separately.")}</span>
          <a className="btn small" href="/tapeout">{t("需要可执行电路？去 TapeOut 流片", "Need an executable circuit? Tape out on TapeOut")}</a>
        </div>
      )}
      {pending && !result && (
        <div className="claim-pending-note">
          <b>{t("上一笔领取还在确认", "A previous claim is still confirming")}</b>
          <span>{t("再次点击领取会先查询这笔交易，不需要重复 mint。", "Clicking claim again checks the transaction first; it will not mint twice.")}</span>
          <a href={pendingReceipt} target="_blank" rel="noreferrer">{shortAddress(pending.hash)} ↗</a>
        </div>
      )}
      {error && <p className="bad">{error}</p>}
      {!result && !error && <span className="claim-contract" title={contract}>{shortAddress(contract)}</span>}
    </section>
  );
}
