/** Bell notifications for strong pre-game picks (Alta confiança/Elite and ML >= 70%).
 * One per user and fixture/type (dedupe key); never blocks the caller. */
type Db = any;
export type StrongPick = { kind: "consensus" | "elite" | "ml"; matchId: string; team: string; opponent: string; percent: number | null };

export function strongPickNotice(p: StrongPick) {
  const pct = p.percent !== null ? ` ${p.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "";
  const title = p.kind === "elite" ? `⚡⚡ Elite: ${p.team}${pct}` : p.kind === "consensus" ? `⚡ Alta confiança: ${p.team}${pct}` : `🧠 Palpite ML forte: ${p.team}${pct}`;
  const body = `${p.team} x ${p.opponent} — palpite pré-jogo registrado antes do início. Não há garantia de vitória.`;
  return { kind: "system", title: title.slice(0, 120), body: body.slice(0, 400), link: `/partidas/${p.matchId}`, dedupe_key: `strong:${p.kind === "elite" ? "consensus" : p.kind}:${p.matchId}` };
}

export async function notifyStrongPicks(db: Db, picks: StrongPick[]): Promise<void> {
  if (!picks.length || process.env.SEVENX_NATIVE_PUBLISH_LEGACY_NOTICES === "0") return;
  try {
    const { data: users } = await db.from("profiles").select("id").limit(500);
    const rows = (users ?? []).flatMap((u: any) => picks.map(p => ({ user_id: u.id, ...strongPickNotice(p) })));
    if (rows.length) await db.from("notifications").upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true });
  } catch { /* notifications are best-effort */ }
}
