/**
 * Elite wallets (owner 2026-11-25): chosen by hand by the owner, never by the bot. Read everywhere a wallet can be
 * "elite" (crown, elite entries, Windows notices, fix index reducer). Shared 30 s in memory.
 */
type Db = any;

export async function readEliteSet(db: Db): Promise<Set<string>> {
  const { sharedCached } = await import("./shared-cache.server");
  const list = await sharedCached("elite-wallets-v1", { ttlMs: 30_000, staleMs: 10 * 60_000, memoryOnly: true }, async () => {
    const { data, error } = await db.from("elite_wallets").select("address");
    if (error) throw new Error("elite_wallets: " + error.message);
    return (data ?? []).map((r: any) => String(r.address).toLowerCase());
  }).catch(() => [] as string[]);
  return new Set(list);
}

export async function setEliteWallet(db: Db, userId: string, address: string, on: boolean, note = "") {
  const a = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("Endereço inválido.");
  const { error } = on
    ? await db.from("elite_wallets").upsert({ address: a, note: note.slice(0, 300), marked_by: userId }, { onConflict: "address" })
    : await db.from("elite_wallets").delete().eq("address", a);
  if (error) throw new Error("Não foi possível salvar a carteira elite.");
  const { clearSharedMemoryCache } = await import("./shared-cache.server");
  clearSharedMemoryCache();
  return { ok: true, address: a, elite: on };
}
