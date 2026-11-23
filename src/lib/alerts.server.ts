/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows (new 0185 tables) */
/**
 * Alert center (7x NEXT): one inbox derived on read from what is already recorded, never a new judgement:
 * - "carteira": wallet movement alerts the collector stored (`trade_anomalies`);
 * - "suspeita": the recorded integrity index of a fixture rising to "alta" or above (`integrity_snapshots`);
 * - "entrada": a simulated entry recorded by integrity-paper-v1 (`integrity_paper_entries`);
 * - "coleta": the collector failing or late (`wallet_sync_runs`).
 * Read state per user in `alert_reads` (migration 0185). Deduplicated by a stable key.
 */
type Db = any;

export type AlertKind = "carteira" | "suspeita" | "entrada" | "coleta";
export interface AlertItem {
  key: string; kind: AlertKind; at: number; priority: 1 | 2 | 3; title: string; detail: string;
  link: { to: string; params?: Record<string, string> } | null; read: boolean;
}

const RANK: Record<string, number> = { baixa: 0, moderada: 1, alta: 2, extremamente_alta: 3 };
const VERDICT: Record<string, string> = { alta: "Alta suspeita", extremamente_alta: "Suspeita extremamente alta" };
const MOVEMENT: Record<string, string> = {
  "large-buy": "Compra grande", "large-sell": "Venda grande", "accumulated-entry": "Entrada acumulada", "exposure-change": "Mudança de exposição",
  burst: "Rajada de operações", "side-switch": "Troca de lado", correlated: "Operações coordenadas no tempo", "price-move": "Operação com salto de preço",
  large_trade: "Operação grande", repeated_activity: "Atividade repetida", position_change: "Mudança de posição", price_deviation: "Desvio de preço", timing_suspicion: "Timing incomum",
};
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

/** Integrity alerts: each time a fixture's recorded verdict climbs to "alta" or above (first time per level). */
export function suspicionAlerts(rows: { match_id: string; as_of: string; verdict: string; score: number }[], names: Map<string, string>): Omit<AlertItem, "read">[] {
  const out: Omit<AlertItem, "read">[] = [];
  const byMatch = new Map<string, typeof rows>();
  for (const r of rows) byMatch.set(r.match_id, [...(byMatch.get(r.match_id) ?? []), r]);
  for (const [id, list] of byMatch) {
    let best = 0;
    for (const r of [...list].sort((a, b) => Date.parse(a.as_of) - Date.parse(b.as_of))) {
      const rank = RANK[r.verdict] ?? 0;
      if (rank >= 2 && rank > best) {
        out.push({
          key: `suspeita:${id}:${r.verdict}`, kind: "suspeita", at: Date.parse(r.as_of), priority: rank === 3 ? 1 : 2,
          title: `${names.get(id) ?? "Partida"} · ${VERDICT[r.verdict]}`,
          detail: `O índice do monitor chegou a ${r.score}/100 nesta verificação gravada. Não é prova de manipulação.`,
          link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: id } },
        });
      }
      best = Math.max(best, rank);
    }
  }
  return out;
}

