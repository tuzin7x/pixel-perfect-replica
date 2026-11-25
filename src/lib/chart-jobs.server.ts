/**
 * Bot picks on Telegram (owner 2026-11-25): "manda a imagem e a informação ao mesmo tempo", "botão de BETAR e o time, e
 * já ir pro Polymarket", "tem que falar durante a partida, em tempo real". The site builds the SVG card of each bot
 * pick (at the pick, and again with the result once the match is finished); the owner's Stockholm server
 * (services/charts) turns it into a PNG and posts it back; the site sends ONE message per chat: the photo, the short text
 * as caption and a "BETAR <team> @ odd" button to the Polymarket event. While the match is live, a short message at the
 * start and at the end of every map (GRID score via Polymarket, R52) with the current odd. The Telegram token never
 * leaves the site; each chat gets each message once (`alert_deliveries`). Display / alerting only; paper picks only.
 */
type Db = any;
type Side = "A" | "B";
const JOB = /^grafico:(palpite|relatorio):([0-9a-f-]{36})$/;
const TEST_JOB = /^grafico:teste:([0-9a-f-]{36})-\d+$/;
const TEST_KEY = "chart-test-v1";
const MATCH_SEL = "id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name)";
const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const names = (m: any) => ({ a: String(m?.team1?.name ?? "Time 1"), b: String(m?.team2?.name ?? "Time 2") });

async function sent(db: Db, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const { data } = await db.from("alert_deliveries").select("alert_key").eq("channel", "telegram").in("alert_key", keys);
  return new Set((data ?? []).map((d: any) => d.alert_key as string));
}

/** The Polymarket event of a market (link of the BETAR button, GRID event id) and its current prices; cached 30 s. */
export async function marketInfo(conditionId: string): Promise<{ url: string; eventId: string | null; outcomes: string[]; prices: number[] } | null> {
  if (!/^0x[0-9a-f]{64}$/i.test(conditionId)) return null;
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`pm-market-info-v1:${conditionId}`, { ttlMs: 30_000, staleMs: 10 * 60_000, memoryOnly: true }, async () => {
    const res = await fetch(`https://gamma-api.polymarket.com/markets?condition_ids=${conditionId}`, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const m = (await res.json())?.[0];
    if (!m) return null;
    const ev = Array.isArray(m.events) ? m.events[0] : null;
    const parse = (v: unknown) => { try { return Array.isArray(v) ? v : JSON.parse(String(v ?? "[]")); } catch { return []; } };
    const slug = String(ev?.slug ?? m.slug ?? "");
    return { url: slug ? `https://polymarket.com/event/${slug}` : "https://polymarket.com", eventId: ev?.id ? String(ev.id) : null,
      outcomes: parse(m.outcomes).map(String), prices: parse(m.outcomePrices).map(Number) };
  }).catch(() => null);
}

/** Current price (0-1) of a team in the market, by outcome name. */
export function priceOf(info: { outcomes: string[]; prices: number[] } | null, team: string): number | null {
  if (!info) return null;
  const i = info.outcomes.findIndex((o) => norm(o) === norm(team) || norm(o).includes(norm(team)) || norm(team).includes(norm(o)));
  const p = i >= 0 ? info.prices[i] : undefined;
  return p !== undefined && p > 0 && p < 1 ? p : null;
}

interface LiveState { started: boolean; finished: boolean; map: number | null; series: [number, number];
  maps: { seq: number; a: number; b: number; finished: boolean }[] }
