import { FIX_MODEL_VERSION } from "./engine/fix-score";
import { friendlyOrderReason } from "./engine/order-reason";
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

export type AlertKind = "carteira" | "suspeita" | "entrada" | "coleta" | "copytrade" | "relatorio";
export interface AlertItem {
  key: string; kind: AlertKind; at: number; priority: 1 | 2 | 3; title: string; detail: string;
  link: { to: string; params?: Record<string, string> } | null; read: boolean;
  /** Suspicious-wallet events: the facts the on-screen notice shows (time, match, market, team, value, wallet). */
  wallet?: { address: string; match: string; market: string | null; team: string | null; usd: number; kind: string; at: number; ops: number; reasons: string[];
    /** Outcome token the wallet last bought in this match (for the one-click bet on the notice). */
    tokenId?: string | null; outcome?: string | null; matchId?: string | null;
    /** Tournament tier of the match (PandaScore s/a/b/c/d), so the on-screen popup can skip tier S (owner 2026-11-25). */
    tier?: string | null };
}

const RANK: Record<string, number> = { baixa: 0, moderada: 1, alta: 2, extremamente_alta: 3 };
const VERDICT: Record<string, string> = { alta: "Alta suspeita", extremamente_alta: "Suspeita extremamente alta" };
const MOVEMENT: Record<string, string> = {
  "large-buy": "Compra grande", "large-sell": "Venda grande", "accumulated-entry": "Entrada acumulada", "exposure-change": "Mudança de exposição",
  burst: "Rajada de operações", "side-switch": "Troca de lado", correlated: "Operações coordenadas no tempo", "price-move": "Operação com salto de preço",
  large_trade: "Operação grande", repeated_activity: "Atividade repetida", position_change: "Mudança de posição", price_deviation: "Desvio de preço", timing_suspicion: "Timing incomum",
};
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

/** Smart money: an elite wallet entered a match (grouped per match + wallet within 30 min), bell + popup + Telegram. */
export function eliteAlerts(rows: { id: string; match_id: string; wallet: string; username: string | null; pnl: number | string | null; market: string | null; team: string | null; usd: number | string; entered_at: string }[], names: Map<string, string>): Omit<AlertItem, "read">[] {
  const groups = new Map<string, (typeof rows)[]>();
  for (const r of rows) {
    const k = `${r.match_id}|${r.wallet}`;
    const gs = groups.get(k) ?? [];
    const g = gs[gs.length - 1];
    if (g && Date.parse(r.entered_at) - Date.parse(g[0]!.entered_at) <= 30 * 60_000) g.push(r); else gs.push([r]);
    groups.set(k, gs);
  }
  const out: Omit<AlertItem, "read">[] = [];
  for (const gs of groups.values()) for (const g of gs) {
    const first = g[0]!, last = g[g.length - 1]!;
    const total = g.reduce((t, r) => t + Number(r.usd), 0);
    const who = first.username ?? `${first.wallet.slice(0, 6)}…${first.wallet.slice(-4)}`;
    const pnl = first.pnl === null ? null : Number(first.pnl);
    const match = names.get(first.match_id) ?? "Partida";
    out.push({
      key: `elite:${first.id}`, kind: "carteira", at: Date.parse(last.entered_at), priority: 2,
      title: `${match} · Carteira elite entrou${last.team ? ` em ${last.team}` : ""} (${usd(total)})`,
      detail: `${who}${pnl !== null ? `, com ${usd(pnl)} de lucro na Polymarket,` : ""} apostou ${usd(total)}${last.market ? ` · ${last.market}` : ""}. Dinheiro esperto observado; não é recomendação.`,
      link: { to: "/partidas/$matchId", params: { matchId: first.match_id } },
      wallet: { address: first.wallet, match, market: last.market, team: last.team, usd: Math.round(total), kind: "elite", at: Date.parse(last.entered_at), ops: g.length,
        reasons: [who, ...(pnl !== null ? [`lucro ${usd(pnl)}`] : [])] },
    });
  }
  return out;
}

