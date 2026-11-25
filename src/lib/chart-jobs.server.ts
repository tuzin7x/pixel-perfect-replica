/**
 * Telegram chart images (owner 2026-11-25): the site builds the SVG card of each bot pick (at the pick, and again with
 * the result once the match is finished) and hands it to the owner's Stockholm server (services/charts), which turns it
 * into a PNG and posts it back; the site then sends it with sendPhoto to every linked chat that wants that category.
 * The Telegram token never leaves the site. Each chat gets each card once (`alert_deliveries`, key
 * `grafico:<palpite|relatorio>:<match>[#chat]`). Display / alerting only.
 */
type Db = any;
type Side = "A" | "B";
const JOB = /^grafico:(palpite|relatorio):([0-9a-f-]{36})$/;

async function sent(db: Db, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { data } = await db.from("alert_deliveries").select("alert_key").eq("channel", "telegram").in("alert_key", keys);
  return new Set((data ?? []).map((d: any) => d.alert_key as string));
}

/** Up to 3 cards waiting for an image: picks of the last 3 h, and results of picks whose match finished (48 h). */
export async function pendingChartJobs(db: Db, now = Date.now()): Promise<{ key: string; svg: string }[]> {
  const { FIX_BOT } = await import("./engine/fix-bot");
  const { data: picks, error } = await db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis")
    .eq("version", FIX_BOT.version).gte("entered_at", new Date(now - 48 * 3_600_000).toISOString()).order("entered_at", { ascending: false }).limit(200);
  if (error) throw new Error("fix_paper_entries: " + error.message);
  const ids = [...new Set((picks ?? []).map((p: any) => p.match_id as string))];
  if (!ids.length) return [];
  const { data: ms } = await db.from("matches").select("id,status,format,team1_id,team2_id,team1_score,team2_score,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name)").in("id", ids);
  const byId = new Map<string, any>((ms ?? []).map((m: any) => [m.id, m]));
  const want: { key: string; kind: "palpite" | "relatorio"; pick: any; match: any }[] = [];
  for (const p of picks ?? []) {
    const m = byId.get(p.match_id);
    if (!m || (p.side !== "A" && p.side !== "B")) continue;
    if (now - Date.parse(p.entered_at) <= 3 * 3_600_000) want.push({ key: `grafico:palpite:${p.match_id}`, kind: "palpite", pick: p, match: m });
    if (m.status === "finished" && m.winner_team_id) want.push({ key: `grafico:relatorio:${p.match_id}`, kind: "relatorio", pick: p, match: m });
  }
  const done = await sent(db, want.map((w) => w.key));
  const todo = want.filter((w) => !done.has(w.key)).slice(0, 3);
  if (!todo.length) return [];
  const { readBotPicks } = await import("./daily-report.server");
  const { d30 } = await readBotPicks(db, now - 86_400_000, now);
  const footer = d30.settled
    ? `Últimos 30 dias: ${d30.won}/${d30.settled} (${Math.round((d30.won / d30.settled) * 100)}%) · ROI ${d30.roi === null ? "—" : (d30.roi >= 0 ? "+" : "") + Math.round(d30.roi * 100) + "%"} com unidade de US$ 100 · índice em teste, não é prova de fix`
    : "Primeiros palpites do bot: o placar de 30 dias aparece quando houver resultados · índice em teste, não é prova de fix";
  const out: { key: string; svg: string }[] = [];
  for (const w of todo) {
    const svg = await cardSvg(db, w.kind, w.pick, w.match, footer, now).catch(() => null);
    if (svg) out.push({ key: w.key, svg });
  }
  return out;
}

