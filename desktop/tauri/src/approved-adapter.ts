// Converte o snapshot real (RPCs do 7x) nos dados que o design aprovado (design/app7x.html) espera.
// Nada aqui inventa números: campo ausente vira vazio/null e o próprio template mostra "aguardando"/"sem dados".
import { logo as logoUrl, number, obj, rows, str, type Row, type Snapshot } from './data';
import assets from './assets/static.json';

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const ms = (v: unknown) => {
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  const t = Date.parse(text(v));
  return Number.isFinite(t) ? t : 0;
};
const iso = (v: unknown) => { const t = ms(v); return t ? new Date(t).toISOString() : ''; };
const status = (v: unknown) => {
  const s = text(v).toLowerCase();
  if (['live', 'running', 'inprogress', 'in_progress'].includes(s)) return 'live';
  if (['finished', 'ended', 'closed', 'resolved', 'settled'].includes(s)) return 'finished';
  if (['cancelled', 'canceled', 'postponed'].includes(s)) return 'cancelled';
  return 'upcoming';
};

export type Approved = {
  L: Record<string, string>; KEY: Record<string, string>;
  MIND: { gates: Row[]; recent: Row[]; hist: Row[] };
  LIVE: { M: Row[]; R: Record<string, number>; C: Row[]; L: Record<string, string>; now: string };
  ROOM: { R: Row[]; MAP: Record<string, string> };
  FIX: Row[]; RES: Row[]; OPEN: Row[]; BOT0: string | null;
  ELITE: Row[]; SUG: Row[]; SUGAT: string | null; WF: string[]; GAMES: string[][];
  counts: { live: number; upcoming: number };
  NOTES: { t: string; b: string; at: string; read: boolean }[];
};

/** Mercado curto como no design: "Mapa 1 · vencedor" → "Mapa 1", "Handicap de mapas · BIG -1,5" → "Handicap de mapas". */
export function shortMarket(v: unknown) {
  return text(v).split(' · ')[0] || '—';
}

function addLogo(L: Record<string, string>, name: unknown, file: unknown) {
  const n = text(name), url = logoUrl(file);
  if (n && url && !L[n]) L[n] = url;
}