/** Fix index alerts: the first time each match reaches "Suspeita alta", with its main reasons (bell + Telegram). */
export function fixAlerts(rows: { match_id: string; as_of: string; score: number; reasons: unknown }[], names: Map<string, string>): Omit<AlertItem, "read">[] {
  const seen = new Set<string>();
  const out: Omit<AlertItem, "read">[] = [];
  for (const r of rows) {
    if (seen.has(r.match_id)) continue;
    seen.add(r.match_id);
    const reasons = Array.isArray(r.reasons) ? (r.reasons as { text?: string }[]).map((x) => x.text).filter(Boolean).slice(0, 3) : [];
    out.push({
      key: `fix:${r.match_id}:alta`, kind: "suspeita", at: Date.parse(r.as_of), priority: 2,
      title: `${names.get(r.match_id) ?? "Partida"} · Suspeita alta (índice de fix ${r.score} pts)`,
      detail: `${reasons.join(" ")} Índice em teste: indício, não prova.`.trim(),
      link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: r.match_id } },
    });
  }
  return out;
}

/** Bot pick (owner 2026-11-25, `fix-bot-v1`): "bet now" with the why, once per match (bell + Telegram). */
export function botPickAlerts(rows: { match_id: string; team: string; price: number | string; stake_usd: number | string; score: number; stage: string; entered_at: string; analysis: unknown }[],
  names: Map<string, string>, text: typeof import("./engine/fix-bot").botPickText): Omit<AlertItem, "read">[] {
  return rows.map((r) => {
    const t = text(names.get(r.match_id) ?? "Partida", { team: r.team, price: Number(r.price), stakeUsd: Number(r.stake_usd), analysis: (r.analysis as any) ?? null }, r.score, r.stage);
    return { key: `palpite:${r.match_id}`, kind: "entrada" as const, at: Date.parse(r.entered_at), priority: 1 as const, title: t.title, detail: t.detail,
      link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: r.match_id } } };
  });
}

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

/** Score jumps of 15+ points between two recorded checks (cooldown: one per match per hour). */
export const RISE_POINTS = 15;
export function scoreRiseAlerts(rows: { match_id: string; as_of: string; verdict: string; score: number }[], names: Map<string, string>): Omit<AlertItem, "read">[] {
  const out: Omit<AlertItem, "read">[] = [];
  const byMatch = new Map<string, typeof rows>();
  for (const r of rows) byMatch.set(r.match_id, [...(byMatch.get(r.match_id) ?? []), r]);
  for (const [id, list] of byMatch) {
    const sorted = [...list].sort((a, b) => Date.parse(a.as_of) - Date.parse(b.as_of));
    const seen = new Set<number>();
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!, cur = sorted[i]!;
      if (cur.score - prev.score < RISE_POINTS) continue;
      const hour = Math.floor(Date.parse(cur.as_of) / 3_600_000);
      if (seen.has(hour)) continue;
      seen.add(hour);
      out.push({
        key: `subida:${id}:${hour}`, kind: "suspeita", at: Date.parse(cur.as_of), priority: cur.score >= 45 ? 2 : 3,
        title: `${names.get(id) ?? "Partida"} · índice subiu de ${prev.score} para ${cur.score}`,
        detail: "Mudança relevante entre duas verificações gravadas. Abra o relatório para ver o que mudou. Não é prova de manipulação.",
        link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: id } },
      });
    }
  }
  return out;
}

/** Wallet movements of the same wallet in the same match within 30 minutes become one alert (cooldown). */
export interface WalletMove { id: string; wallet: string; walletLabel: string; matchId: string | null; condition: string | null; at: number; usd: number; kind: string; score: number; fresh: boolean }
export function groupWalletMoves(moves: WalletMove[], windowMs = 30 * 60_000): WalletMove[][] {
  const groups: WalletMove[][] = [];
  const open = new Map<string, WalletMove[]>();
  for (const m of [...moves].sort((a, b) => a.at - b.at)) {
    const k = m.wallet + "|" + (m.matchId ?? m.condition ?? "");
    const g = open.get(k);
    if (g && m.at - g[0]!.at <= windowMs) g.push(m);
    else { const ng = [m]; groups.push(ng); open.set(k, ng); }
  }
  return groups;
}