/** Live state of the series (GRID via Polymarket, R52), in our team order; null without coverage. */
export async function liveState(eventId: string | null, teamA: string, teamB: string): Promise<LiveState | null> {
  if (!eventId) return null;
  const { gridSeriesIdOf, gridSeriesState } = await import("./grid-live.server");
  const { sideOf } = await import("./engine/grid-score");
  const sid = await gridSeriesIdOf(eventId);
  const st = sid ? await gridSeriesState(sid) : null;
  if (!st) return null;
  const pair = (teams: { name: string; score: number }[]): [number, number] => {
    const out: [number, number] = [0, 0];
    teams.forEach((t, k) => { const s = sideOf(t.name, teamA, teamB) ?? k; if (s === 0 || s === 1) out[s] = Number(t.score) || 0; });
    return out;
  };
  const maps = st.games.filter((g) => g.started).map((g) => { const [a, b] = pair(g.teams); return { seq: g.sequenceNumber, a, b, finished: g.finished }; });
  const cur = maps.filter((g) => !g.finished).at(-1) ?? null;
  return { started: st.started, finished: st.finished, map: cur?.seq ?? (maps.at(-1)?.seq ?? null), series: pair(st.teams), maps };
}
const liveLabel = (s: LiveState | null) => (!s ? null : s.finished ? "ENCERRADO" : s.started ? `AO VIVO${s.map ? ` · MAPA ${s.map}` : ""} · ${s.series[0]}–${s.series[1]}` : "ANTES DO JOGO");
const liveShort = (s: LiveState | null) => (s && s.started && !s.finished ? `mapa ${s.map ?? "?"} · série ${s.series[0]}–${s.series[1]}` : null);

const button = (text: string, url: string) => JSON.stringify({ inline_keyboard: [[{ text, url }]] });

async function tgSendPhoto(token: string, chat: string, png: Uint8Array, caption: string, markup: string | null): Promise<{ ok: boolean; detail: string }> {
  const form = new FormData();
  form.append("chat_id", chat);
  form.append("caption", caption.slice(0, 1024));
  if (markup) form.append("reply_markup", markup);
  form.append("photo", new Blob([png.slice().buffer as ArrayBuffer], { type: "image/png" }), "7x.png");
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: "POST", body: form, signal: AbortSignal.timeout(15_000) });
    return { ok: res.ok, detail: res.ok ? "" : `HTTP ${res.status}` };
  } catch (e) { return { ok: false, detail: e instanceof Error ? e.message.slice(0, 120) : "erro" }; }
}

export async function tgSendText(token: string, chat: string, text: string, markup: string | null): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true, ...(markup ? { reply_markup: JSON.parse(markup) } : {}) }),
    });
    return { ok: res.ok, detail: res.ok ? "" : `HTTP ${res.status}` };
  } catch (e) { return { ok: false, detail: e instanceof Error ? e.message.slice(0, 120) : "erro" }; }
}

/** Caption + BETAR button of a pick (also the text fallback when the image does not come). */
export async function pickMessage(p: any, m: any): Promise<{ text: string; markup: string | null }> {
  const { botPickText } = await import("./engine/fix-bot");
  const { a, b } = names(m);
  const info = await marketInfo(String(p.condition_id ?? ""));
  const live = await liveState(info?.eventId ?? null, a, b).catch(() => null);
  const t = botPickText(`${a} x ${b}`, { team: String(p.team), price: Number(p.price), stakeUsd: Number(p.stake_usd), analysis: p.analysis ?? null }, Number(p.score) || 0,
    live?.started && !live.finished ? "live" : String(p.stage ?? "pre"), liveShort(live));
  return { text: `${t.title}\n${t.detail}`, markup: info ? button(`🎯 BETAR ${p.team} @ ${odd(Number(p.price))}`, info.url) : null };
}

/** Caption of the result card. */
/** The bot's moves on a pick (bot-brain-v1). */
async function pickMoves(db: Db, matchId: string): Promise<{ kind: "reforco" | "venda"; usd: number; price: number; shares: number; feeUsd: number; at: number }[]> {
  const { data } = await db.from("bot_moves").select("kind,usd,price,shares,fee_usd,at").eq("match_id", matchId).eq("version", "bot-brain-v1");
  return (data ?? []).map((x: any) => ({ kind: x.kind as "reforco" | "venda", usd: Number(x.usd), price: Number(x.price), shares: Number(x.shares), feeUsd: Number(x.fee_usd) || 0, at: Date.parse(x.at) }));
}

/** The learning line of a settled pick: the weakest of its groups (aprendizado-v1). */
async function learningLine(db: Db, p: any, m: any): Promise<string | null> {
  const { readBotLearning } = await import("./daily-report.server");
  const { groupsOf, groupLine } = await import("./engine/bot-learning");
  const groups = await readBotLearning(db);
  const who: { kind?: string }[] | null = Array.isArray(p.analysis?.who) ? p.analysis.who : null;
  const keys = new Set(groupsOf({ price: Number(p.price), stage: String(p.stage), tier: m?.tournament?.tier ?? p.analysis?.tier ?? null,
    elite: who ? who.some((w) => w.kind === "elite") : null, nova: who ? who.some((w) => w.kind === "nova") : null }).map((g) => g.key));
  const mine = groups.filter((g) => keys.has(g.key)).sort((a, b) => a.roi - b.roi)[0];
  return mine ? `Aprendizado: ${groupLine(mine)}` : null;
}

