"use client";

/* ── the tape-out panel ──────────────────────────────────────────────────────
   Put a brain on chain from your own wallet, in three signed steps at most:
   buy the NAND transistors it needs, tape it out, and (free) ask the new
   circuit every question to prove it is the same brain. Every value is read
   from the chain and shown before anything is signed; a tape-out is simulated
   first, so a call that would fail never costs a fee. No keys ever touch the
   site: the wallet signs. */

import { useEffect, useMemo, useState } from "react";
import { createPublicClient, createWalletClient, custom, http, formatEther, formatUnits, isAddress, type PublicClient } from "viem";
import { BRAIN } from "@/sim/netlist";
import { netlistBytes } from "@/sim/tapeout";
import { brainFromProgram } from "@/sim/challenge";
import { decodeProgram } from "@/sim/program";
import type { Netlist } from "@/sim/netlist";
import { EXPEDITION_KEY, artifactNetlist, parseExpeditionArtifact, type ExpeditionArtifact } from "@/sim/expedition/artifact";
import { useLang } from "../i18n/client";
import { BEM, BEM_ABI, CHAIN, CHAIN_RPC, txUrl, PROCESSOR_ABI, TRANSISTORS_ABI, NAND_ID, OFFICIAL_PROCESSORS, nandNeeded, readProcessor, verifyCircuit, type ProcessorInfo } from "@/sim/onchain";

type Eth = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
const eth = (): Eth | null => (typeof window !== "undefined" && (window as unknown as { ethereum?: Eth }).ethereum) || null;
const okb = (v: bigint) => `${Number(formatEther(v)).toLocaleString(undefined, { maximumFractionDigits: 6 })} OKB`;
const bem = (v: bigint, decimals: number) => `${Number(formatUnits(v, decimals)).toLocaleString(undefined, { maximumFractionDigits: 8 })} BEM`;
/** v1 soft cap: keeps player tape-outs cheap and the arena fast. */
const MAX_GATES = 128;
async function sha256Hex(bytes: `0x${string}`): Promise<string> {
  const raw = bytes.slice(2).match(/.{2}/g)?.map((x) => parseInt(x, 16)) ?? [];
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(raw));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Done { processor: string; id: string; tx: string; check: string; ok: boolean | null }