/**
 * The bell (owner 2026-11-24, "tudo em milissegundos"): it runs on every page, so the viewer-independent part is built
 * once and shared 4 s in memory between the staff online, every independent read runs in ONE parallel round, and only
 * the viewer's "read" marks are read per request.
 */
export async function readAlerts(db: Db, userId: string, now = Date.now(), hours = 72, fresh = false) {
  const { sharedCached } = await import("./shared-cache.server");
  const [shared, reads] = await Promise.all([
    fresh ? alertItems(db, now, hours) : sharedCached(`alerts-shared-v2:${hours}`, { ttlMs: 4_000, memoryOnly: true }, () => alertItems(db, Date.now(), hours)),
    import("./db-pages.server").then(({ fetchAllRows }) => fetchAllRows<any>((from, to) => db.from("alert_reads").select("alert_key").eq("user_id", userId).order("alert_key", { ascending: true }).range(from, to))),
  ]);
  const read = new Set((reads.data ?? []).map((r: any) => r.alert_key as string));
  const list = shared.items.map((i) => ({ ...i, read: read.has(i.key) }))
    .sort((a, b) => Number(a.read) - Number(b.read) || a.priority - b.priority || b.at - a.at);
  return { items: list, unread: list.filter((i) => !i.read).length, gaps: shared.gaps, hours };
}

