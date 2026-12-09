"use client";

/* The one place /run talks to an injected wallet.

   Both the gate screen (which refuses to start a run without a wallet) and the
   reward popup (which submits the claim) need the same provider pick — OKX
   first, then MetaMask, then anything else that injected itself. Two copies of
   that logic drift, and the drift shows up as "connected but cannot claim".

   Mobile in-app browsers are the hard case: some inject only `window.okxwallet`,
   some announce through EIP-6963, some do both and some do it a beat after the
   page loads. So we (a) listen for EIP-6963 announcements, (b) fall back to the
   legacy globals, and (c) put a timeout on the request so a wallet that never
   answers cannot leave the button stuck on "opening your wallet…". */

export interface EthereumProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?: (event: string, cb: (arg: unknown) => void) => void;
  removeListener?: (event: string, cb: (arg: unknown) => void) => void;
  isOkxWallet?: boolean;
  isMetaMask?: boolean;
  providers?: EthereumProvider[];
}

interface ProviderDetail {
  info: { uuid: string; name: string; rdns: string; icon?: string };
  provider: EthereumProvider;
}

const discovered: ProviderDetail[] = [];
const seen = new Set<string>();
let listening = false;

/** Ask EIP-6963 wallets to announce themselves. Safe to call repeatedly. */
export function startWalletDiscovery(): void {
  if (typeof window === "undefined") return;
  if (!listening) {
    listening = true;
    window.addEventListener("eip6963:announceProvider", (event: Event) => {
      const detail = (event as CustomEvent<ProviderDetail>).detail;
      if (!detail?.info?.uuid || seen.has(detail.info.uuid)) return;
      seen.add(detail.info.uuid);
      discovered.push(detail);
    });
  }
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export function discoveredWallets(): string[] {
  startWalletDiscovery();
  return discovered.map((d) => `${d.info.name}${d.info.rdns ? ` (${d.info.rdns})` : ""}`);
}

/**
 * Every provider worth trying, best first. Mobile in-app browsers differ: some
 * only set `window.okxwallet`, some announce through EIP-6963 with the rdns
 * `com.okex.wallet` (note: okex, not okx), some set both. Trying the list in
 * order means one broken injection cannot block the others.
 */
export function candidateProviders(): EthereumProvider[] {
  startWalletDiscovery();
  const out: EthereumProvider[] = [];
  const push = (p?: EthereumProvider | null) => {
    if (p && typeof p.request === "function" && !out.includes(p)) out.push(p);
  };
  const isOkx = (text: string) => /okex|okx/i.test(text);
  push(discovered.find((d) => isOkx(d.info.rdns) || isOkx(d.info.name))?.provider);
  push(discovered.find((d) => /metamask/i.test(d.info.rdns) || /metamask/i.test(d.info.name))?.provider);
  for (const d of discovered) push(d.provider);

  const g = globalThis as typeof globalThis & {
    ethereum?: EthereumProvider & { isOkxWallet?: boolean; isOKExWallet?: boolean };
    okxwallet?: EthereumProvider & { ethereum?: EthereumProvider };
  };
  const legacy = g.ethereum?.providers ?? [];
  push(legacy.find((c) => c.isOkxWallet || (c as { isOKExWallet?: boolean }).isOKExWallet));
  push(g.okxwallet);
  push(g.okxwallet?.ethereum);
  if (g.ethereum?.isOkxWallet || g.ethereum?.isOKExWallet) push(g.ethereum);
  push(g.ethereum);
  return out;
}

/** The injected provider to use, or null when the browser has no wallet. */
export function injectedProvider(): EthereumProvider | null {
  return candidateProviders()[0] ?? null;
}

/** Human-readable lines for the "can't connect" panel. Never contains secrets. */
export function walletDiagnostics(): string[] {
  startWalletDiscovery();
  const g = globalThis as typeof globalThis & {
    ethereum?: EthereumProvider & { isOkxWallet?: boolean; isMetaMask?: boolean };
    okxwallet?: EthereumProvider;
  };
  const lines: string[] = [];
  lines.push(`window.ethereum: ${g.ethereum ? "yes" : "no"}`);
  if (g.ethereum) {
    lines.push(`  isOkx: ${g.ethereum.isOkxWallet ? "yes" : "no"} · isMetaMask: ${g.ethereum.isMetaMask ? "yes" : "no"}`);
  }
  lines.push(`window.okxwallet: ${g.okxwallet ? "yes" : "no"}`);
  const d = discoveredWallets();
  lines.push(`EIP-6963: ${d.length ? d.join(" · ") : "none announced"}`);
  lines.push(`UA: ${typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 90) : "?"}`);
  return lines;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function firstAddress(accounts: unknown): `0x${string}` | null {
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string") return null;
  const a = accounts[0];
  return /^0x[0-9a-fA-F]{40}$/.test(a) ? (a as `0x${string}`) : null;
}

/**
 * The address already authorised, without prompting. Used on mount so a player
 * who connected earlier is not asked again — and so a page reload mid-run does
 * not orphan the run's registration.
 */
export async function silentAccount(): Promise<`0x${string}` | null> {
  for (const p of candidateProviders()) {
    try {
      const account = firstAddress(await withTimeout(p.request({ method: "eth_accounts" }), 8_000, "wallet timeout"));
      if (account) return account;
    } catch {
      // try the next injection
    }
  }
  return null;
}

/** Prompt for an address. Throws with a message fit to show the player. */
export async function requestAccount(): Promise<`0x${string}`> {
  const providers = candidateProviders();
  if (!providers.length) throw new Error("no browser wallet found");
  let lastError: unknown = null;
  for (const p of providers) {
    try {
      // A wallet that never resolves leaves the UI stuck on "opening…"; give it
      // 30s (users need time to unlock / approve) and then say so.
      const accounts = await withTimeout(
        p.request({ method: "eth_requestAccounts" }),
        30_000,
        "the wallet did not respond (timeout)",
      );
      const account = firstAddress(accounts);
      if (account) return account;
      lastError = new Error("the wallet returned no address");
    } catch (error) {
      lastError = error;
      // A rejection is the user's answer, not a broken injection: stop here.
      if (/reject|denied|cancel/i.test(String((error as Error)?.message ?? error))) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("the wallet returned no address");
}

/** Subscribe to account switches; returns an unsubscribe. */
export function onAccountsChanged(cb: (account: `0x${string}` | null) => void): () => void {
  const handlers: Array<{ p: EthereumProvider; handler: (a: unknown) => void }> = [];
  for (const p of candidateProviders()) {
    if (!p.on) continue;
    const handler = (accounts: unknown) => cb(firstAddress(accounts));
    p.on("accountsChanged", handler);
    handlers.push({ p, handler });
  }
  return () => {
    for (const { p, handler } of handlers) p.removeListener?.("accountsChanged", handler);
  };
}
