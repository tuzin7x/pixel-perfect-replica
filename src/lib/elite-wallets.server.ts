/**
 * Elite wallets: one shared list for the whole site. Chosen by hand (owner 2026-11-25), never by the bot; since the
 * same day any approved user can add or remove one and the change is the same for everyone. Read everywhere a wallet
 * can be "elite" (crown, elite entries, Windows notices, fix index reducer). Shared 30 s in memory.
 */
type Db = any;

export async function readEliteSet(db: Db): Promise<Set<string>> {
  const { sharedCached } = await import("./shared-cache.server");
  const list = await sharedCached("elite-set-v1", { ttlMs: 30_000, staleMs: 10 * 60_000, memoryOnly: true }, async () => {
    const { data, error } = await db.from("elite_wallets").select("address");
    if (error) throw new Error("elite_wallets: " + error.message);
    return (data ?? []).map((r: any) => String(r.address).toLowerCase());
  }).catch(() => [] as string[]);
  return new Set(list);
}

/** The list with name (public Polymarket profile, 6 h cache), note and when it was added. */
export async function readEliteList(db: Db) {
  const { data, error } = await db.from("elite_wallets").select("address,note,created_at").order("created_at", { ascending: false });
  if (error) throw new Error("elite_wallets: " + error.message);
  // Name and realized profit from the same public profile the candidates use (12 h cache per wallet).
  const { walletProfile } = await import("./elite-candidates.server");
  return Promise.all((data ?? []).map(async (r: any) => {
    const a = String(r.address).toLowerCase();
    const p = await walletProfile(a).catch(() => ({ profile: null, name: null }));
    return { address: a, note: r.note ?? "", addedAt: Date.parse(r.created_at), username: p.name, pnl: p.profile?.pnl ?? null };
  }));
}

/**
 * Turns what a person pastes into a wallet address: a 0x address, a Polymarket profile link (polymarket.com/@name or
 * /@0x…-123 or /profile/0x…) or a bare username (public profile search). Null when nothing matches exactly.
 */
export async function resolveWalletInput(raw: string): Promise<string | null> {
  const s = raw.trim();
  const hex = /0x[0-9a-fA-F]{40}/.exec(s);
  if (hex) return hex[0].toLowerCase();
  const name = (/polymarket\.com\/@([^/?#\s]+)/i.exec(s)?.[1] ?? s.replace(/^@/, "")).trim();
  if (!/^[\w.-]{2,64}$/.test(name)) return null;
  try {
    const res = await fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(name)}&search_profiles=true&limit_per_type=10`,
      { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const j: any = await res.json();
    const hit = (j?.profiles ?? []).find((p: any) => String(p?.name ?? "").toLowerCase() === name.toLowerCase() || String(p?.pseudonym ?? "").toLowerCase() === name.toLowerCase());
    const w = String(hit?.proxyWallet ?? "").toLowerCase();
    return /^0x[0-9a-f]{40}$/.test(w) ? w : null;
  } catch { return null; }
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
