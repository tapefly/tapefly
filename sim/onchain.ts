/* ── sim/onchain.ts ──────────────────────────────────────────────────────────
   Talking to TapeOut on X Layer, shared by the browser (the tape-out panel)
   and the scripts. Everything here is a public, read-only call except the
   three a wallet signs: buying NAND transistors, taping out, and creating a
   processor.

   The function names and argument order come from public notes on TapeOut's
   contracts (github.com/xm1319/tapemkt) and the public data mirror
   (github.com/ddgsdde/tap). They were exercised there on mainnet; this file
   reads every value it can before asking a wallet to sign anything.
   --------------------------------------------------------------------------- */
import type { PublicClient } from "viem";
import { xLayer } from "viem/chains";
import type { Netlist } from "./netlist";
import { netlistBytes, evalInputBytes } from "./tapeout";

/** The one chain TapeFly uses. Everything on chain (tape-outs, lineage anchors,
    workshop records) goes through these three constants. */
export const CHAIN = xLayer;
export const CHAIN_RPC = "https://rpc.xlayer.tech";
export const EXPLORER = "https://www.oklink.com/xlayer";
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;
/** TapeOut's CPU factory on X Layer (createCPU), as published by projects already using it. */
export const FACTORY = "0x1f09daefa827f02cbb40967cc91b259763760761" as const;
/** X Layer factory fee token. createCPU charges deployFee in BEM, not OKB. */
export const BEM = "0x60e62efa9405d6873c5deabd4e6cc91c25363952" as const;
export const NAND_ID = 0n;
/** Processors offered as presets in the tape-out panel. */
export const OFFICIAL_PROCESSORS: readonly { name: string; address: string }[] = [
  { name: "TapeFly · public", address: "0x484f232CdDF96E57F40527D947cbB67eb99F5AB8" }
];
/** Optional external processors for testing. TapeFly's public processor is the default. */
export const TEST_PROCESSORS: readonly { name: string; address: string }[] = [];

export const PROCESSOR_ABI = [
  { type: "function", name: "tapeout", stateMutability: "payable", inputs: [{ name: "nl", type: "bytes" }, { name: "nIn", type: "uint32" }, { name: "nOut", type: "uint32" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "TAPEOUT_FEE", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "eval", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }, { name: "inputs", type: "bytes" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "netlist", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "transistors", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "ownerOf", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "address" }] }
] as const;

export const TRANSISTORS_ABI = [
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "amount", type: "uint256" }], outputs: [] },
  { type: "function", name: "mintPrice", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "minted", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "supplyCap", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "protocolFee", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }, { name: "id", type: "uint256" }], outputs: [{ type: "uint256" }] }
] as const;

export const FACTORY_ABI = [
  { type: "function", name: "createCPU", stateMutability: "payable", inputs: [{ name: "name", type: "string" }, { name: "symbol", type: "string" }, { name: "story", type: "string" }, { name: "transistorSupply", type: "uint256" }, { name: "mintPrice", type: "uint256" }], outputs: [{ name: "transistors", type: "address" }, { name: "circuits", type: "address" }] },
  { type: "function", name: "deployFee", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "bem", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "cpuCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] }
] as const;

export const BEM_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] }
] as const;

/** tapeout burns the caller's top-level NAND and LATCH count (TAP-02 §6): one NAND token per gate.
    (TAP-02's contract source burns exactly the records: a 1-gate tape-out burns 1 NAND.) */
export const nandNeeded = (n: Netlist) => n.gates.length;

/** Evaluate a circuit whose input width exceeds JavaScript's 32-bit words. */
export function evalBits(n: Netlist, bits: readonly number[]): number {
  const sig = new Uint8Array(2 + n.nIn + n.gates.length);
  sig[1] = 1;
  for (let i = 0; i < n.nIn; i++) sig[2 + i] = bits[i] ? 1 : 0;
  const base = 2 + n.nIn;
  for (let i = 0; i < n.gates.length; i++) {
    const [a, b] = n.gates[i];
    sig[base + i] = sig[a] & sig[b] ? 0 : 1;
  }
  let out = 0;
  const first = sig.length - n.nOut;
  for (let k = 0; k < n.nOut; k++) out |= sig[first + k] << k;
  return out;
}

export function evalInputBytesFromBits(bits: readonly number[]): string {
  let out = "0x";
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let k = 0; k < 8 && i + k < bits.length; k++) byte |= (bits[i + k] ? 1 : 0) << k;
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

export interface ProcessorInfo {
  address: `0x${string}`;
  name: string;
  transistors: `0x${string}`;
  tapeoutFee: bigint;
  mintPrice: bigint;
  protocolFee: bigint;
  minted: bigint;
  supplyCap: bigint;
  balance: bigint | null; // the connected wallet's NAND, if a wallet is connected
  bemDecimals: number;
  bemBalance: bigint | null; // BEM is the ERC-20 used to buy NAND
  bemAllowance: bigint | null; // granted to the transistor contract, not the processor
}

async function tryRead<T>(f: () => Promise<T>, fallback: T): Promise<T> {
  try { return await f(); } catch { return fallback; }
}