async function alertItems(db: Db, now: number, hours: number): Promise<{ items: Omit<AlertItem, "read">[]; gaps: string[] }> {
  const since = new Date(now - hours * 3_600_000).toISOString();
  const gaps: string[] = [];
  const { readCollectorHeartbeat, COLLECTOR_STALE_MS } = await import("./live-fills.server");
  const { readFinalReports } = await import("./final-report.server");
  const [anom, entries, runs, fixes, elites, finals, pendRes, beat, wevRes, roRes] = await Promise.all([
    db.from("trade_anomalies").select("id,anomaly_type,score,detected_at,details,condition_id,match_id,wallet:wallet_addresses(address,alias,first_observed_at)")
      .gte("detected_at", since).order("detected_at", { ascending: false }).limit(200),
    db.from("integrity_paper_entries").select("id,match_id,team,market_label,price,score,entered_at,result,profit_usd").gte("entered_at", since).limit(200),
    db.from("wallet_sync_runs").select("run_started_at,run_completed_at,error_count,trades_inserted").order("run_started_at", { ascending: false }).limit(5),
    // Fix index v3 (migration 0195): first time a match reaches "Suspeita alta".
    db.from("fix_snapshots").select("match_id,as_of,score,reasons").eq("level", "alta").eq("model_version", FIX_MODEL_VERSION).gte("as_of", since).order("as_of", { ascending: true }).limit(2000),
    // Smart money (migration 0196): entries of elite wallets.
    db.from("elite_entries").select("id,match_id,wallet,username,pnl,market,team,usd,entered_at").gte("entered_at", since).order("entered_at", { ascending: true }).limit(2000),
    readFinalReports(db, now, { hours: Math.min(hours, 24) }).then((r) => ({ ok: true as const, r }), (e) => ({ ok: false as const, e })),
    db.from("account_approvals").select("user_id,email,requested_at").eq("status", "pending").limit(20).then((r: any) => r, () => ({ data: [] })),
    readCollectorHeartbeat(db).catch(() => null),
    import("./db-pages.server").then(({ fetchAllRows }) => fetchAllRows<any>((from, to) => db.from("wallet_match_events").select("id,match_id,wallet,kind,side,team,market,usd,reasons,event_at")
      .gte("detected_at", since).order("detected_at", { ascending: false }).order("id", { ascending: true }).range(from, to))),
    db.from("real_orders").select("id,created_at,status,outcome,amount_cents,limit_price,reason,source")
      .gte("created_at", since).in("status", ["detected", "rejected", "failed", "filled"]).order("created_at", { ascending: false }).limit(50),
  ]);
  const { FIX_BOT, botPickText } = await import("./engine/fix-bot");
  const bots = await db.from("fix_paper_entries").select("match_id,team,price,stake_usd,score,stage,entered_at,analysis").eq("version", FIX_BOT.version).gte("entered_at", since).limit(500);
  if (bots.error) gaps.push(`palpites: ${bots.error.message}`);
  for (const [name, r] of [["carteiras", anom], ["entradas", entries], ["coleta", runs]] as const) if (r.error) gaps.push(`${name}: ${r.error.message}`);
  const wev = wevRes.data ?? [];
  const matchIds = [...new Set([...(elites.data ?? []).map((r: any) => r.match_id), ...(fixes.data ?? []).map((r: any) => r.match_id), ...(entries.data ?? []).map((r: any) => r.match_id), ...(anom.data ?? []).map((r: any) => r.match_id).filter(Boolean), ...wev.map((e: any) => e.match_id), ...(bots.data ?? []).map((r: any) => r.match_id)])];
  const names = new Map<string, string>();
  const tiers = new Map<string, string | null>();
  if (matchIds.length) {
    const { data: ms } = await db.from("matches").select("id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(tier)").in("id", matchIds.slice(0, 400));
    for (const m of ms ?? []) { names.set(m.id, `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}`); tiers.set(m.id, m.tournament?.tier ?? null); }
  }
  const items: Omit<AlertItem, "read">[] = [];
  const moves: WalletMove[] = (anom.data ?? []).map((a: any) => {
    const d = a.details ?? {};
    const address: string = a.wallet?.address ?? "";
    const firstSeen = a.wallet?.first_observed_at ? Date.parse(a.wallet.first_observed_at) : NaN;
    const at = Date.parse(a.detected_at);
    return {
      id: a.id, wallet: address || String(a.id), walletLabel: a.wallet?.alias ?? (address ? address.slice(0, 6) + "…" + address.slice(-4) : "carteira"),
      matchId: a.match_id ?? null, condition: a.condition_id ?? null, at, usd: Number(d.movementUsd ?? d.totalVolume ?? 0) || 0,
      kind: MOVEMENT[String(d.movementKind ?? a.anomaly_type)] ?? "Movimento relevante", score: Number(a.score) || 0,
      fresh: Number.isFinite(firstSeen) && at - firstSeen <= 24 * 3_600_000,
    };
  });
  for (const g of groupWalletMoves(moves)) {
    const first = g[0]!, total = g.reduce((s2, m) => s2 + m.usd, 0), top = Math.max(...g.map((m) => m.score));
    const fresh = g.some((m) => m.fresh);
    const match = first.matchId && names.get(first.matchId) ? names.get(first.matchId) + " · " : "";
    items.push({
      key: `carteira:${first.id}`, kind: "carteira", at: g[g.length - 1]!.at, priority: top >= 80 || (fresh && total >= 5_000) ? 2 : 3,
      title: `${match}${fresh ? "Carteira nova: " : ""}${g.length > 1 ? `${g.length} movimentos somando ${usd(total)}` : `${first.kind}${total ? " de " + usd(total) : ""}`}`,
      detail: `Carteira ${first.walletLabel}${fresh ? ", vista pela primeira vez nas últimas 24 h" : ""}. ${g.length > 1 ? "Agrupados por estarem na mesma partida em até 30 min. " : ""}Operação observada; não indica intenção nem manipulação.`,
      link: first.wallet.startsWith("0x") ? { to: "/pro-terminal/wallets/$address", params: { address: first.wallet } } : null,
    });
  }
  items.push(...fixAlerts(fixes.data ?? [], names));
  items.push(...botPickAlerts(bots.data ?? [], names, botPickText));
  items.push(...eliteAlerts(elites.data ?? [], names));
  // One index everywhere (owner 2026-11-24): the old 3-phase index keeps being recorded (integrity_snapshots) but no
  // longer raises bell/Telegram alerts, which contradicted the fix index shown on the same screens.
  void suspicionAlerts; void scoreRiseAlerts;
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
    else if (Number(run.error_count) === 0 && (runs.data ?? []).slice(1).some((r: any) => Number(r.error_count) > 0)) items.push({
      key: `coleta:normal:${run.run_started_at}`, kind: "coleta", at: startedAt, priority: 3,
      title: "Coleta voltou ao normal", detail: "A última rodada terminou sem erros depois de rodadas com falha.",
      link: { to: "/pro-terminal/settings" },
    });
    else if (Number(run.error_count) > 0) items.push({
      key: `coleta:erro:${run.run_started_at}`, kind: "coleta", at: startedAt, priority: 2,
      title: "A última rodada de coleta teve erros", detail: `${run.error_count} erro(s) na rodada; detalhes em Ajustes › Terminal e coleta.`,
      link: { to: "/pro-terminal/settings" },
    });
  }
  // Final report of each ended match (owner 2026-11-24): once, when the series ends; Telegram for Suspeita and up.
  if (finals.ok) {
    for (const { report, at } of finals.r) items.push({
      key: `relatorio:${report.matchId}`, kind: "relatorio", at, priority: report.priority,
      title: report.title, detail: [report.headline, ...report.lines].join("\n"),
      link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: report.matchId } },
    });
  } else gaps.push("relatórios: " + (finals.e instanceof Error ? finals.e.message : "erro"));
  // Closed site (owner 2026-11-24): every sign-up waiting for approval is an urgent notice.
  {
    for (const r of (pendRes as any).data ?? []) items.push({
      key: `aprovacao:${r.user_id}`, kind: "coleta", at: Date.parse(r.requested_at), priority: 1,
      title: "Cadastro novo aguardando aprovação", detail: `${r.email ?? "conta nova"} criou conta e só entra no site depois que você aprovar em Administração › Aprovações.`,
      link: { to: "/admin" },
    });
  }
  // Real-time collector down (owner 2026-11-24): no heartbeat for 5+ min. One alert per outage (keyed by the last beat).
  if (beat !== null && now - beat > COLLECTOR_STALE_MS) items.push({
    key: `coletor:parado:${beat}`, kind: "coleta", at: now, priority: 1,
    title: "Coletor em tempo real parado",
    detail: `O servidor do coletor não fala com o site há ${Math.round((now - beat) / 60_000)} min. As apostas chegam pela API da Polymarket, com uns 4 min de atraso, até ele voltar. Veja o guia do coletor (reiniciar no servidor: systemctl restart 7x-live).`,
    link: { to: "/pro-terminal/settings" },
  });
  // Suspicious wallets entering, adding to, leaving or switching side in a match (wallet_match_events, 0191).
  const KIND_TXT: Record<string, string> = { entrou: "entrou", aumentou: "aumentou a aposta", saiu: "saiu", trocou_de_lado: "trocou de lado" };
  // Group per match + wallet within 30 min, so a burst of fills is one notification.
  const groups: any[][] = [];
  for (const e of [...(wev ?? [])].sort((a: any, b: any) => Date.parse(a.event_at) - Date.parse(b.event_at))) {
    const g = groups.find((x) => x[0].match_id === e.match_id && x[0].wallet === e.wallet && Date.parse(e.event_at) - Date.parse(x[0].event_at) <= 30 * 60_000);
    if (g) g.push(e); else groups.push([e]);
  }
  const RANKK: Record<string, number> = { trocou_de_lado: 0, saiu: 1, entrou: 2, aumentou: 3 };
  for (const g of groups) {
    const first = g[0], last = g[g.length - 1];
    const top = [...g].sort((a, b) => (RANKK[a.kind] ?? 9) - (RANKK[b.kind] ?? 9))[0];
    const marked = (last.reasons ?? []).some((r: string) => r === "marcada" || r === "seguida");
    const total = g.reduce((s: number, x: any) => s + Number(x.usd), 0);
    const kinds = [...new Set(g.map((x: any) => KIND_TXT[x.kind] ?? x.kind))].join(", ");
    items.push({
      // Keyed by the newest event of the group: stable when older events leave the 200-row window (they used to
      // re-key the group and pop an old notice again), new only when the wallet really moved again.
      key: `wme:${last.id}`, kind: "carteira", at: Date.parse(last.event_at), priority: marked ? 1 : 2,
      title: `${names.get(first.match_id) ?? "Partida"} · carteira suspeita ${KIND_TXT[top.kind] ?? top.kind}${top.kind === "saiu" ? " de" : " em"} ${top.team ?? top.side} (${usd(total)})`,
      detail: `Carteira ${String(first.wallet).slice(0, 6)}…${String(first.wallet).slice(-4)} (${(last.reasons ?? []).join(", ").replace(/_/g, " ")}): ${kinds} em ${g.length} operação(ões); agora em ${last.team ?? last.side}. Operação observada; não prova intenção.`,
      link: { to: "/pro-terminal/integridade/$matchId", params: { matchId: first.match_id } },
      wallet: { address: String(first.wallet), match: names.get(first.match_id) ?? "Partida", market: top.market ?? null, team: top.team ?? null,
        usd: Math.round(total), kind: top.kind, at: Date.parse(last.event_at), ops: g.length, reasons: (last.reasons ?? []) as string[] },
    });
  }
  // Real copies waiting for the owner's approval (automatic server geoblocked) and real orders that failed.
  for (const o of roRes.data ?? []) {
    const v = `US$ ${(Number(o.amount_cents) / 100).toFixed(2)} em ${o.outcome ?? "?"} até ${Math.round(Number(o.limit_price) * 100)}¢`;
    items.push({
      key: `real:${o.id}:${o.status}`, kind: "copytrade", at: Date.parse(o.created_at), priority: o.status === "filled" ? 3 : 1,
      title: o.status === "detected" ? `Cópia aguardando sua aprovação · ${v}` : o.status === "filled" ? `Ordem real executada · ${v}` : `Ordem real ${o.status === "failed" ? "falhou" : "recusada"} · ${v}`,
      detail: o.reason ? friendlyOrderReason(o.reason).text : o.source === "copytrade" ? "Copytrade real." : "Ordem manual.",
      link: { to: "/operacoes" },
    });
  }
  const seen = new Set<string>();
  // One-click bet on the notice (owner 2026-11-24): the token each wallet last BOUGHT in that match.
  try {
    const wi = items.filter((i) => i.wallet && (i.link as any)?.params?.matchId && Date.now() - i.wallet.at < 3_600_000);
    const mids = [...new Set(wi.map((i) => String((i.link as any).params.matchId)))];
    const ws = [...new Set(wi.map((i) => i.wallet!.address.toLowerCase()))];
    if (mids.length && ws.length) {
      const { data: lf } = await db.from("live_fills").select("match_id,wallet,token_id,outcome,received_at").in("match_id", mids.slice(0, 100)).in("wallet", ws.slice(0, 200))
        .eq("side", "BUY").order("received_at", { ascending: false }).limit(2000);
      const last = new Map<string, { token: string; outcome: string | null }>();
      for (const r of lf ?? []) { const k = `${r.match_id}|${r.wallet}`; if (!last.has(k)) last.set(k, { token: String(r.token_id), outcome: r.outcome ?? null }); }
      for (const i of wi) {
        const mid = String((i.link as any).params.matchId);
        const hit = last.get(`${mid}|${i.wallet!.address.toLowerCase()}`);
        i.wallet = { ...i.wallet!, matchId: mid, tokenId: hit?.token ?? null, outcome: hit?.outcome ?? null };
      }
    }
  } catch { /* the notice still shows; only the one-click bet is missing */ }
  for (const i of items) if (i.wallet) { const id = i.wallet.matchId ?? i.link?.params?.matchId; if (id) i.wallet.tier = tiers.get(id) ?? null; }
  return { items: items.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true))), gaps };
}

