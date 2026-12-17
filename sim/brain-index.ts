/* Index of player tape-outs made through TapeFly. Entries are verified on chain
   before display: netlist(id) and ownerOf(id) are read from the processor. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface BrainEntry {
  processor: `0x${string}`;
  circuitId: string;
  owner: `0x${string}`;
  tx: `0x${string}`;
  gates: number;
  netlistSha256: string;
  at: number;
}

function file(): string {
  const dir = process.env.TAPEFLY_BRAINS_DATA_DIR?.trim() || path.join(process.cwd(), ".data", "brains");
  return path.join(dir, "index.json");
}

export async function readBrains(): Promise<BrainEntry[]> {
  try {
    const data = JSON.parse(await readFile(file(), "utf8")) as { brains?: BrainEntry[] };
    return Array.isArray(data.brains) ? data.brains : [];
  } catch { return []; }
}

export async function addBrain(e: BrainEntry): Promise<BrainEntry[]> {
  const all = await readBrains();
  if (!all.some((x) => x.processor.toLowerCase() === e.processor.toLowerCase() && x.circuitId === e.circuitId)) {
    all.push(e);
    await mkdir(path.dirname(file()), { recursive: true });
    await writeFile(file(), JSON.stringify({ brains: all }, null, 2), "utf8");
  }
  return all;
}