async function resultMessage(db: Db, p: any, m: any): Promise<{ text: string; markup: string | null }> {
  const { botProfit } = await import("./engine/fix-bot");
  const { a, b } = names(m);
  const side = p.side as Side;
  const winner: Side | null = m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null;
  const moves = await pickMoves(db, m?.id ?? p.match_id);
  const profit = botProfit({ side, price: Number(p.price), stakeUsd: Number(p.stake_usd), feeUsd: Number(p.fee_usd) || 0, winner, finished: true, moves }) ?? 0;
  const won = moves.some((x) => x.kind === "venda") ? profit > 0 : winner === side;
  const pct = Math.round((profit / Number(p.stake_usd)) * 100);
  const score = m.team1_score != null && m.team2_score != null ? ` · ${m.team1_score}–${m.team2_score}` : "";
  const info = await marketInfo(String(p.condition_id ?? ""));
  return {
    text: `${won ? "✅ GANHOU" : "❌ PERDEU"} ${profit >= 0 ? "+" : "−"}${usd(Math.abs(profit))} (${pct >= 0 ? "+" : ""}${pct}%)\n${p.team} @ ${odd(Number(p.price))}${score}\n${a} x ${b}${await learningLine(db, p, m).then((l) => (l ? `\n\n📚 ${l}` : ""), () => "")}`,
    markup: info ? button("Ver na Polymarket", info.url) : null,
  };
}

/** Up to 3 cards waiting for an image: picks of the last 3 h, results of picks whose match finished (48 h), a test. */
export async function pendingChartJobs(db: Db, now = Date.now()): Promise<{ key: string; svg: string }[]> {
  const { FIX_BOT } = await import("./engine/fix-bot");
  const { data: picks, error } = await db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis,condition_id,score,stage")
    .eq("version", FIX_BOT.version).gte("entered_at", new Date(now - 48 * 3_600_000).toISOString()).order("entered_at", { ascending: false }).limit(200);
  if (error) throw new Error("fix_paper_entries: " + error.message);
  const ids = [...new Set((picks ?? []).map((p: any) => p.match_id as string))];
  const { data: ms } = ids.length ? await db.from("matches").select(MATCH_SEL).in("id", ids) : { data: [] };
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
  const footer = await footerLine(db, now);
  const out: { key: string; svg: string }[] = [];
  const test = await testJob(db, now, footer).catch(() => null);
  if (test) out.push(test);
  for (const w of todo) {
    const svg = await cardSvg(db, w.kind, w.pick, w.match, footer, now).catch(() => null);
    if (svg) out.push({ key: w.key, svg });
  }
  return out;
}

async function footerLine(db: Db, now: number): Promise<string> {
  const { readBotPicks } = await import("./daily-report.server");
  const r = await readBotPicks(db, now - 86_400_000, now).catch(() => null);
  const d30 = r?.d30;
  return d30?.settled
    ? `Bot · últimos 30 dias: ${d30.won}/${d30.settled} (${Math.round((d30.won / d30.settled) * 100)}%) · ROI ${d30.roi === null ? "—" : (d30.roi >= 0 ? "+" : "") + Math.round(d30.roi * 100) + "%"} · unidade US$ 100`
    : "Bot 7x · unidade US$ 100 · o placar de 30 dias aparece com os primeiros resultados";
}