export async function markAlertsRead(db: Db, userId: string, keys: string[]) {
  const rows = [...new Set(keys)].filter((k) => k.length > 0 && k.length <= 200).slice(0, 500).map((alert_key) => ({ user_id: userId, alert_key }));
  if (!rows.length) return { marked: 0 };
  const { error } = await db.from("alert_reads").upsert(rows, { onConflict: "user_id,alert_key", ignoreDuplicates: true });
  if (error) throw new Error("Não foi possível marcar como lido.");
  return { marked: rows.length };
}

/** Seção 8: measured delays of the last hour (fills) and 6 hours (alerts), plus the collector's last round. */
export async function readLatency(db: Db, now = Date.now()) {
  const { pct } = await import("./engine/latency");
  const [tr, an, run] = await Promise.all([
    db.from("wallet_trades").select("timestamp,received_at,created_at").gte("created_at", new Date(now - 3_600_000).toISOString()).limit(5000),
    db.from("trade_anomalies").select("detected_at,details").gte("detected_at", new Date(now - 6 * 3_600_000).toISOString()).limit(2000),
    db.from("wallet_sync_runs").select("run_started_at,run_completed_at,error_count").order("run_started_at", { ascending: false }).limit(1),
  ]);
  const t = (x: any) => (x ? Date.parse(x) : NaN);
  const rows: any[] = tr.data ?? [];
  const last = run.data?.[0];
  return {
    source: pct(rows.map((r) => t(r.received_at) - t(r.timestamp))),
    collector: pct(rows.map((r) => t(r.created_at) - t(r.received_at))),
    alert: pct((an.data ?? []).map((a: any) => t(a.detected_at) - t(a.details?.lastTradeAt))),
    lastRunAgoMs: last ? now - t(last.run_completed_at ?? last.run_started_at) : null,
    lastRunErrors: last ? Number(last.error_count) || 0 : null,
    readAt: now,
    errors: [tr.error, an.error, run.error].filter(Boolean).map((e: any) => e.message as string),
  };
}