export async function readProcessor(client: PublicClient, address: `0x${string}`, owner?: `0x${string}`): Promise<ProcessorInfo> {
  const transistors = (await client.readContract({ address, abi: PROCESSOR_ABI, functionName: "transistors" })) as `0x${string}`;
  const t = { address: transistors, abi: TRANSISTORS_ABI } as const;
  const [name, tapeoutFee, mintPrice, protocolFee, minted, supplyCap, balance, bemDecimals, bemBalance, bemAllowance] = await Promise.all([
    tryRead(() => client.readContract({ address, abi: PROCESSOR_ABI, functionName: "name" }) as Promise<string>, "processor"),
    tryRead(() => client.readContract({ address, abi: PROCESSOR_ABI, functionName: "TAPEOUT_FEE" }) as Promise<bigint>, 0n),
    tryRead(() => client.readContract({ ...t, functionName: "mintPrice" }) as Promise<bigint>, 0n),
    tryRead(() => client.readContract({ ...t, functionName: "protocolFee" }) as Promise<bigint>, 0n),
    tryRead(() => client.readContract({ ...t, functionName: "minted" }) as Promise<bigint>, 0n),
    tryRead(() => client.readContract({ ...t, functionName: "supplyCap" }) as Promise<bigint>, 0n),
    owner ? tryRead(() => client.readContract({ ...t, functionName: "balanceOf", args: [owner, NAND_ID] }) as Promise<bigint>, null) : Promise.resolve(null),
    tryRead(() => client.readContract({ address: BEM, abi: BEM_ABI, functionName: "decimals" }) as Promise<number>, 8),
    owner ? tryRead(() => client.readContract({ address: BEM, abi: BEM_ABI, functionName: "balanceOf", args: [owner] }) as Promise<bigint>, null) : Promise.resolve(null),
    owner ? tryRead(() => client.readContract({ address: BEM, abi: BEM_ABI, functionName: "allowance", args: [owner, transistors] }) as Promise<bigint>, null) : Promise.resolve(null)
  ]);
  return { address, name, transistors, tapeoutFee, mintPrice, protocolFee, minted, supplyCap, balance, bemDecimals, bemBalance, bemAllowance };
}

/** What eval answered, as a 3-bit word. Packed (one byte) is what the format notes describe; one byte per output is accepted too. */
export function decodeAnswer(out: string, nOut: number): number {
  const hex = out.slice(2);
  const b: number[] = [];
  for (let i = 0; i < hex.length; i += 2) b.push(parseInt(hex.slice(i, i + 2), 16));
  if (b.length === 1) return b[0] & ((1 << nOut) - 1);
  if (b.length === nOut) return b.reduce((v, x, i) => v | ((x & 1) << i), 0);
  throw new Error(`eval returned ${b.length} bytes; expected 1 (packed) or ${nOut} (one per output)`);
}

/**
 * Ask a taped-out circuit every possible question and compare with the netlist.
 * Uses multicall, so 4,096 questions are a handful of requests. Free: eval is read-only.
 */
export async function verifyCircuit(
  client: PublicClient,
  n: Netlist,
  processor: `0x${string}`,
  id: bigint,
  progress: (done: number, total: number) => void = () => {}
): Promise<{ ok: boolean; reason: string; storedMatches: boolean | null }> {
  const stored = await tryRead(() => client.readContract({ address: processor, abi: PROCESSOR_ABI, functionName: "netlist", args: [id] }) as Promise<string>, null);
  const storedMatches = stored === null ? null : stored.toLowerCase() === netlistBytes(n).toLowerCase();
  const exhaustive = n.nIn <= 20;
  const total = exhaustive ? 1 << n.nIn : 2048;
  let seed = 0x9e3779b9;
  const rand = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return seed >>> 0;
  };
  const cases = Array.from({ length: total }, (_, index) => {
    if (exhaustive) return Array.from({ length: n.nIn }, (_, bit) => (index >>> bit) & 1);
    return Array.from({ length: n.nIn }, (_, bit) => bit < 32 ? (rand() >>> (bit % 32)) & 1 : (rand() & 1));
  });
  const BATCH = 64;
  for (let start = 0; start < total; start += BATCH) {
    const indices = Array.from({ length: Math.min(BATCH, total - start) }, (_, i) => start + i);
    const readBatch = () => client.multicall({
      allowFailure: true,
      contracts: indices.map((i) => ({ address: processor, abi: PROCESSOR_ABI, functionName: "eval" as const, args: [id, evalInputBytesFromBits(cases[i]) as `0x${string}`] }))
    });
    let res: Awaited<ReturnType<typeof readBatch>> | null = null;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      try {
        res = await readBatch();
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    if (!res) return { ok: false, reason: `eval batch ${start} did not return`, storedMatches };
    for (let i = 0; i < indices.length; i++) {
      const r = res[i];
      if (r.status !== "success") return { ok: false, reason: `eval failed on sample ${indices[i]}: ${String(r.error).split("\n")[0]}`, storedMatches };
      const chain = decodeAnswer(r.result as string, n.nOut);
      const mine = evalBits(n, cases[indices[i]]);
      if (chain !== mine) return { ok: false, reason: `sample ${indices[i]}: the chain says ${chain}, the brain says ${mine}`, storedMatches };
    }
    progress(start + indices.length, total);
  }
  return { ok: true, reason: `${total} ${exhaustive ? "exhaustive" : "sampled"} answers identical`, storedMatches };
}