async function cardSvg(db: Db, kind: "palpite" | "relatorio", p: any, m: any, footer: string, now: number): Promise<string | null> {
  const { loadIntegrityInput } = await import("./integrity-monitor.server");
  const { oddsLine, seriesPriceAt, botProfit, whoEntered, outcomeWhy } = await import("./engine/fix-bot");
  const { chartCardSvg, hourlyBars } = await import("./engine/chart-card");
  const { readEliteList } = await import("./elite-wallets.server");
  const elite = new Map<string, string | null>((await readEliteList(db).catch(() => [])).map((e: any) => [e.address, e.username || e.note || null]));
  const loaded = await loadIntegrityInput(db, m.id, now);
  if (!loaded) return null;
  const input = loaded.input;
  const side = p.side as Side;
  const { a, b } = names(m);
  const alertMs = Date.parse(p.entered_at);
  const endMs = kind === "palpite" ? Math.max(alertMs, now) : Math.min(now, Math.max(input.kickoffMs + 3_600_000, ...input.trades.map((t) => t.ts)));
  const from = Math.min(alertMs, input.kickoffMs) - 8 * 3_600_000;
  const lineA = oddsLine(input, endMs, from);
  const trades = input.trades.filter((t) => t.price > 0.02 && t.price < 0.98).map((t) => ({ ts: t.ts, usd: t.size * t.price }));
  const winner: Side | null = m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null;
  const price = Number(p.price);
  const moves = await pickMoves(db, m.id);
  const profit = kind === "relatorio" ? botProfit({ side, price, stakeUsd: Number(p.stake_usd), feeUsd: Number(p.fee_usd) || 0, winner, finished: true, moves }) : null;
  const info = kind === "palpite" ? await marketInfo(String(p.condition_id ?? "")) : null;
  const live = kind === "palpite" ? await liveState(info?.eventId ?? null, a, b).catch(() => null) : null;
  const an = p.analysis ?? {};
  return chartCardSvg({
    kind: kind === "palpite" ? "palpite" : "resultado", teamA: a, teamB: b, side,
    subtitle: [m.tournament?.name, m.format ? String(m.format).toUpperCase() : null].filter(Boolean).join(" · ") || null,
    status: kind === "relatorio" ? "ENCERRADO" : liveLabel(live) ?? (input.kickoffMs <= now ? "AO VIVO" : "ANTES DO JOGO"),
    line: lineA.map((q) => ({ t: q.t, p: side === "A" ? q.p : 1 - q.p })),
    bars: hourlyBars(trades, from, endMs),
    alertMs, kickoffMs: input.kickoffMs, endMs, entryPrice: price,
    priceBefore: an.priceBefore ?? null,
    priceStart: input.kickoffMs <= now ? seriesPriceAt(input, side, input.kickoffMs) : null,
    money6h: { total: Number(an.money6h?.total) || 0, wallets: Number(an.money6h?.wallets) || 0, sideShare: an.money6h?.sideShare ?? null },
    stakeUsd: Number(p.stake_usd),
    result: profit === null ? null : { won: moves.some((x) => x.kind === "venda") ? profit > 0 : winner === side, profit, score: m.team1_score != null && m.team2_score != null ? `${m.team1_score}–${m.team2_score}` : null },
    footer,
    who: whoEntered(input, side, alertMs, elite),
    why: profit === null ? [] : [...outcomeWhy(input, side, alertMs, endMs, winner === side).slice(0, 2), ...(await learningLine(db, p, m).then((l) => (l ? [l] : []), () => []))],
  });
}