/**
 * External channel (seção 9): Telegram, only when the owner saved TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID as server
 * secrets. Sends urgent/important alerts of the last 2 hours, each at most once (alert_deliveries, migration 0189).
 */
export async function sendTelegramAlerts(db: Db, now = Date.now()) {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { sent: 0, skipped: "sem_credenciais" };
  const { readFlags } = await import("./ops-control.server");
  if (!(await readFlags(db)).alerts) return { sent: 0, skipped: "desligado" };
  const { items } = await readAlerts(db, "00000000-0000-0000-0000-000000000000", now, 2, true);
  // Same filter as the Fixers bell (owner 2026-11-25): elite wallets, matches at "Suspeita alta" and the bot picks, plus
  // the final report of a match where one of them appeared.
  const { bellKind } = await import("./engine/alert-filter");
  // Telegram only for the v10 integrity engine (fix:) and the 7x bot (palpite: + its final report), owner 2026-12-04.
  // Elite wallets stay on the bell only.
  const tgKind = (i: (typeof items)[number]) => { const k = bellKind(i); return k === "partida" || k === "palpite"; };
  const walletItems = items.filter((i) => bellKind(i) === "palpite");
  const matchesWith = new Set(walletItems.map((i) => i.key.slice("palpite:".length)).filter(Boolean) as string[]);
  const eligible = items.filter((i) => tgKind(i) || (i.key.startsWith("relatorio:") && matchesWith.has(i.key.slice("relatorio:".length))));
  if (!eligible.length) return { sent: 0 };
  // Bot picks (owner 2026-11-25, "imagem e informação ao mesmo tempo"): the photo carries the text, so the text alone
  // goes only if the photo did not come in 2 min (pick) or 15 min (final report of a match with a pick).
  const { FIX_BOT } = await import("./engine/fix-bot");
  const relIds = eligible.filter((i) => i.key.startsWith("relatorio:")).map((i) => i.key.slice("relatorio:".length));
  const { data: botRows } = relIds.length ? await db.from("fix_paper_entries").select("match_id").eq("version", FIX_BOT.version).in("match_id", relIds) : { data: [] };
  const botMatches = new Set((botRows ?? []).map((r: any) => r.match_id as string));
  const holding = (i: (typeof eligible)[number]) => (i.key.startsWith("palpite:") && now - i.at < 2 * 60_000)
    || (i.key.startsWith("relatorio:") && botMatches.has(i.key.slice("relatorio:".length)) && now - i.at < 15 * 60_000);
  const ready = eligible.filter((i) => !holding(i));
  if (!ready.length) return { sent: 0 };
  const { pickMessage, tgSendText } = await import("./chart-jobs.server");
  const { readTgPrefs, telegramChats } = await import("./telegram-bot.server");
  const { wants } = await import("./engine/telegram-menu");
  const chats = await telegramChats(db);
  let sent = 0;
  for (const chat of chats) {
    // Each chat has its own menu choices; the owner's chat keeps the original delivery keys.
    const prefs = await readTgPrefs(db, chat).catch(() => null);
    const due = ready.filter((i) => (prefs ? wants(prefs, i, now) : i.priority <= 2));
    if (!due.length) continue;
    const keyOf = (k: string) => (chat === owner ? k : `${k}#${chat}`);
    const { data: done } = await db.from("alert_deliveries").select("alert_key").eq("channel", "telegram").in("alert_key", due.map((i) => keyOf(i.key)));
    const already = new Set((done ?? []).map((d: any) => d.alert_key as string));
    for (const i of due.filter((x) => !already.has(keyOf(x.key))).slice(0, 10)) {
      let r: { ok: boolean; detail: string };
      if (i.key.startsWith("palpite:")) {
        // Fallback without the image: same short text and the BETAR button.
        const mid = i.key.slice("palpite:".length);
        const [{ data: pk }, { data: mt }] = await Promise.all([
          db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis,condition_id,score,stage").eq("match_id", mid).eq("version", FIX_BOT.version).limit(1),
          db.from("matches").select("id,status,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").eq("id", mid).maybeSingle(),
        ]);
        const msg = pk?.[0] ? await pickMessage(pk[0], mt) : { text: `${i.title}\n${i.detail}`, markup: null };
        r = await tgSendText(token, chat, msg.text, msg.markup);
      } else {
        const text = i.key.startsWith("relatorio:") ? `${i.title}\n${i.detail}` : `${i.priority === 1 ? "🚨" : "⚠️"} ${i.title}\n${i.detail}`;
        r = await sendTg(token, chat, text);
      }
      await db.from("alert_deliveries").insert({ alert_key: keyOf(i.key), channel: "telegram", ok: r.ok, detail: r.detail });
      if (r.ok) sent++;
    }
  }
  return { sent };
}