export async function readAlerts(db: Db, userId: string, now = Date.now(), hours = 72) {
  const since = new Date(now - hours * 3_600_000).toISOString();
  const gaps: string[] = [];
  const [anom, snaps, entries, runs, reads] = await Promise.all([
    db.from("trade_anomalies").select("id,anomaly_type,score,detected_at,details,condition_id,match_id,wallet:wallet_addresses(address,alias)")
      .gte("detected_at", since).order("detected_at", { ascending: false }).limit(200),
    db.from("integrity_snapshots").select("match_id,as_of,verdict,score").gte("as_of", since).in("verdict", ["alta", "extremamente_alta"]).limit(1000),
    db.from("integrity_paper_entries").select("id,match_id,team,market_label,price,score,entered_at,result,profit_usd").gte("entered_at", since).limit(200),
    db.from("wallet_sync_runs").select("run_started_at,run_completed_at,error_count,trades_inserted").order("run_started_at", { ascending: false }).limit(5),
    db.from("alert_reads").select("alert_key").eq("user_id", userId).limit(5000),
  ]);
  for (const [name, r] of [["carteiras", anom], ["suspeita", snaps], ["entradas", entries], ["coleta", runs]] as const) if (r.error) gaps.push(`${name}: ${r.error.message}`);
  const matchIds = [...new Set([...(snaps.data ?? []).map((r: any) => r.match_id), ...(entries.data ?? []).map((r: any) => r.match_id), ...(anom.data ?? []).map((r: any) => r.match_id).filter(Boolean)])];
  const names = new Map<string, string>();
  if (matchIds.length) {
    const { data: ms } = await db.from("matches").select("id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", matchIds.slice(0, 300));
    for (const m of ms ?? []) names.set(m.id, `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}`);
  }
  const items: Omit<AlertItem, "read">[] = [];
  for (const a of anom.data ?? []) {
    const d = a.details ?? {};
    const who = a.wallet?.alias ?? (a.wallet?.address ? a.wallet.address.slice(0, 6) + "…" + a.wallet.address.slice(-4) : "carteira");
    const value = Number(d.movementUsd ?? d.totalVolume ?? NaN);
    const kind = MOVEMENT[String(d.movementKind ?? a.anomaly_type)] ?? "Movimento relevante";
    items.push({
      key: `carteira:${a.id}`, kind: "carteira", at: Date.parse(a.detected_at), priority: a.score >= 80 ? 2 : 3,
      title: `${a.match_id && names.get(a.match_id) ? names.get(a.match_id) + " · " : ""}${kind}${Number.isFinite(value) ? " de " + usd(value) : ""}`,
      detail: `Carteira ${who}${d.transactionCount ? ` · ${d.transactionCount} transação(ões)` : ""}. Operação observada; não indica intenção nem manipulação.`,
      link: a.wallet?.address ? { to: "/pro-terminal/wallets/$address", params: { address: a.wallet.address } } : null,
    });
  }
  items.push(...suspicionAlerts(snaps.data ?? [], names));
  for (const e of entries.data ?? []) {
    items.push({
      key: `entrada:${e.id}`, kind: "entrada", at: Date.parse(e.entered_at), priority: 3,
      title: `${names.get(e.match_id) ?? "Partida"} · entrada simulada`,
      detail: `US$ 10 simulados em ${e.team} (${e.market_label}) a ${Math.round(Number(e.price) * 100)}¢, índice ${e.score}. ${e.result === "pending" ? "Aguardando resultado." : e.result === "won" ? "Ganhou." : e.result === "lost" ? "Perdeu." : "Anulada."}`,
      link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: e.match_id } },
    });
  }
  const run = runs.data?.[0];
  if (run) {
    const startedAt = Date.parse(run.run_started_at);
    if (now - startedAt > 20 * 60_000) items.push({
      key: `coleta:atraso:${Math.floor(startedAt / 600_000)}`, kind: "coleta", at: now, priority: 1,
      title: "Coleta de carteiras atrasada", detail: `A última rodada começou há ${Math.round((now - startedAt) / 60_000)} min (o esperado é a cada 5 min).`,
      link: { to: "/pro-terminal/settings" },
    });
    else if ((runs.data ?? []).slice(0, 3).every((r: any) => Number(r.error_count) > 0 && !Number(r.trades_inserted))) items.push({
      key: `coleta:parada:${Math.floor(startedAt / 3_600_000)}`, kind: "coleta", at: startedAt, priority: 1,
      title: "Coleta parada: 3 rodadas seguidas com erro e nada gravado",
      detail: "As telas do Fixers podem estar mostrando dados antigos. Veja Ajustes › Terminal e coleta.",
      link: { to: "/pro-terminal/settings" },
    });
    else if (Number(run.error_count) > 0) items.push({
      key: `coleta:erro:${run.run_started_at}`, kind: "coleta", at: startedAt, priority: 2,
      title: "A última rodada de coleta teve erros", detail: `${run.error_count} erro(s) na rodada; detalhes em Ajustes › Terminal e coleta.`,
      link: { to: "/pro-terminal/settings" },
    });
  }
  const read = new Set((reads.data ?? []).map((r: any) => r.alert_key as string));
  const seen = new Set<string>();
  const list = items.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
    .map((i) => ({ ...i, read: read.has(i.key) }))
    .sort((a, b) => Number(a.read) - Number(b.read) || a.priority - b.priority || b.at - a.at);
  return { items: list, unread: list.filter((i) => !i.read).length, gaps, hours };
}

export async function markAlertsRead(db: Db, userId: string, keys: string[]) {
  const rows = [...new Set(keys)].filter((k) => k.length > 0 && k.length <= 200).slice(0, 500).map((alert_key) => ({ user_id: userId, alert_key }));
  if (!rows.length) return { marked: 0 };
  const { error } = await db.from("alert_reads").upsert(rows, { onConflict: "user_id,alert_key", ignoreDuplicates: true });
  if (error) throw new Error("Não foi possível marcar como lido.");
  return { marked: rows.length };
}