/** The PNG came back from the server: one message per chat (photo + short caption + button), once per chat. */
export async function deliverChart(db: Db, key: string, png: Uint8Array): Promise<{ sent: number }> {
  if (png.byteLength < 1000 || png.byteLength > 5_000_000 || png[0] !== 0x89 || png[1] !== 0x50) throw new Error("imagem inválida");
  if (TEST_JOB.test(key)) return deliverTest(db, key, png);
  const mm = JOB.exec(key);
  if (!mm) throw new Error("chave inválida");
  const kind = mm[1] as "palpite" | "relatorio";
  const matchId = mm[2]!;
  const { FIX_BOT } = await import("./engine/fix-bot");
  const { data: picks } = await db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis,condition_id,score,stage")
    .eq("match_id", matchId).eq("version", FIX_BOT.version).limit(1);
  const p = picks?.[0];
  if (!p) throw new Error("palpite não encontrado");
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { sent: 0 };
  const { data: m } = await db.from("matches").select(MATCH_SEL).eq("id", matchId).maybeSingle();
  const msg = kind === "palpite" ? await pickMessage(p, m) : await resultMessage(db, p, m);
  const { telegramChats, readTgPrefs } = await import("./telegram-bot.server");
  const { wants } = await import("./engine/telegram-menu");
  // The text alert of the same event is marked delivered with the photo, so each chat gets ONE message.
  const textKey = kind === "palpite" ? `palpite:${matchId}` : `relatorio:${matchId}`;
  const now = Date.now();
  const chats = await telegramChats(db);
  const keyOf = (k: string, chat: string) => (chat === owner ? k : `${k}#${chat}`);
  const done = await sent(db, chats.map((c) => keyOf(key, c)));
  const textDone = await sent(db, chats.map((c) => keyOf(textKey, c)));
  let n = 0;
  for (const chat of chats) {
    if (done.has(keyOf(key, chat))) continue;
    const prefs = await readTgPrefs(db, chat).catch(() => null);
    if (prefs && !wants(prefs, { kind: kind === "palpite" ? "entrada" : "relatorio", key: textKey, priority: kind === "palpite" ? 1 : 2 }, now)) {
      await db.from("alert_deliveries").insert({ alert_key: keyOf(key, chat), channel: "telegram", ok: false, detail: "preferência" });
      continue;
    }
    // A chat that already got the text fallback (image came late) gets no duplicate.
    if (textDone.has(keyOf(textKey, chat))) {
      await db.from("alert_deliveries").insert({ alert_key: keyOf(key, chat), channel: "telegram", ok: false, detail: "texto já enviado" });
      continue;
    }
    const r = await tgSendPhoto(token, chat, png, msg.text, msg.markup);
    await db.from("alert_deliveries").insert({ alert_key: keyOf(key, chat), channel: "telegram", ok: r.ok, detail: r.detail });
    if (r.ok) { n++; await db.from("alert_deliveries").insert({ alert_key: keyOf(textKey, chat), channel: "telegram", ok: true, detail: "com a imagem" }); }
  }
  return { sent: n };
}

/**
 * Live updates of the bot picks (owner 2026-11-25, "falar durante a partida em tempo real"): when the series starts and
 * when each map ends (GRID score via Polymarket), one short message with the score and the chosen side's odd now; without
 * GRID, when the official map score changes. Runs from the 1-minute job; each update once per chat.
 */
export async function sendLiveBotUpdates(db: Db, now = Date.now()): Promise<{ sent: number }> {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { sent: 0 };
  const { FIX_BOT } = await import("./engine/fix-bot");
  const { data: picks } = await db.from("fix_paper_entries").select("match_id,side,team,price,condition_id")
    .eq("version", FIX_BOT.version).gte("entered_at", new Date(now - 12 * 3_600_000).toISOString()).limit(50);
  if (!picks?.length) return { sent: 0 };
  const { data: ms } = await db.from("matches").select(MATCH_SEL).in("id", picks.map((p: any) => p.match_id)).eq("status", "live");
  if (!ms?.length) return { sent: 0 };
  const { telegramChats, readTgPrefs } = await import("./telegram-bot.server");
  const { wants } = await import("./engine/telegram-menu");
  const chats = await telegramChats(db);
  const keyOf = (k: string, chat: string) => (chat === owner ? k : `${k}#${chat}`);
  let n = 0;
  for (const m of ms) {
    const p = picks.find((x: any) => x.match_id === m.id);
    if (!p) continue;
    const { a, b } = names(m);
    const info = await marketInfo(String(p.condition_id ?? ""));
    const live = await liveState(info?.eventId ?? null, a, b).catch(() => null);
    const team = String(p.team);
    const cur = priceOf(info, team);
    const pickLine = `🎯 ${team} @ ${odd(Number(p.price))}${cur ? ` · agora ${odd(cur)}` : ""}`;
    // Events, newest last; only the newest unsent one is announced (older ones are marked, not repeated).
    const events: { key: string; text: string }[] = [];
    if (live) {
      if (live.started) events.push({ key: `aovivo:${m.id}:inicio`, text: `📡 COMEÇOU · ${a} x ${b}\nMapa 1 em andamento\n${pickLine}` });
      for (const g of live.maps.filter((x) => x.finished)) {
        const mapWinner = g.a > g.b ? a : b;
        const after = live.maps.filter((x) => x.finished && x.seq <= g.seq).reduce((s, x) => [s[0]! + (x.a > x.b ? 1 : 0), s[1]! + (x.b > x.a ? 1 : 0)], [0, 0]);
        events.push({ key: `aovivo:${m.id}:mapa${g.seq}`, text: `📡 MAPA ${g.seq} · ${mapWinner} venceu ${Math.max(g.a, g.b)}–${Math.min(g.a, g.b)}\n${a} ${after[0]}–${after[1]} ${b} na série\n${pickLine}` });
      }
    } else if (m.team1_score != null && m.team2_score != null) {
      events.push({ key: `aovivo:${m.id}:placar:${m.team1_score}-${m.team2_score}`, text: `📡 AO VIVO · ${a} ${m.team1_score}–${m.team2_score} ${b}\n${pickLine}` });
    }
    if (!events.length) continue;
    const markup = info ? button("Abrir na Polymarket", info.url) : null;
    for (const chat of chats) {
      const done = await sent(db, events.map((e) => keyOf(e.key, chat)));
      const fresh = events.filter((e) => !done.has(keyOf(e.key, chat)));
      if (!fresh.length) continue;
      const prefs = await readTgPrefs(db, chat).catch(() => null);
      const want = !prefs || wants(prefs, { kind: "entrada", key: `palpite:${m.id}`, priority: 1 }, now);
      for (const e of fresh.slice(0, -1)) await db.from("alert_deliveries").insert({ alert_key: keyOf(e.key, chat), channel: "telegram", ok: false, detail: "substituído" });
      const last = fresh[fresh.length - 1]!;
      const r = want ? await tgSendText(token, chat, last.text, markup) : { ok: false, detail: "preferência" };
      await db.from("alert_deliveries").insert({ alert_key: keyOf(last.key, chat), channel: "telegram", ok: r.ok, detail: r.detail });
      if (r.ok) n++;
    }
  }
  return { sent: n };
}