export function adapt(data: Snapshot, detail: Record<string, Row> = {}, now = Date.now(), rooms: Record<string, Row> = {}): Approved {
  const live = rows(data.live), markets = rows(data.markets), mind = rows(data.mind), fix = rows(data.fix);
  const results = rows(data.results), ranks = rows(data.ranks);
  const L: Record<string, string> = { '7X': assets.mark };
  for (const r of [...live, ...markets, ...mind, ...fix, ...results]) { addLogo(L, r.team1 ?? r.teamA, r.logo1); addLogo(L, r.team2 ?? r.teamB, r.logo2); }
  for (const r of ranks) { addLogo(L, r.name, r.logo ?? r.logo_url); }
  const fixIdByPair: Record<string, string> = {};
  for (const r of fix) { const k = [text(r.teamA).toLowerCase(), text(r.teamB).toLowerCase()].sort().join('|'); if (k && text(r.matchId)) fixIdByPair[k] = str(r.matchId, ''); }
  const KEY: Record<string, string> = {};
  for (const k of Object.keys(L)) KEY[k] = k;

  // ---- Ao vivo: quadro do Cito (ao vivo + próximas) + encerradas vindas dos mercados.
  const R: Record<string, number> = {};
  for (const r of ranks) { const p = number(r.rank_position); if (p && text(r.name)) R[text(r.name).toLowerCase()] = p; }
  const seen = new Set<string>();
  const M: Row[] = [];
  const pairKey = (a: string, b: string) => [a.toLowerCase(), b.toLowerCase()].sort().join('|');
  for (const r of live) {
    const a = str(r.team1, ''), b = str(r.team2, '');
    if (!a || !b) continue;
    seen.add(pairKey(a, b));
    M.push({ id: str(r.id ?? r.match_id ?? r.matchId, '') || fixIdByPair[pairKey(a, b)] || '', at: iso(r.scheduled_at) || iso(r.captured_at), status: status(r.status), format: str(r.format ?? obj(r.context).format, 'BO3'),
      s1: number(r.series1), s2: number(r.series2), tour: str(r.tournament, ''), a, b });
  }
  for (const r of markets) {
    const a = str(r.team1, ''), b = str(r.team2, '');
    if (!a || !b || seen.has(pairKey(a, b))) continue;
    seen.add(pairKey(a, b));
    M.push({ id: str(r.id ?? r.match_id ?? r.matchId, '') || fixIdByPair[pairKey(a, b)] || '', at: iso(r.at), status: status(r.status), format: str(r.format, 'BO3'), s1: number(r.score1), s2: number(r.score2), tour: str(r.tournament, ''), a, b });
  }
  const C = live.filter(r => text(r.map_name)).map(r => ({ team1: r.team1, team2: r.team2, map_name: r.map_name, current_round: r.current_round,
    round1: number(r.round1) ?? 0, round2: number(r.round2) ?? 0, bomb_planted: !!r.bomb_planted, captured_at: r.captured_at }));

  // ---- Sala da partida: estado do mapa + jogadores do Cito.
  const room = live.map(r => {
    const a = str(r.team1, ''), pl = rows(r.players).map(p => ({ nickname: str(p.nickname, '?'), kills: number(p.kills) ?? 0, deaths: number(p.deaths) ?? 0,
      assists: number(p.assists) ?? 0, hp: number(p.hp) ?? 0, alive: !!p.alive, weapon: p.weapon ?? null, money: number(p.money) ?? 0, armor: number(p.armor) ?? 0, helmet: !!p.helmet, kit: !!p.defuse_kit,
      adr: number(p.adr) ?? 0, rating: number(p.rating), side: text(p.side), A: text(p.team).toLowerCase() === a.toLowerCase(), ph: /^cs2-player-\d+$/.test(text(p.id)) ? `https://7x.70-34-199-35.sslip.io/windows/player/${text(p.id)}.img` : '' }));
    const glog = rows(r.game_log).slice().sort((x, y) => ms(x.occurred_at) - ms(y.occurred_at));
    const retired = [...new Set(glog.map(e => text(e.map_name).replace('de_', '')).filter(m => m && m !== text(r.map_name).replace('de_', '')))];
    const mres: Record<string, { s1: number; s2: number }> = {};
    for (const e of glog) {
      const m = text(e.map_name).replace('de_', ''), g = /^(\d+)\D+(\d+)$/.exec(text(e.extra));
      if (m && text(e.kind) === 'round' && g) mres[m] = { s1: +g[1], s2: +g[2] };
    }
    const odds: Record<string, (number | null)[]> = {}, done: Record<string, number> = {};
    for (const o of rows(r.odds)) {
      const k = text(o.market), o1 = number(o.team1_odds), o2 = number(o.team2_odds);
      if (!k || !o1 || !o2) continue;
      if (text(o.market_status) !== 'open' && (o1 <= 1.02 || o2 <= 1.02)) { done[k] = o1 <= 1.02 ? 1 : 2; continue; }
      if (!odds[k] || text(o.provider) === 'polymarket') odds[k] = [o1, o2, null, null];
    }
    retired.forEach((m, i) => { const x = mres[m]; if (x && !done['map_h2h_' + (i + 1)] && x.s1 !== x.s2 && Math.max(x.s1, x.s2) >= 13) done['map_h2h_' + (i + 1)] = x.s1 > x.s2 ? 1 : 2; });
    { const s1 = number(r.series1), s2 = number(r.series2), un = retired.map((_, i) => i + 1).filter(i => !done['map_h2h_' + i]);
      if (s1 != null && s2 != null && un.length === 1) { const k = Object.values(done).filter(v => v === 1).length, q = Object.values(done).filter(v => v === 2).length;
        if (s1 - k === 1 && s2 - q === 0) done['map_h2h_' + un[0]] = 1; else if (s2 - q === 1 && s1 - k === 0) done['map_h2h_' + un[0]] = 2; } }
    const cur = text(r.map_name);
    const log = rows(r.game_log).filter(e => !cur || text(e.map_name) === cur)
      .sort((x, y) => ms(y.occurred_at) - ms(x.occurred_at))
      .map(e => { const k = str(e.kind, ''); return { kind: k, actor: e.actor ?? (k === 'plant' ? 'TR' : k === 'defuse' ? 'CT' : null), subject: e.subject ?? null, extra: e.extra ?? null, occurred_at: e.occurred_at, round_number: e.round_number ?? null }; });
    const ex = rooms[str(r.id, '')] ?? {};
    const hist = (v: unknown) => rows(v).map(h => ({ won: !!h.won, opp: str(h.opponent, '?'), f: number(h.maps_for) ?? 0, ag: number(h.maps_against) ?? 0, scheduled_at: h.scheduled_at }))
      .sort((x, y) => ms(y.scheduled_at) - ms(x.scheduled_at));
    const streams = rows(ex.streams).map(x => ({ url: str(x.url, ''), name: str(x.channel, ''), platform: str(x.platform, ''), lang: x.language ?? null }))
      .filter(x => /^https:\/\/(www\.)?(twitch\.tv|youtube\.com|youtu\.be|kick\.com)\//.test(x.url));
    return { a, b: str(r.team2, ''), tour: str(r.tournament, ''), fmt: str(r.format ?? obj(r.context).format, 'BO3'), s1: number(r.series1), s2: number(r.series2), pl,
      id: str(r.id, ''), odds, done, log, ha: hist(ex.team_a), hb: hist(ex.team_b), streams,
      st: { round1: number(r.round1) ?? 0, round2: number(r.round2) ?? 0, map_name: text(r.map_name) || (status(r.status) === 'live' ? 'Aguardando mapa' : null), bomb_detail: r.bomb_detail ?? null,
        captured_at: r.captured_at, map_seen_at: r.map_seen_at, round_clock: r.round_clock, bomb_planted: !!r.bomb_planted,
        retired_maps: retired, map_scores: mres, current_round: r.current_round, round_clock_at: r.round_clock_at } };
  }).filter(r => r.a && r.b && r.st.map_name);

  // ---- Cérebro: decisões reais do feed; cada linha do motivo vira evidência que o template lê.
  const recent = mind.map(r => {
    const c = obj(r.context);
    return { category: str(r.category, ''), mode: str(r.mode, ''), t1: str(r.team1, ''), t2: str(r.team2, ''), at: iso(r.observed_at),
      details: { event: c.event ?? null, stage: c.stage ?? null, tier: c.tier ?? null, model: c.model ?? null, phase: c.status ?? null,
        evidence: text(r.reason).split('\n').filter(Boolean).map(d => ({ source: 'cito', description: d })) } };
  }).sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const mhist = rows(data.mindh).map(r => ({ category: str(r.category, ''), mode: str(r.mode, ''), t1: str(r.team1, ''), t2: str(r.team2, ''), at: iso(r.observed_at),
    lines: text(r.reason).split('\n').filter(Boolean).slice(0, 8) })).filter(r => r.at).sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const gm: Record<string, Row> = {};
  for (const r of recent) { const k = r.category + '|' + r.mode; gm[k] = gm[k] ?? { category: r.category, mode: r.mode, n: 0 }; (gm[k].n as number)++; }
  const hm = (t: number) => new Date(t - 3 * 3600e3).toISOString().slice(11, 16);
  const GAMES = M.filter(m => m.status !== 'finished' && m.status !== 'cancelled')
    .sort((x, y) => (x.status === 'live' ? 0 : 1) - (y.status === 'live' ? 0 : 1) || ms(x.at) - ms(y.at))
    .map(m => [String(m.status), hm(ms(m.at)), String(m.a), String(m.b), String(m.tour)]);

  // ---- Fixers: quadro + detalhe (sevenx_integrity_decision) quando já carregado.
  const FIX = fix.map(r => {
    const id = str(r.matchId, ''), d = detail[id] ?? {}, f = obj(r.fix), dir = obj(r.directional);
    const by = rows(d.byMarket);
    const ev = rows(d.lastEvents).map(e => ({ ts: ms(e.ts), usd: number(e.usd) ?? 0, kind: str(e.kind, ''), side: str(e.side, ''), market: str(e.market, ''),
      wallet: str(e.wallet, ''), alias: e.alias ?? null, suspicious: !!e.suspicious })).filter(e => e.wallet);
    const top = rows(d.topWallets).map(w => ({ ...w, wallet: str(w.wallet, ''), usd: number(w.usd) ?? 0, tags: Array.isArray(w.tags) ? w.tags : [],
      toA: number(w.toA) ?? 0, toB: number(w.toB) ?? 0, holding: w.holding ?? null })).filter(w => w.wallet);
    const elite = rows(d.eliteWallets).map(w => ({ ...w, wallet: str(w.wallet ?? w.address, ''), usd: number(w.usd) ?? 0, holding: w.holding ?? w.side ?? null })).filter(w => w.wallet);
    const sc = obj(d.sideCounts);
    return { id, a: str(r.teamA, ''), b: str(r.teamB, ''), tour: str(r.tournament, ''), ko: number(r.kickoffMs) ?? 0, st: status(r.status), fmt: str(r.format, 'BO3'),
      fix: { side: f.side ?? null, level: str(f.level, 'normal'), openA: number(f.openA), score: number(f.score) ?? 0,
        reasons: rows(f.reasons).map(x => ({ key: str(x.key, ''), text: str(x.text, ''), points: number(x.points) ?? 0, evidence: str(x.evidence, '') })) },
      total: number(d.totalUsd ?? r.totalUsd) ?? 0, wc: number(d.walletCount ?? r.wallets) ?? 0, susp: number(d.suspiciousCount ?? r.suspicious) ?? 0,
      sideCounts: { A: number(sc.A) ?? 0, B: number(sc.B) ?? 0 },
      byMarket: by.length ? by.map(m => ({ label: str(m.label, 'Mercado'), A: number(m.A) ?? 0, B: number(m.B) ?? 0 }))
        : [{ label: 'Série (ML)', A: number(dir.A) ?? 0, B: number(dir.B) ?? 0 }],
      last15: { A: number(obj(d.last15).A) ?? 0, B: number(obj(d.last15).B) ?? 0 }, ev, top, elite,
      mtop: rows(d.marketTop).map(m => ({ label: str(m.label, 'Mercado'), sides: rows(m.sides).map(sd => ({ side: str(sd.side, ''), name: str(sd.name, ''),
        top: rows(sd.top).map(h => ({ wallet: str(h.wallet, ''), alias: h.alias ?? null, usd: number(h.usd) ?? 0 })).filter(h => h.wallet).slice(0, 30) })) })).filter(m => m.sides.length),
      steps: rows(d.steps).map(s => ({ n: number(s.n) ?? 0, title: str(s.title, ''), text: str(s.text, ''), verdict: str(s.verdict, 'normal') })),
      ser: [], mv: [], po: number(d.priceOpenA ?? f.openA) ?? 0.5, pn: number(d.priceNowA) ?? number(d.priceOpenA ?? f.openA) ?? 0.5 };
  }).filter(x => x.id && x.a && x.b).sort((x, y) => (Number((y.fix as Row)?.score) || 0) - (Number((x.fix as Row)?.score) || 0));

  // ---- Resultados (papel): fechadas e abertas.
  const closed = results.filter(r => r.state !== 'open' && number(r.profit) !== null && ms(r.closed_at));
  const RES = closed.map(r => ({ t: iso(r.closed_at), a: str(r.team1, ''), b: str(r.team2, ''), s: str(r.pick, ''), mk: shortMarket(r.market),
    o: number(r.odds), p: number(r.profit) ?? 0, k: r.state === 'sell' ? 'venda' : 'fim' })).sort((x, y) => Date.parse(x.t) - Date.parse(y.t));
  const OPEN = results.filter(r => r.state === 'open').map(r => ({ t: iso(r.opened_at), a: str(r.team1, ''), b: str(r.team2, ''), s: str(r.pick, ''),
    mk: shortMarket(r.market), o: number(r.odds) })).sort((x, y) => Date.parse(y.t) - Date.parse(x.t));
  const opened = results.map(r => ms(r.opened_at)).filter(Boolean);
  const BOT0 = opened.length ? new Date(Math.min(...opened)).toISOString() : null;

  // ---- Insiders: elite e sugestões (se o snapshot trouxer).
  const sim0 = Array.isArray(data.similar) && data.similar.length === 1 && (data.similar[0] as Row)?.rows ? data.similar[0] : data.similar;
  const simv = (sim0 && !Array.isArray(sim0) ? sim0 : {}) as Row;
  const est = (simv.elites ?? {}) as Record<string, Row>;
  const ELITE = rows(data.elite).map(w => { const a = str(w.address ?? w.wallet, '').toLowerCase(); const e = est[a] ?? {};
    const note = str(w.alias ?? w.note ?? w.name, 'Carteira anônima'); const tag = /^\[(bot|manual)\] /.exec(note);
    return { a, src: tag ? tag[1] : undefined, n: (tag ? note.slice(tag[0].length) : note).split(' (')[0] || 'Carteira anônima', tr: number(e.n ?? w.trades) ?? 0, vol: number(e.vol) ?? 0, n7: number(e.n7) ?? 0, vol7: number(e.vol7) ?? 0, days7: (Array.isArray(e.days7) ? e.days7 : []).filter(d => typeof d === 'string' || typeof d === 'number').map(d => String(d)), w: number(e.w) ?? 0, l: number(e.l) ?? 0,
      last: iso(e.last ?? w.last_trade_at ?? w.created_at) || null }; }).filter(w => /^0x[0-9a-f]{40}$/.test(w.a));
  const SUG = rows(simv.rows ?? (Array.isArray(sim0) ? sim0 : [])).map(s => ({ address: str(s.address, '').toLowerCase(), alias: s.alias ?? null,
    score: number(s.score) ?? 0, elite: str(s.elite, '—'), n: number(s.n) ?? 0, vol: number(s.vol) ?? 0, avg: number(s.avg) ?? 0, eavg: number(s.eavg) ?? 0,
    wr: number(s.wr), ewr: number(s.ewr), res: number(s.res) ?? 0, vs: number(s.vs) ?? 0, ws: number(s.ws), ts: number(s.ts) ?? 0, shared: number(s.shared) ?? 0,
    tours: str(s.tours, ''), last: iso(s.last) || null, who: str(s.elite, '—'), toks: 1, lag: 0, usd: number(s.vol) ?? 0 })).filter(s => /^0x[0-9a-f]{40}$/.test(s.address) && s.score >= 65)
    .sort((x, y) => y.score - x.score).slice(0, 80);
  const SUGAT = iso(simv.at) || null;
  const WF = [...new Set(FIX.flatMap(x => [...x.ev.map(e => e.wallet), ...x.top.map(w => w.wallet), ...x.elite.map(w => w.wallet)]).map(w => w.toLowerCase()))];

  return { L, KEY, MIND: { gates: Object.values(gm), recent, hist: mhist }, LIVE: { M, R, C, L, now: new Date(now).toISOString() },
    ROOM: { R: room, MAP: { nuke: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20400%20260%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%230b1929%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23080d16%22%2F%3E%3C%2FlinearGradient%3E%3CradialGradient%20id%3D%22r%22%20cx%3D%2250%25%22%20cy%3D%2245%25%22%20r%3D%2260%25%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%2338bdf8%22%20stop-opacity%3D%22.28%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%2338bdf8%22%20stop-opacity%3D%220%22%2F%3E%3C%2FradialGradient%3E%3Cpattern%20id%3D%22p%22%20width%3D%2224%22%20height%3D%2224%22%20patternUnits%3D%22userSpaceOnUse%22%3E%3Cpath%20d%3D%22M24%200H0V24%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-opacity%3D%22.05%22%20stroke-width%3D%221%22%2F%3E%3C%2Fpattern%3E%3C%2Fdefs%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23p%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23r%29%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2288%22%20fill%3D%22none%22%20stroke%3D%22%2338bdf8%22%20stroke-opacity%3D%22.18%22%20stroke-width%3D%221.5%22%20stroke-dasharray%3D%226%206%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2252%22%20fill%3D%22none%22%20stroke%3D%22%2338bdf8%22%20stroke-opacity%3D%22.14%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%2290%22%20y1%3D%22130%22%20x2%3D%22310%22%20y2%3D%22130%22%20stroke%3D%22%2338bdf8%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%22200%22%20y1%3D%2230%22%20x2%3D%22200%22%20y2%3D%22230%22%20stroke%3D%22%2338bdf8%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3C%2Fsvg%3E', overpass: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20400%20260%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%230d1f22%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23090e14%22%2F%3E%3C%2FlinearGradient%3E%3CradialGradient%20id%3D%22r%22%20cx%3D%2250%25%22%20cy%3D%2245%25%22%20r%3D%2260%25%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%232dd4bf%22%20stop-opacity%3D%22.28%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%232dd4bf%22%20stop-opacity%3D%220%22%2F%3E%3C%2FradialGradient%3E%3Cpattern%20id%3D%22p%22%20width%3D%2224%22%20height%3D%2224%22%20patternUnits%3D%22userSpaceOnUse%22%3E%3Cpath%20d%3D%22M24%200H0V24%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-opacity%3D%22.05%22%20stroke-width%3D%221%22%2F%3E%3C%2Fpattern%3E%3C%2Fdefs%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23p%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23r%29%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2288%22%20fill%3D%22none%22%20stroke%3D%22%232dd4bf%22%20stroke-opacity%3D%22.18%22%20stroke-width%3D%221.5%22%20stroke-dasharray%3D%226%206%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2252%22%20fill%3D%22none%22%20stroke%3D%22%232dd4bf%22%20stroke-opacity%3D%22.14%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%2290%22%20y1%3D%22130%22%20x2%3D%22310%22%20y2%3D%22130%22%20stroke%3D%22%232dd4bf%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%22200%22%20y1%3D%2230%22%20x2%3D%22200%22%20y2%3D%22230%22%20stroke%3D%22%232dd4bf%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3C%2Fsvg%3E', train: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20400%20260%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%231c1318%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%230a0c12%22%2F%3E%3C%2FlinearGradient%3E%3CradialGradient%20id%3D%22r%22%20cx%3D%2250%25%22%20cy%3D%2245%25%22%20r%3D%2260%25%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%23f43f5e%22%20stop-opacity%3D%22.28%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23f43f5e%22%20stop-opacity%3D%220%22%2F%3E%3C%2FradialGradient%3E%3Cpattern%20id%3D%22p%22%20width%3D%2224%22%20height%3D%2224%22%20patternUnits%3D%22userSpaceOnUse%22%3E%3Cpath%20d%3D%22M24%200H0V24%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-opacity%3D%22.05%22%20stroke-width%3D%221%22%2F%3E%3C%2Fpattern%3E%3C%2Fdefs%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23p%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23r%29%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2288%22%20fill%3D%22none%22%20stroke%3D%22%23f43f5e%22%20stroke-opacity%3D%22.18%22%20stroke-width%3D%221.5%22%20stroke-dasharray%3D%226%206%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2252%22%20fill%3D%22none%22%20stroke%3D%22%23f43f5e%22%20stroke-opacity%3D%22.14%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%2290%22%20y1%3D%22130%22%20x2%3D%22310%22%20y2%3D%22130%22%20stroke%3D%22%23f43f5e%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%22200%22%20y1%3D%2230%22%20x2%3D%22200%22%20y2%3D%22230%22%20stroke%3D%22%23f43f5e%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3C%2Fsvg%3E', vertigo: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20400%20260%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%23141826%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23090c14%22%2F%3E%3C%2FlinearGradient%3E%3CradialGradient%20id%3D%22r%22%20cx%3D%2250%25%22%20cy%3D%2245%25%22%20r%3D%2260%25%22%3E%3Cstop%20offset%3D%220%25%22%20stop-color%3D%22%23818cf8%22%20stop-opacity%3D%22.28%22%2F%3E%3Cstop%20offset%3D%22100%25%22%20stop-color%3D%22%23818cf8%22%20stop-opacity%3D%220%22%2F%3E%3C%2FradialGradient%3E%3Cpattern%20id%3D%22p%22%20width%3D%2224%22%20height%3D%2224%22%20patternUnits%3D%22userSpaceOnUse%22%3E%3Cpath%20d%3D%22M24%200H0V24%22%20fill%3D%22none%22%20stroke%3D%22%23fff%22%20stroke-opacity%3D%22.05%22%20stroke-width%3D%221%22%2F%3E%3C%2Fpattern%3E%3C%2Fdefs%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23p%29%22%2F%3E%3Crect%20width%3D%22400%22%20height%3D%22260%22%20fill%3D%22url%28%23r%29%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2288%22%20fill%3D%22none%22%20stroke%3D%22%23818cf8%22%20stroke-opacity%3D%22.18%22%20stroke-width%3D%221.5%22%20stroke-dasharray%3D%226%206%22%2F%3E%3Ccircle%20cx%3D%22200%22%20cy%3D%22130%22%20r%3D%2252%22%20fill%3D%22none%22%20stroke%3D%22%23818cf8%22%20stroke-opacity%3D%22.14%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%2290%22%20y1%3D%22130%22%20x2%3D%22310%22%20y2%3D%22130%22%20stroke%3D%22%23818cf8%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3Cline%20x1%3D%22200%22%20y1%3D%2230%22%20x2%3D%22200%22%20y2%3D%22230%22%20stroke%3D%22%23818cf8%22%20stroke-opacity%3D%22.12%22%20stroke-width%3D%221%22%2F%3E%3C%2Fsvg%3E', ...(assets.maps as Record<string, string>) } }, FIX, RES, OPEN, BOT0, ELITE, SUG, SUGAT, WF, GAMES,
    NOTES: rows(data.notices).slice(0, 25).map(n => ({ t: str(n.title, 'Aviso'), b: str(n.body, ''), at: iso(n.created_at) || '', read: !!n.read_at })),
    counts: { live: M.filter(m => m.status === 'live').length, upcoming: M.filter(m => m.status === 'upcoming').length } };
}

/** Remove caracteres que poderiam quebrar o HTML/JS do documento (dados vêm de terceiros). */
export function sanitize<T>(v: T): T {
  if (typeof v === 'string') return (/^(data:image\/|https:\/\/)/.test(v) ? v.replace(/[<>"'\s]/g, '') : v.replace(/[<>"'`]/g, '')) as T;
  if (Array.isArray(v)) return v.map(sanitize) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x)])) as T;
  return v;
}