async function cardSvg(db: Db, kind: "palpite" | "relatorio", p: any, m: any, footer: string, now: number): Promise<string | null> {
  const { loadIntegrityInput } = await import("./integrity-monitor.server");
  const { oddsLine, seriesPriceAt, botProfit } = await import("./engine/fix-bot");
  const { chartCardSvg, hourlyBars } = await import("./engine/chart-card");
  const loaded = await loadIntegrityInput(db, m.id, now);
  if (!loaded) return null;
  const input = loaded.input;
  const side = p.side as Side;
  const alertMs = Date.parse(p.entered_at);
  const endMs = kind === "palpite" ? alertMs + 30 * 60_000 : Math.min(now, Math.max(input.kickoffMs + 3_600_000, ...input.trades.map((t) => t.ts)));
  const from = Math.min(alertMs, input.kickoffMs) - 8 * 3_600_000;
  const lineA = oddsLine(input, kind === "palpite" ? alertMs : endMs, from);
  const live = input.trades.filter((t) => t.price > 0.02 && t.price < 0.98).map((t) => ({ ts: t.ts, usd: t.size * t.price }));
  const winner: Side | null = m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null;
  const price = Number(p.price);
  const profit = kind === "relatorio" ? botProfit({ side, price, stakeUsd: Number(p.stake_usd), feeUsd: Number(p.fee_usd) || 0, winner, finished: true }) : null;
  const a = p.analysis ?? {};
  return chartCardSvg({
    kind: kind === "palpite" ? "palpite" : "resultado",
    match: `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}${m.format ? ` (${String(m.format).toUpperCase()})` : ""}`,
    subtitle: m.tournament?.name ?? null,
    team: String(p.team),
    line: lineA.map((q) => ({ t: q.t, p: side === "A" ? q.p : 1 - q.p })),
    bars: hourlyBars(live, from, endMs),
    alertMs, kickoffMs: input.kickoffMs, endMs,
    entryPrice: price,
    priceBefore: a.priceBefore ?? null,
    priceStart: kind === "relatorio" || input.kickoffMs <= now ? seriesPriceAt(input, side, input.kickoffMs) : null,
    money6h: { total: Number(a.money6h?.total) || 0, wallets: Number(a.money6h?.wallets) || 0, sideShare: a.money6h?.sideShare ?? null },
    stakeUsd: Number(p.stake_usd),
    result: profit === null ? null : { won: winner === side, profit, score: m.team1_score != null && m.team2_score != null ? `${m.team1_score}–${m.team2_score}` : null },
    footer,
  });
}

/** The PNG of one card came back from the server: send it to every linked chat that wants it, once per chat. */
export async function deliverChart(db: Db, key: string, png: Uint8Array): Promise<{ sent: number }> {
  const mm = JOB.exec(key);
  if (!mm) throw new Error("chave inválida");
  if (png.byteLength < 1000 || png.byteLength > 5_000_000 || png[0] !== 0x89 || png[1] !== 0x50) throw new Error("imagem inválida");
  const kind = mm[1] as "palpite" | "relatorio";
  const matchId = mm[2]!;
  const { FIX_BOT } = await import("./engine/fix-bot");
  const { data: pick } = await db.from("fix_paper_entries").select("team").eq("match_id", matchId).eq("version", FIX_BOT.version).limit(1);
  if (!pick?.length) throw new Error("palpite não encontrado");
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { sent: 0 };
  const { telegramChats, readTgPrefs } = await import("./telegram-bot.server");
  const { wants } = await import("./engine/telegram-menu");
  const { data: m } = await db.from("matches").select("team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").eq("id", matchId).maybeSingle();
  const name = `${m?.team1?.name ?? "?"} x ${m?.team2?.name ?? "?"}`;
  const caption = kind === "palpite" ? `🎯 Palpite do bot · ${name} · entrar em ${pick[0].team}` : `📋 Resultado do palpite · ${name}`;
  const alertKey = kind === "palpite" ? `palpite:${matchId}` : `relatorio:${matchId}`;
  const now = Date.now();
  const chats = await telegramChats(db);
  const keyOf = (chat: string) => (chat === owner ? key : `${key}#${chat}`);
  const done = await sent(db, chats.map(keyOf));
  let n = 0;
  for (const chat of chats) {
    if (done.has(keyOf(chat))) continue;
    const prefs = await readTgPrefs(db, chat).catch(() => null);
    if (prefs && !wants(prefs, { kind: kind === "palpite" ? "entrada" : "relatorio", key: alertKey, priority: kind === "palpite" ? 1 : 2 }, now)) {
      // Recorded as skipped, so the card is not rendered again for a chat that does not want it.
      await db.from("alert_deliveries").insert({ alert_key: keyOf(chat), channel: "telegram", ok: false, detail: "preferência" });
      continue;
    }
    const form = new FormData();
    form.append("chat_id", chat);
    form.append("caption", caption);
    form.append("photo", new Blob([png.slice().buffer as ArrayBuffer], { type: "image/png" }), "7x.png");
    let ok = false, detail = "";
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: form, signal: AbortSignal.timeout(15_000) });
      ok = res.ok; detail = res.ok ? "" : `HTTP ${res.status}`;
    } catch (e) { detail = e instanceof Error ? e.message.slice(0, 120) : "erro"; }
    await db.from("alert_deliveries").insert({ alert_key: keyOf(chat), channel: "telegram", ok, detail });
    if (ok) n++;
  }
  return { sent: n };
}