/**
 * Test of the bot pick (owner 2026-11-25): with the real data of the most suspicious live (or about-to-start) match at
 * odd 1,30+, queues the card the bot would send; the photo + caption + BETAR button go to the owner's chat only, marked
 * TESTE. Nothing goes to the ledger.
 */
export async function sendBotPickTest(db: Db, now = Date.now()): Promise<{ ok: boolean; match?: string; detail: string }> {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner) return { ok: false, detail: "Telegram não configurado." };
  const { listIntegrityMatches, loadIntegrityInput } = await import("./integrity-monitor.server");
  const { fixScore } = await import("./engine/fix-score");
  const { botEntryNow } = await import("./engine/fix-bot");
  const rows = (await listIntegrityMatches(db, now)).filter((r) => r.status === "live" || (r.kickoffMs > now && r.kickoffMs - now < 3 * 3_600_000)).slice(0, 15);
  let best: { row: (typeof rows)[number]; f: ReturnType<typeof fixScore>; e: NonNullable<ReturnType<typeof botEntryNow>> } | null = null;
  for (const row of rows) {
    const loaded = await loadIntegrityInput(db, row.matchId, now).catch(() => null);
    if (!loaded) continue;
    const f = fixScore(loaded.input, now, { tier: row.tier });
    if (!f.side) continue;
    const e = botEntryNow(loaded.input, f.side, now, [...f.reasons].sort((x, y) => y.points - x.points).map((r) => r.text));
    if (e && (!best || f.score > best.f.score)) best = { row, f, e };
  }
  if (!best) return { ok: false, detail: "Nenhum jogo ao vivo ou começando em 3 h com odd 1,30+ e dinheiro suficiente." };
  await db.from("shared_cache").upsert({ key: TEST_KEY, computed_at: new Date(now).toISOString(), payload: {
    matchId: best.row.matchId, side: best.e.side, team: best.e.team, price: best.e.price, stake_usd: best.e.stakeUsd, fee_usd: best.e.feeUsd,
    condition_id: best.e.conditionId, score: best.f.score, stage: best.row.status === "live" ? "live" : "pre",
    entered_at: new Date(now).toISOString(), analysis: best.e.analysis, id: `${best.row.matchId}-${now}` } }, { onConflict: "key" });
  return { ok: true, match: `${best.row.teamA} x ${best.row.teamB}`, detail: "Imagem e texto chegam juntos em até 20 s (servidor de Estocolmo)." };
}

async function testPayload(db: Db): Promise<{ p: any; at: number } | null> {
  const { data } = await db.from("shared_cache").select("payload,computed_at").eq("key", TEST_KEY).maybeSingle();
  return data?.payload ? { p: data.payload, at: Date.parse(data.computed_at) } : null;
}