export default function TapeoutPanel({ tapeflyProcessor }: { tapeflyProcessor: string | null }) {
  const pub = useMemo(() => createPublicClient({ chain: CHAIN, transport: http(CHAIN_RPC), batch: { multicall: true } }) as PublicClient, []);
  const [which, setWhich] = useState<"mine" | "official" | "expedition" | "flyone">("mine");
  const [flyone, setFlyone] = useState<Netlist | null>(null);
  const [mineCode, setMineCode] = useState<string | null>(null);
  const [expeditionRaw, setExpeditionRaw] = useState<string | null>(null);
  const [account, setAccount] = useState<`0x${string}` | null>(null);
  const [proc, setProc] = useState(tapeflyProcessor ?? "");
  const [info, setInfo] = useState<ProcessorInfo | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [agree, setAgree] = useState(false);
  const { t } = useLang();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wantedProcessor = params.get("processor") ?? (params.get("brain") === "flyone" ? localStorage.getItem("tapefly.research.processor") : null);
    if (wantedProcessor && isAddress(wantedProcessor)) setProc(wantedProcessor);
    if (params.get("brain") === "expedition") setWhich("expedition");
    try {
      setMineCode(localStorage.getItem("tapefly.build"));
      const raw = localStorage.getItem(EXPEDITION_KEY);
      setExpeditionRaw(raw);
      // With no forage/brawl brain saved, an expedition artifact is the player's own brain.
      if (!localStorage.getItem("tapefly.build") && parseExpeditionArtifact(raw)) setWhich("expedition");
    } catch {}
    fetch("/research-app/real-data/tapeout.json", { cache: "no-store" })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => {
        if (!data) return;
        setFlyone({ version: "FLYONE-REMOTE/1", nIn: data.nIn, nOut: data.nOut, gates: data.gates });
        if (params.get("brain") === "flyone") setWhich("flyone");
      })
      .catch(() => {});
  }, []);

  const expedition = useMemo(() => parseExpeditionArtifact(expeditionRaw), [expeditionRaw]);

  const netlist = useMemo<Netlist>(() => {
    if (which === "flyone" && flyone) return flyone;
    if (which === "expedition" && expedition) return artifactNetlist(expedition);
    if (which === "mine" && mineCode) { try { return brainFromProgram(decodeProgram(mineCode)).netlist; } catch {} }
    return BRAIN;
  }, [which, mineCode, expedition]);
  const need = BigInt(nandNeeded(netlist));
  const bytes = netlistBytes(netlist);

  const load = async (addr = account) => {
    setErr(""); setInfo(null);
    if (!isAddress(proc)) return;
    setBusy(t("正在读取处理器…", "Reading the processor…"));
    try { setInfo(await readProcessor(pub, proc as `0x${string}`, addr ?? undefined)); }
    catch (e) { setErr(t(`读不到这个处理器：${(e as Error).message.split("\n")[0]}`, `Could not read that processor: ${(e as Error).message.split("\n")[0]}`)); }
    setBusy("");
  };
  useEffect(() => { void load(); }, [proc]); // eslint-disable-line react-hooks/exhaustive-deps

  const wallet = () => {
    const e = eth();
    if (!e) throw new Error(t("没找到钱包。请在装了钱包的浏览器里打开这个页面，比如 MetaMask、OKX 钱包或其他浏览器钱包。", "No wallet found. Open this page in a browser with a wallet such as MetaMask, OKX Wallet or another browser wallet."));
    return createWalletClient({ chain: CHAIN, transport: custom(e) });
  };

  const connect = async () => {
    setErr("");
    try {
      const w = wallet();
      const [a] = await w.requestAddresses();
      try { await w.switchChain({ id: CHAIN.id }); } catch { await w.addChain({ chain: CHAIN }); }
      setAccount(a);
      await load(a);
    } catch (e) { setErr((e as Error).message.split("\n")[0]); }
  };

  const short = info && info.balance !== null && info.balance < need ? need - info.balance : 0n;
  const remaining = info ? info.supplyCap - info.minted : 0n;
  const nandCost = info && short > 0n ? short * info.mintPrice + info.protocolFee : 0n;
  const enoughBem = info !== null && info.bemBalance !== null && info.bemBalance >= nandCost;
  const needsBemApproval = nandCost > 0n && info !== null && info.bemAllowance !== null && info.bemAllowance < nandCost;
  const canMint = info !== null && short > 0n && remaining >= short && (nandCost === 0n || enoughBem);
  const ready = info !== null && account !== null && short === 0n;

  const setAllowance = async (amount: bigint) => {
    if (!info || !account) return;
    setErr(""); setBusy(t(`正在把 BEM 授权改为 ${bem(amount, info.bemDecimals)}…请在钱包里确认`, `Changing the BEM approval to ${bem(amount, info.bemDecimals)}… confirm in your wallet`));
    try {
      const w = wallet();
      const hash = await w.writeContract({ account, address: BEM, abi: BEM_ABI, functionName: "approve", args: [info.transistors, amount] });
      setBusy(t("等待 BEM 授权确认…", "Waiting for the BEM approval to confirm…"));
      await pub.waitForTransactionReceipt({ hash });
      await load();
    } catch (e) { setErr((e as Error).message.split("\n")[0]); }
    setBusy("");
  };
  const approveNand = () => setAllowance(nandCost);

  const buy = async () => {
    if (!info || !account) return;
    setErr(""); setBusy(nandCost === 0n
      ? t(`正在领取 ${short} 个 NAND…请在钱包里确认`, `Claiming ${short} NAND… confirm in your wallet`)
      : t(`正在用 ${bem(nandCost, info.bemDecimals)} 购买 ${short} 个 NAND…请在钱包里确认`, `Buying ${short} NAND for ${bem(nandCost, info.bemDecimals)}… confirm in your wallet`));
    try {
      const w = wallet();
      const hash = await w.writeContract({ account, address: info.transistors, abi: TRANSISTORS_ABI, functionName: "mint", args: [NAND_ID, short] });
      setBusy(t("等待购买确认…", "Waiting for the purchase to confirm…"));
      await pub.waitForTransactionReceipt({ hash });
      await load();
    } catch (e) { setErr((e as Error).message.split("\n")[0]); }
    setBusy("");
  };

  const tapeout = async () => {
    if (!info || !account) return;
    setErr("");
    if (netlist.gates.length > MAX_GATES) {
      setErr(t(`这个大脑有 ${netlist.gates.length} 门，v1 流片上限 ${MAX_GATES} 门。请在 Workshop 用优化功能减门后再来。`, `This brain has ${netlist.gates.length} gates; the v1 tape-out cap is ${MAX_GATES}. Optimise it in the Workshop first.`));
      return;
    }
    setBusy(t("先免费模拟一次，确认流片会成功…", "Checking the tape-out would succeed (free)…"));
    try {
      const args = [bytes as `0x${string}`, netlist.nIn, netlist.nOut] as const;
      const sim = await pub.simulateContract({ account, address: info.address, abi: PROCESSOR_ABI, functionName: "tapeout", args, value: info.tapeoutFee });
      setBusy(t("正在流片…请在钱包里确认", "Taping out… confirm in your wallet"));
      const hash = await wallet().writeContract(sim.request);
      setBusy(t("等待链上确认…", "Waiting for the chain…"));
      const r = await pub.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(t("流片交易在链上失败了。", "The tape-out transaction failed on chain."));
      const id = sim.result as bigint;
      const d: Done = { processor: info.address, id: id.toString(), tx: hash, check: t("正在逐项核对链上电路的答案…", "Checking the new circuit's answers…"), ok: null };
      setDone(d);
      try { const all = JSON.parse(localStorage.getItem("tapefly.tapeouts") ?? "[]"); all.push({ ...d, at: new Date().toISOString() }); localStorage.setItem("tapefly.tapeouts", JSON.stringify(all)); } catch {}
      setBusy("");
      const v = await verifyCircuit(pub, netlist, info.address, id, (n, total) => setDone({ ...d, check: t(`已核对 ${n} / ${total} 个答案…`, `Checked ${n} of ${total} answers…`) }));
      setDone({ ...d, ok: v.ok, check: v.ok ? t(`核对通过：全部答案一致${v.storedMatches ? "，链上存的字节也一致" : ""}。`, `Verified: ${v.reason}${v.storedMatches ? ", and the stored bytes match" : ""}.`) : t(`不一致：${v.reason}`, `Mismatch: ${v.reason}`) });
      if (v.ok && account) {
        try {
          await fetch("/api/v1/brains", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              processor: info.address, circuitId: id.toString(), owner: account, tx: hash,
              gates: netlist.gates.length, netlistSha256: await sha256Hex(netlistBytes(netlist) as `0x${string}`),
            }),
          });
        } catch { /* indexing is best-effort; the circuit is already on chain */ }
      }
      await load();
    } catch (e) { setErr((e as Error).message.split("\n")[0]); setBusy(""); }
  };

  return (
    <section className="panel tp" id="tape-out" aria-labelledby="tp-h">
      <p className="kicker">{t("用你自己的钱包 · X Layer", "From your own wallet · X Layer")}</p>
      <h2 id="tp-h">{t("流片一颗大脑", "Tape out a brain")}</h2>

      <div className="tp-grid">
        <div>
          <h3>{t("1 · 选大脑", "1 · Which brain")}</h3>
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={which === "mine"} className={which === "mine" ? "on" : ""} onClick={() => setWhich("mine")} disabled={!mineCode}>{t("我的果蝇", "My fly")}</button>
            <button role="tab" aria-selected={which === "expedition"} className={which === "expedition" ? "on" : ""} onClick={() => setWhich("expedition")} disabled={!expedition}>{t("本次远征大脑", "This expedition's brain")}</button>
            <button role="tab" aria-selected={which === "flyone"} className={which === "flyone" ? "on" : ""} onClick={() => setWhich("flyone")} disabled={!flyone}>{t("FlyWire 783 科研大脑", "FlyWire 783 research brain")}</button>
            <button role="tab" aria-selected={which === "official"} className={which === "official" ? "on" : ""} onClick={() => setWhich("official")}>{t("官方大脑", "The official brain")}</button>
          </div>
          {which === "flyone" && <p className="dim">{t("这来自 FlyWire 783 的真实连接数据：完整编译是 370 门，删除 33 个不参与输出的门并把输出重排到最后后，流片使用 337 个 NAND。", "This comes from real FlyWire 783 connections: the full compile has 370 gates. After removing 33 gates outside the output cones and reordering the outputs last, the tape-out uses 337 NAND.")}</p>}
          {!expedition && <p className="dim">{t("在 3D 培养皿远征里通关后，弹窗会把那颗已全量验证的大脑存入浏览器，这里就能选中它流片。", "Clear the 3D Petri Expedition and the results modal saves that fully-verified brain in your browser; select it here to tape it out.")}</p>}
          {!mineCode && <p className="dim">{t("想流片你自己的，先去觅食实验拨好果蝇的本能，或者在大乱斗里打完一局。", "Set your fly’s instincts in the forage experiment, or finish a Brain Brawl run, first to tape out your own.")}</p>}
          <dl className="tp-facts">
            <div><dt>{t("NAND 门", "NAND gates")}</dt><dd>{netlist.gates.length}</dd></div>
            <div><dt>{t("需持有 NAND", "NAND to hold")}</dt><dd>{need.toString()}</dd></div>
            <div><dt>{t("字节", "Bytes")}</dt><dd>{(bytes.length - 2) / 2}</dd></div>
            {which === "expedition" && expedition && (
              <div><dt>{t("远征验证", "Expedition check")}</dt><dd>{expedition.checkedStates.toLocaleString()} / {expedition.checkedTotal.toLocaleString()}</dd></div>
            )}
          </dl>
          <p className="dim">{t(`流片时每个门烧掉 1 个 NAND，所以要准备 ${need} 个 NAND；NAND 用 BEM 购买，流片费另付 OKB 和 gas。选好处理器后，下方会列出准确金额。`, `A tape-out burns one NAND per gate, so you hold ${need} NAND. NAND is bought with BEM; the tape-out fee is separate OKB plus gas. The exact amounts appear below after you choose a processor.`)}</p>
        </div>

        <div>
          <h3>{t("2 · 选处理器", "2 · Which processor")}</h3>
          <p className="dim">{t("处理器就是造电路的地方。你需要持有它的 NAND 晶体管。", "A processor is where a circuit is built. You need its NAND transistors.")}</p>
          <div className="row tp-presets">
            {tapeflyProcessor && <button className={`btn small ${proc === tapeflyProcessor ? "primary" : ""}`} onClick={() => setProc(tapeflyProcessor)}>{t("默认处理器", "Default processor")}</button>}
            {OFFICIAL_PROCESSORS.map((p) => <button key={p.address} className={`btn small ${proc === p.address ? "primary" : ""}`} onClick={() => setProc(p.address)}>{p.name}</button>)}
          </div>
          <p className="dim">{t("默认处理器由 TapeFly 在 X Layer 工厂创建。NAND 价格会从链上读取，并在签名前显示完整费用。", "The default processor was created by TapeFly through the X Layer factory. Its NAND price is read from chain and the full cost is shown before signing.")}</p>
          <input className="name-field tp-addr" aria-label={t("处理器地址", "Processor address")} placeholder={t("处理器地址 0x…", "Processor address 0x…")} value={proc} onChange={(e) => setProc(e.target.value.trim())} />
          {info && (
            <dl className="tp-facts">
              <div><dt>{t("处理器", "Processor")}</dt><dd>{info.name}</dd></div>
              <div><dt>{t("NAND 单价", "NAND price")}</dt><dd>{info.mintPrice > 0n ? bem(info.mintPrice, info.bemDecimals) : t("免费", "free")}</dd></div>
              <div><dt>{t("NAND 剩余可买", "NAND left to buy")}</dt><dd>{remaining > 0n ? remaining.toString() : t("已售罄", "sold out")}</dd></div>
              <div><dt>{t("流片费", "Tape-out fee")}</dt><dd>{okb(info.tapeoutFee)}</dd></div>
              {info.balance !== null && <div><dt>{t("你持有的 NAND", "Your NAND here")}</dt><dd>{info.balance.toString()}</dd></div>}
              {info.bemBalance !== null && <div><dt>{t("BEM 余额", "BEM balance")}</dt><dd>{bem(info.bemBalance, info.bemDecimals)}</dd></div>}
              {info.bemAllowance !== null && <div><dt>{t("已授权给 NAND 合约", "Approved to NAND contract")}</dt><dd>{bem(info.bemAllowance, info.bemDecimals)}</dd></div>}
            </dl>
          )}
          {info && short > 0n && nandCost > 0n && !enoughBem && <p className="tp-err">{t(`这次要买 ${short} 个 NAND，需要 ${bem(nandCost, info.bemDecimals)}；当前钱包只有 ${bem(info.bemBalance ?? 0n, info.bemDecimals)}。`, `This purchase needs ${bem(nandCost, info.bemDecimals)} for ${short} NAND; the wallet holds ${bem(info.bemBalance ?? 0n, info.bemDecimals)}.`)}</p>}
        </div>
      </div>

      <h3>{t("3 · 签名", "3 · Sign")}</h3>
      <label className="tp-agree">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>{t("我明白这会花真实的 OKB，流片无法撤销；TapeFly 是独立项目，这个格式已经由 TapeOut 的现有处理器使用。", "I understand this spends real OKB, a tape-out cannot be undone, and TapeFly is an independent project: this format is already used by existing TapeOut processors.")}</span>
      </label>
      <div className="row tp-actions">
        {!account ? (
          <button className="btn primary" onClick={connect}>{t("连接钱包", "Connect wallet")}</button>
        ) : (
          <span className="tp-acct">{account.slice(0, 6)}…{account.slice(-4)}</span>
        )}
        {account && info && short > 0n && (remaining < short
          ? <a className="btn" href="https://tapeout.net" target="_blank" rel="noreferrer">{t("这里的 NAND 卖完了：去 TapeOut 市场买", "NAND sold out here: buy on TapeOut’s market")}</a>
          : !canMint
            ? <button className="btn" disabled>{t("BEM 不足，无法购买 NAND", "Not enough BEM to buy NAND")}</button>
            : needsBemApproval
              ? <button className="btn primary" disabled={!agree || !!busy} onClick={approveNand}>{t(`授权 ${bem(nandCost, info.bemDecimals)}`, `Approve ${bem(nandCost, info.bemDecimals)}`)}</button>
              : <button className="btn primary" disabled={!agree || !!busy} onClick={buy}>{nandCost === 0n ? t(`免费领取 ${short} 个 NAND`, `Claim ${short} NAND free`) : t(`买 ${short} 个 NAND · ${bem(nandCost, info.bemDecimals)}`, `Buy ${short} NAND · ${bem(nandCost, info.bemDecimals)}`)}</button>)}
        {account && info && <button className="btn primary" disabled={!agree || !ready || !!busy} onClick={tapeout}>{t(`流片 · ${okb(info.tapeoutFee)} + gas`, `Tape out · ${okb(info.tapeoutFee)} + gas`)}</button>}
      </div>
      {busy && <p className="tp-busy" role="status">{busy}</p>}
      {err && <p className="tp-err" role="alert">{err}</p>}
      {done && (
        <div className={`tp-done ${done.ok === false ? "bad" : ""}`}>
          <b>{t(`电路 #${done.id} 已上链。`, `Circuit #${done.id} is on chain.`)}</b>
          <span>{done.check}</span>
          <a className="link" href={txUrl(done.tx)} target="_blank" rel="noreferrer">{t("查看交易", "See the transaction")}</a>
          <code>{JSON.stringify({ tapeout: { processor: done.processor, circuitId: done.id } })}</code>
        </div>
      )}
    </section>
  );
}