async function sendTg(token: string, chat: string, text: string, markdown = false): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true, ...(markdown ? { parse_mode: "Markdown" } : {}) }),
    });
    return { ok: res.ok, detail: res.ok ? "" : `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message.slice(0, 120) : "erro" };
  }
}

/**
 * Daily report at midnight, Brasília time (owner 2026-11-25): once per chat per day, the summary of the day that just
 * ended (same numbers as Fixers › Resultados do dia, pre-match reading only). Runs from the frequent job; does
 * nothing outside 00:00-00:59 in Brasília.
 */
export async function sendDailyTelegramReport(db: Db, now = Date.now()) {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { sent: 0, skipped: "sem_credenciais" };
  const BRT = -3 * 3_600_000;
  const local = new Date(now + BRT);
  if (local.getUTCHours() !== 0) return { sent: 0, skipped: "fora_do_horario" };
  const dayStartUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 1) - BRT;
  const day = new Date(dayStartUtc + BRT).toISOString().slice(0, 10);
  const { telegramChats } = await import("./telegram-bot.server");
  const chats = await telegramChats(db);
  const keyOf = (chat: string) => (chat === owner ? `diario:${day}` : `diario:${day}#${chat}`);
  const { data: done } = await db.from("alert_deliveries").select("alert_key").eq("channel", "telegram").in("alert_key", chats.map(keyOf));
  const already = new Set((done ?? []).map((d: any) => d.alert_key as string));
  const pending = chats.filter((c) => !already.has(keyOf(c)));
  if (!pending.length) return { sent: 0 };
  const { readDailyReport } = await import("./daily-report.server");
  const { dailyTelegramText } = await import("./engine/daily-report");
  const report = await readDailyReport(db, dayStartUtc, dayStartUtc + 86_400_000);
  const { botScoreLine } = await import("./engine/fix-bot");
  const text = dailyTelegramText(report, day.split("-").reverse().slice(0, 2).join("/"), "https://screenshot-to-story-504.lovable.app/pro-terminal/relatorio",
    [botScoreLine(report.bot.day, "do dia"), botScoreLine(report.bot.d30, "em 30 dias")]);
  let sent = 0;
  for (const chat of pending) {
    const r = await sendTg(token, chat, text);
    await db.from("alert_deliveries").insert({ alert_key: keyOf(chat), channel: "telegram", ok: r.ok, detail: r.detail });
    if (r.ok) sent++;
  }
  return { sent };
}
