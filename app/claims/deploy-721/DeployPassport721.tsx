"use client";

import { useMemo, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  encodeDeployData,
  encodeFunctionData,
  formatEther,
  http,
  isAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import artifact from "@/contracts/out/TapeFlyPassport721.sol/TapeFlyPassport721.json";
import { XLAYER_CLAIM_CHAIN } from "@/sim/circuit-claims";

const EXPECTED_OWNER = "0x3f665386b41fa15c5cccee983050a236e6a10108";
const CLAIM_SIGNER = "0xb2A168fabf48D4363050b336efC781Bf98c4582a";
const ABI = artifact.abi as Abi;
const BYTECODE = artifact.bytecode.object as Hex;

type EthereumProvider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
};

function injectedProvider(): EthereumProvider | null {
  return (globalThis as typeof globalThis & { ethereum?: EthereumProvider }).ethereum ?? null;
}

function shortAddress(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const value = error as { message?: unknown; data?: { message?: unknown } };
    if (typeof value.message === "string") return value.message;
    if (typeof value.data?.message === "string") return value.data.message;
    try {
      return JSON.stringify(error);
    } catch {
      // Fall through to String below.
    }
  }
  return String(error);
}

export default function DeployPassport721({
  contract,
  airdropBatches,
  airdropComplete,
}: {
  contract?: string;
  airdropBatches: string[][];
  airdropComplete: boolean;
}) {
  const [account, setAccount] = useState<Address | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [gas, setGas] = useState<bigint | null>(null);
  const [cost, setCost] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [deployed, setDeployed] = useState<{
    address: Address;
    blockNumber: bigint;
    hash: Hex;
  } | null>(null);
  const [ownerTransferred, setOwnerTransferred] = useState(false);
  const [batchIndex, setBatchIndex] = useState(airdropComplete ? airdropBatches.length : 0);
  const [airdropHashes, setAirdropHashes] = useState<Array<{ hash: Hex; count: number }>>([]);

  const data = useMemo(() => encodeDeployData({
    abi: ABI,
    bytecode: BYTECODE,
    args: [CLAIM_SIGNER],
  }), []);

  const connect = async () => {
    setBusy(true);
    setError("");
    try {
      const ethereum = injectedProvider();
      if (!ethereum) throw new Error("No browser wallet found.");
      await ethereum.request({
        method: "wallet_requestPermissions",
        params: [{ eth_accounts: {} }],
      }).catch((permissionError: unknown) => {
        const message = errorMessage(permissionError);
        if (!/method not found|unsupported/i.test(message)) throw permissionError;
      });
      const accounts = await ethereum.request({ method: "eth_requestAccounts" });
      const selected = Array.isArray(accounts) && typeof accounts[0] === "string" && isAddress(accounts[0])
        ? accounts[0]
        : null;
      if (!selected) throw new Error("The wallet did not return an address.");
      await ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0xc4" }],
      }).catch(async (switchError: unknown) => {
        const code = switchError && typeof switchError === "object" && "code" in switchError
          ? (switchError as { code?: number }).code
          : undefined;
        if (code !== 4902) throw switchError;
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
      });

      const publicClient = createPublicClient({
        chain: XLAYER_CLAIM_CHAIN,
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });
      const [nextBalance, gasPrice, estimate] = await Promise.all([
        publicClient.getBalance({ address: selected }),
        publicClient.getGasPrice(),
        publicClient.estimateGas({ account: selected, data }),
      ]);
      setAccount(selected);
      setBalance(nextBalance);
      setGas(estimate);
      setCost(estimate * gasPrice);
      setStatus(selected.toLowerCase() === EXPECTED_OWNER.toLowerCase()
        ? "Owner 钱包已连接，X Layer 部署参数已计算。"
        : `钱包已连接；部署后需要把 owner 转给 ${EXPECTED_OWNER}。`);
    } catch (connectError) {
      setError(errorMessage(connectError));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      const ethereum = injectedProvider();
      if (!ethereum) throw new Error("No browser wallet found.");
      await ethereum.request({
        method: "wallet_revokePermissions",
        params: [{ eth_accounts: {} }],
      });
      setAccount(null);
      setBalance(null);
      setGas(null);
      setCost(null);
      setStatus("钱包连接已断开，可以重新选择 owner 账户。");
    } catch (disconnectError) {
      setError(errorMessage(disconnectError));
    } finally {
      setBusy(false);
    }
  };

  const deploy = async () => {
    setBusy(true);
    setError("");
    setStatus("请在 OKX Wallet 中确认部署交易…");
    try {
      if (!account) throw new Error("Connect the owner wallet first.");
      if (balance !== null && cost !== null && balance < cost) {
        throw new Error(`Owner needs at least ${formatEther(cost)} OKB for gas.`);
      }
      const ethereum = injectedProvider();
      if (!ethereum) throw new Error("No browser wallet found.");
      const walletClient = createWalletClient({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        transport: custom(ethereum),
      });
      const publicClient = createPublicClient({
        chain: XLAYER_CLAIM_CHAIN,
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });
      const [gasLimit, gasPrice] = await Promise.all([
        publicClient.estimateGas({ account, data }),
        publicClient.getGasPrice(),
      ]);
      const hash = await walletClient.sendTransaction({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        data,
        gas: gasLimit,
        gasPrice,
      });
      setStatus(`交易已提交：${hash}。等待 X Layer 确认…`);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success" || !receipt.contractAddress) {
        throw new Error("Deployment transaction did not create a contract.");
      }
      setDeployed({
        address: receipt.contractAddress,
        blockNumber: receipt.blockNumber,
        hash,
      });
      setStatus("部署成功。把地址和区块号写入 config/tapeout.json。");
    } catch (deployError) {
      setError(errorMessage(deployError));
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  const transferOwner = async () => {
    setBusy(true);
    setError("");
    setStatus("请在钱包中确认 owner 转移…");
    try {
      if (!account || !deployed) throw new Error("Deploy the contract first.");
      const ethereum = injectedProvider();
      if (!ethereum) throw new Error("No browser wallet found.");
      const walletClient = createWalletClient({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        transport: custom(ethereum),
      });
      const hash = await walletClient.writeContract({
        address: deployed.address,
        abi: ABI,
        functionName: "transferOwnership",
        args: [EXPECTED_OWNER],
        account,
      });
      const publicClient = createPublicClient({
        chain: XLAYER_CLAIM_CHAIN,
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Owner transfer reverted.");
      setOwnerTransferred(true);
      setStatus(`Owner 已转给 ${EXPECTED_OWNER}。`);
    } catch (transferError) {
      setError(errorMessage(transferError));
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  const airdropNext = async () => {
    setBusy(true);
    setError("");
    try {
      if (!account) throw new Error("Connect the owner wallet first.");
      const targetValue = deployed?.address ?? contract;
      if (!targetValue || !isAddress(targetValue)) throw new Error("The ERC-721 contract is not deployed yet.");
      const target = targetValue as Address;
      const batch = airdropBatches[batchIndex] as Address[] | undefined;
      if (!batch?.length) throw new Error("All legacy airdrop batches are complete.");

      const ethereum = injectedProvider();
      if (!ethereum) throw new Error("No browser wallet found.");
      const publicClient = createPublicClient({
        chain: XLAYER_CLAIM_CHAIN,
        transport: http(XLAYER_CLAIM_CHAIN.rpcUrls.default.http[0]),
      });
      const onchainOwner = await publicClient.readContract({
        address: target,
        abi: ABI,
        functionName: "owner",
      }) as Address;
      if (onchainOwner.toLowerCase() !== account.toLowerCase()) {
        throw new Error(`This wallet is not the contract owner (${onchainOwner}).`);
      }

      const data = encodeFunctionData({
        abi: ABI,
        functionName: "airdropBatch",
        args: [batch],
      });
      const [gasLimit, gasPrice] = await Promise.all([
        publicClient.estimateGas({ account, to: target, data }),
        publicClient.getGasPrice(),
      ]);
      const walletClient = createWalletClient({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        transport: custom(ethereum),
      });
      setStatus(`请在 OKX Wallet 确认第 ${batchIndex + 1}/${airdropBatches.length} 批空投，共 ${batch.length} 个地址…`);
      const hash = await walletClient.sendTransaction({
        account,
        chain: XLAYER_CLAIM_CHAIN,
        to: target,
        data,
        gas: gasLimit,
        gasPrice,
      });
      setStatus(`第 ${batchIndex + 1} 批已提交，等待 X Layer 确认…`);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Airdrop transaction reverted.");
      setAirdropHashes((items) => [...items, { hash, count: batch.length }]);
      setBatchIndex((index) => index + 1);
      setStatus(`第 ${batchIndex + 1}/${airdropBatches.length} 批空投完成。`);
    } catch (airdropError) {
      setError(errorMessage(airdropError));
      setStatus("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <div className="claim-page-stats">
        <div><small>Contract</small><b>TapeFlyPassport721</b></div>
        <div><small>Max supply</small><b>6,666</b></div>
        <div><small>Owner</small><b>{shortAddress(EXPECTED_OWNER)}</b></div>
        <div><small>Server signer</small><b>{shortAddress(CLAIM_SIGNER)}</b></div>
      </div>
      {account && (
        <div className="claim-page-stats">
          <div><small>Connected</small><b>{shortAddress(account)}</b></div>
          <div><small>Balance</small><b>{balance === null ? "—" : `${formatEther(balance)} OKB`}</b></div>
          <div><small>Estimated gas</small><b>{gas === null ? "—" : gas.toString()}</b></div>
          <div><small>Estimated cost</small><b>{cost === null ? "—" : `${formatEther(cost)} OKB`}</b></div>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn primary" onClick={account ? deploy : connect} disabled={busy || !!deployed}>
          {busy
            ? status || "处理中…"
            : deployed
              ? "已部署"
              : account
                ? "部署 ERC-721"
                : "连接 owner 钱包"}
        </button>
        {account && !deployed && (
          <>
            <button type="button" className="btn" onClick={connect} disabled={busy}>重新检查 gas</button>
            <button type="button" className="btn" onClick={disconnect} disabled={busy}>断开钱包连接</button>
          </>
        )}
      </div>
      {status && !error && <p className="fine">{status}</p>}
      {error && <p className="bad">{error}</p>}
      {deployed && (
        <div className="claim-page-hash">
          <small>Contract address</small>
          <code>{deployed.address}</code>
          <small>Deploy block</small>
          <code>{deployed.blockNumber.toString()}</code>
          <small>Transaction</small>
          <code>{deployed.hash}</code>
        </div>
      )}
      {deployed && account && account.toLowerCase() !== EXPECTED_OWNER.toLowerCase() && !ownerTransferred && (
        <div className="row">
          <button type="button" className="btn primary" onClick={transferOwner} disabled={busy}>
            {busy ? "处理中…" : "把 owner 转给 TapeFly 钱包"}
          </button>
        </div>
      )}
      {isAddress(contract ?? "") && airdropBatches.length > 0 && (
        <section className="claims-boundary">
          <b>旧 ERC-1155 持有人迁移</b>
          <p>
            最新快照共 {airdropBatches.flat().length} 个唯一地址，分 {airdropBatches.length} 批。
            已完成 {batchIndex} 批；合约会跳过重复地址和已经领取的钱包。
          </p>
          <div className="row">
            <button
              type="button"
              className="btn primary"
              onClick={airdropNext}
              disabled={busy || batchIndex >= airdropBatches.length || !account}
            >
              {batchIndex >= airdropBatches.length
                ? "旧地址空投已完成"
                : busy
                  ? "处理中…"
                  : `空投第 ${batchIndex + 1}/${airdropBatches.length} 批`}
            </button>
          </div>
          {airdropHashes.length > 0 && (
            <p className="fine">
              最近交易：{airdropHashes[airdropHashes.length - 1].hash}
            </p>
          )}
        </section>
      )}
    </section>
  );
}