async function testJob(db: Db, now: number, footer: string): Promise<{ key: string; svg: string } | null> {
  const t = await testPayload(db);
  if (!t || now - t.at > 10 * 60_000) return null;
  const key = `grafico:teste:${t.p.id}`;
  if ((await sent(db, [key])).size) return null;
  const { data: m } = await db.from("matches").select(MATCH_SEL).eq("id", t.p.matchId).maybeSingle();
  if (!m) return null;
  const svg = await cardSvg(db, "palpite", t.p, m, `TESTE · ${footer}`, now).catch(() => null);
  return svg ? { key, svg } : null;
}

/** The test card goes to the owner's chat only, once, with its caption and button. */
async function deliverTest(db: Db, key: string, png: Uint8Array): Promise<{ sent: number }> {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
  const owner = process.env["TELEGRAM_CHAT_ID"]?.trim();
  if (!token || !owner || (await sent(db, [key])).size) return { sent: 0 };
  const t = await testPayload(db);
  if (!t || `grafico:teste:${t.p.id}` !== key) throw new Error("teste vencido");
  const { data: m } = await db.from("matches").select(MATCH_SEL).eq("id", t.p.matchId).maybeSingle();
  const msg = await pickMessage(t.p, m);
  const r = await tgSendPhoto(token, owner, png, `🧪 TESTE (não registrado)\n\n${msg.text}`, msg.markup);
  await db.from("alert_deliveries").insert({ alert_key: key, channel: "telegram", ok: r.ok, detail: r.detail });
  return { sent: r.ok ? 1 : 0 };
}

/**
 * The card of a bot pick for the Resultados page (owner 2026-11-25: "coloca isso na aba de resultados, uma coisa mais
 * top"): the entry card while open (live state, money, who entered), the result card once the official winner is in.
 */
export async function pickCardSvg(db: Db, matchId: string, now = Date.now()): Promise<string | null> {
  const { FIX_BOT } = await import("./engine/fix-bot");
  const [{ data: picks }, { data: m }] = await Promise.all([
    db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis,condition_id,score,stage").eq("match_id", matchId).eq("version", FIX_BOT.version).limit(1),
    db.from("matches").select(MATCH_SEL).eq("id", matchId).maybeSingle(),
  ]);
  const p = picks?.[0];
  if (!p || !m || (p.side !== "A" && p.side !== "B")) return null;
  const done = m.status === "finished" && !!m.winner_team_id;
  return cardSvg(db, done ? "relatorio" : "palpite", p, m, await footerLine(db, now), now);
}

/**
 * Everything the interactive pick panel of Resultados needs (owner 2026-11-25: "algo em que eu possa mexer no gráfico,
 * saber como o bot pensou, mexer nas estatísticas"): the pick and its moves, the match state, the chosen side's odds
 * line with the money per hour, who entered, the money by phase, the why once finished and the bot's chat.
 */
