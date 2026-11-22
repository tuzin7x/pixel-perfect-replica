/** One explicit public API round, with a local checkpoint. No Supabase client or scheduler. */
import { lstat, mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { WalletIncrementalController } from "../../src/lib/polymarket/wallet-incremental";
import type { EngineTrade } from "../../src/lib/polymarket/wallet-engine";
import { validateConditionId } from "../../src/lib/polymarket/wallet-tracker";

type StoredTrade = { key: string; trade: EngineTrade; processedAt: string };
type LocalSnapshot = { version: 1; checkpoint: { revision: number } | null; trades: StoredTrade[] };
const MAX_ROWS = 5_000;
const MAX_BYTES = 8_000_000;

async function loadSnapshot(path: string): Promise<LocalSnapshot> {
  try {
    if ((await stat(path)).size > MAX_BYTES)
      throw new Error("Arquivo de checkpoint maior que o limite local.");
    const parsed: LocalSnapshot = JSON.parse(await readFile(path, "utf8"));
    if (
      parsed?.version !== 1 ||
      !Array.isArray(parsed.trades) ||
      parsed.trades.length > MAX_ROWS ||
      !(parsed.checkpoint === null || Number.isSafeInteger(parsed.checkpoint?.revision)) ||
      parsed.trades.some(
        (row) =>
          !row || typeof row.key !== "string" || !row.trade || typeof row.processedAt !== "string",
      ) ||
      new Set(parsed.trades.map((row) => row.key)).size !== parsed.trades.length
    )
      throw new Error("Checkpoint local inválido.");
    return parsed;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return { version: 1, checkpoint: null, trades: [] };
    throw error;
  }
}

async function saveSnapshot(path: string, snapshot: LocalSnapshot) {
  const serialized = JSON.stringify(snapshot);
  if (Buffer.byteLength(serialized) > MAX_BYTES || snapshot.trades.length > MAX_ROWS)
    throw new Error(
      "Limite local da prova atingido. Preserve o checkpoint e use um recorte menor.",
    );
  const temp = `${path}.${randomUUID()}.tmp`;
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(serialized);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

async function main() {
  const [name, ...raw] = process.argv.slice(2);
  const conditions = [...new Set(raw.map((id) => id.toLowerCase()))].sort();
  if (
    !name ||
    !/^[a-z0-9-]{3,40}$/.test(name) ||
    !conditions.length ||
    conditions.length > 4 ||
    !conditions.every(validateConditionId)
  ) {
    throw new Error(
      "Uso: bun scripts/research/wallet-incremental-probe.ts <sessão> <conditionId> [até 4 condições]",
    );
  }
  const directory = join(tmpdir(), `7x-wallet-probe-${name}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const dir = await lstat(directory);
  if (
    !dir.isDirectory() ||
    (dir.mode & 0o077) !== 0 ||
    (process.getuid && dir.uid !== process.getuid())
  ) {
    throw new Error(
      "Diretório de checkpoint precisa ser local, privado e pertencer ao usuário atual.",
    );
  }
  const path = join(directory, "checkpoint.json");
  const lockPath = join(directory, "round.lock");
  const lock = await open(lockPath, "wx", 0o600).catch(() => {
    throw new Error(
      "A sessão já tem um lock local. Confirme que não existe processo ativo antes de remover um lock abandonado.",
    );
  });
  try {
    await lock.writeFile(String(process.pid));
    let snapshot = await loadSnapshot(path);
    let serial: Promise<unknown> = Promise.resolve();
    function serialized<T>(work: () => Promise<T>) {
      const result = serial.then(work);
      serial = result.catch(() => undefined);
      return result;
    }
    const initial = snapshot.trades.length;
    const controller = new WalletIncrementalController({
      scopeId: `probe:${createHash("sha256")
        .update(JSON.stringify([name, conditions]))
        .digest("hex")}`,
      conditionIds: conditions,
      config: {
        targetPollMs: 5_000,
        maxConcurrent: 1,
        maxRequestsPerRound: 1,
        maxRequestsPerMinute: 12,
        maxRoundMs: 12_000,
      },
      store: {
        load: async () => structuredClone(snapshot.checkpoint),
        compareAndSwap: (revision, checkpoint) =>
          serialized(async () => {
            if ((snapshot.checkpoint?.revision ?? null) !== revision) return false;
            const next = { ...snapshot, checkpoint };
            await saveSnapshot(path, next);
            snapshot = next;
            return true;
          }),
      },
      sink: {
        append: (rows, { signal }) =>
          serialized(async () => {
            signal.throwIfAborted();
            const records = new Map(snapshot.trades.map((row) => [row.key, row]));
            const processedAt = new Date().toISOString();
            for (const row of rows)
              if (!records.has(row.key)) records.set(row.key, { ...row, processedAt });
            if (records.size > snapshot.trades.length) {
              const next = { ...snapshot, trades: [...records.values()] };
              await saveSnapshot(path, next);
              snapshot = next;
            }
            return { acknowledgedKeys: rows.map((row) => row.key) };
          }),
      },
    });
    const start = Date.now();
    const { checkpoint, ...report } = await controller.runRound();
    // A file write can outlive the controller deadline. Keep the lock until it settles.
    await serial;
    const added = snapshot.trades.slice(initial);
    const latest = snapshot.trades.reduce<StoredTrade | undefined>(
      (current, row) => (!current || row.trade.timestamp > current.trade.timestamp ? row : current),
      undefined,
    );
    console.log(
      JSON.stringify(
        {
          checkpoint: path,
          elapsedMs: Date.now() - start,
          newRows: added.length,
          totalRows: snapshot.trades.length,
          observedWallets: new Set(snapshot.trades.map((row) => row.trade.proxy_wallet)).size,
          sidesRecorded: [...new Set(snapshot.trades.map((row) => row.trade.side))],
          newestTrade: latest
            ? {
                eventAt: latest.trade.timestamp,
                observedAt: latest.trade.receivedAt,
                processedAt: latest.processedAt,
                ageAtObservationMs: latest.trade.observedLatencyMs,
              }
            : null,
          report,
          pendingPages: checkpoint
            ? Object.values(checkpoint.markets).filter((market) => market.pending).length
            : 0,
          pendingHistory: checkpoint
            ? Object.values(checkpoint.markets).reduce(
                (sum, market) => sum + market.history.length,
                0,
              )
            : 0,
        },
        null,
        2,
      ),
    );
    if (report.status === "error" || report.status === "conflict") process.exitCode = 1;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

await main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Falha na rodada isolada.");
  process.exitCode = 1;
});