export async function pickDetail(db: Db, matchId: string, now = Date.now()) {
  const { FIX_BOT, oddsLine, matchPhases, whoEntered, outcomeWhy, botProfit } = await import("./engine/fix-bot");
  const { BRAIN } = await import("./engine/bot-brain");
  const { loadIntegrityInput } = await import("./integrity-monitor.server");
  const { readEliteList } = await import("./elite-wallets.server");
  const [{ data: picks }, { data: m }, { data: chat }] = await Promise.all([
    db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,analysis,condition_id,score,stage").eq("match_id", matchId).eq("version", FIX_BOT.version).limit(1),
    db.from("matches").select(MATCH_SEL).eq("id", matchId).maybeSingle(),
    db.from("bot_chat").select("key,kind,action,text,state,at").eq("match_id", matchId).eq("version", BRAIN.version).order("at", { ascending: true }).limit(300),
  ]);
  const p = picks?.[0];
  if (!p || !m || (p.side !== "A" && p.side !== "B")) return null;
  const side = p.side as Side;
  const { a, b } = names(m);
  const loaded = await loadIntegrityInput(db, matchId, now).catch(() => null);
  const moves = await pickMoves(db, matchId);
  const winner: Side | null = m.status === "finished" && m.winner_team_id ? (m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null) : null;
  const alertMs = Date.parse(p.entered_at);
  const info = await marketInfo(String(p.condition_id ?? ""));
  const live = m.status === "live" ? await liveState(info?.eventId ?? null, a, b).catch(() => null) : null;
  let chart: { line: { t: number; p: number }[]; bars: { t: number; usd: number }[]; kickoffMs: number; endMs: number } | null = null;
  let phases: ReturnType<typeof matchPhases> = [];
  let who: ReturnType<typeof whoEntered> = [];
  let why: string[] = [];
  if (loaded) {
    const input = loaded.input;
    const endMs = winner ? Math.min(now, Math.max(input.kickoffMs + 3_600_000, ...input.trades.map((t) => t.ts))) : now;
    const from = Math.min(alertMs, input.kickoffMs) - 12 * 3_600_000;
    const { hourlyBars } = await import("./engine/chart-card");
    const lineA = oddsLine(input, endMs, from);
    chart = { line: lineA.map((q) => ({ t: q.t, p: side === "A" ? q.p : 1 - q.p })),
      bars: hourlyBars(input.trades.filter((t) => t.price > 0.02 && t.price < 0.98).map((t) => ({ ts: t.ts, usd: t.size * t.price })), from, endMs, 30 * 60_000),
      kickoffMs: input.kickoffMs, endMs };
    phases = matchPhases(input, alertMs, endMs);
    const elite = new Map<string, string | null>((await readEliteList(db).catch(() => [])).map((e: any) => [e.address, e.username || e.note || null]));
    who = whoEntered(input, side, alertMs, elite, 8);
    if (winner) why = outcomeWhy(input, side, alertMs, endMs, winner === side);
  }
  const profit = botProfit({ side, price: Number(p.price), stakeUsd: Number(p.stake_usd), feeUsd: Number(p.fee_usd) || 0, winner, finished: m.status === "finished", moves });
  const chartEnd = chart?.endMs ?? null;
  return {
    matchId, teamA: a, teamB: b, side, team: String(p.team), tournament: m.tournament?.name ?? null, format: m.format ?? null,
    status: m.status as string, winner, score: m.team1_score != null && m.team2_score != null ? [Number(m.team1_score), Number(m.team2_score)] as [number, number] : null,
    live: live ? { map: live.map, series: live.series, rounds: (() => { const c = live.maps.find((x) => !x.finished && x.seq === live.map); return c ? [c.a, c.b] as [number, number] : null; })() } : null,
    url: info?.url ?? null, nowPrice: priceOf(info, String(p.team)),
    entry: { at: alertMs, price: Number(p.price), stakeUsd: Number(p.stake_usd), score: Number(p.score) || 0, stage: String(p.stage), analysis: p.analysis ?? null },
    moves, profit, chart, phases, who, why,
    chat: await (async () => {
      type Row = { key: string; kind: string; action: string | null; text: string; state: string | null; at: number };
      const rows = (await import("./engine/bot-brain")).finishedChat<Row>((chat ?? []).map((c: any) => ({ key: c.key as string, kind: c.kind, action: c.action, text: c.text as string, state: c.state, at: Date.parse(c.at) })), m.status === "finished");
      // The closing line is always shown once the series ended, even before the bot's minute job writes it.
      if (m.status !== "finished" || !winner || profit === null || rows.some((r) => r.key === "fim") || moves.some((x) => x.kind === "venda")) return rows;
      const staked = Number(p.stake_usd) + moves.filter((x) => x.kind === "reforco").reduce((t, x) => t + x.usd, 0);
      const won = winner === side;
      const sc = m.team1_score != null && m.team2_score != null ? ` ${m.team1_score}–${m.team2_score}` : "";
      const at = Math.max(chartEnd ?? 0, ...rows.map((r) => r.at)) + 1;
      return [...rows, { key: "fim", kind: "call", action: won ? "segurar" : "passar", state: `Encerrado${sc ? " ·" + sc : ""}`, at,
        text: `ACABOU: ${winner === "A" ? a : b} venceu a série${sc}. Fechei a posição: ${won ? `recebi ${usd(staked + profit)} pelos ${usd(staked)} apostados, lucro de +${usd(profit)}.` : `perdi os ${usd(staked)} apostados.`}` }];
    })(),
  };
}
