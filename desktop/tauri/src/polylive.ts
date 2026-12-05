// Cotação da Polymarket em tempo real: acha os mercados de cada partida ao vivo (busca pública da Gamma)
// e assina o livro de ofertas pelo WebSocket da CLOB. Preço exibido = meio do spread (igual ao site; spread > 10¢ usa o último negócio).
import { useEffect, useRef, useState } from 'react';
import type { Row } from './data';

type Leg = { match: string; market: string; side: 0 | 1 };
type Book = { bid?: number; ask?: number; last?: number };
export type PolyOdds = Record<string, Record<string, [number | null, number | null]>>;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

async function marketsFor(id: string, a: string, b: string): Promise<{ token: string; leg: Leg }[]> {
  const r = await fetch('https://gamma-api.polymarket.com/public-search?limit_per_type=6&q=' + encodeURIComponent(a + ' ' + b));
  if (!r.ok) return [];
  const j = await r.json() as { events?: Row[] };
  const hasTeam = (title: string, team: string) => {
    const nt = norm(team);
    if (!nt) return false;
    if (nt.length <= 3) return new RegExp(`(^|[^a-z0-9])${nt}([^a-z0-9]|$)`, 'i').test(title);
    return norm(title).includes(nt);
  };
  const ev = (j.events ?? []).find(e => !e.closed && /counter-strike|cs2|cs:go|csgo/i.test(String(e.title) + ' ' + String(e.slug ?? '')) && hasTeam(String(e.title), a) && hasTeam(String(e.title), b));
  if (!ev) return [];
  const out: { token: string; leg: Leg }[] = [];
  for (const m of (ev.markets as Row[] ?? [])) {
    if (m.closed) continue;
    const q = String(m.question ?? '');
    const mp = /Map (\d) Winner/.exec(q);
    const market = mp ? 'map_h2h_' + mp[1] : /\(BO\d\)/.test(q) ? 'h2h' : '';
    if (!market) continue;
    let toks: string[] = [], outs: string[] = [];
    try { toks = JSON.parse(String(m.clobTokenIds)); outs = JSON.parse(String(m.outcomes)); } catch { continue; }
    if (toks.length !== 2 || outs.length !== 2) continue;
    // Só aceita quando os nomes casam sem ambiguidade; senão as odds poderiam sair invertidas.
    const hit = (o: string, t: string) => { const x = norm(o), y = norm(t); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
    const a0 = hit(outs[0], a), a1 = hit(outs[1], a), b0 = hit(outs[0], b), b1 = hit(outs[1], b);
    let firstIsA: boolean;
    if (a0 && b1 && !a1 && !b0) firstIsA = true;
    else if (a1 && b0 && !a0 && !b1) firstIsA = false;
    else continue;
    toks.forEach((t, i) => out.push({ token: t, leg: { match: id, market, side: ((i === 0) === firstIsA ? 0 : 1) } }));
  }
  return out;
}

export function usePolyLive(live: Row[] | undefined): PolyOdds {
  const [odds, setOdds] = useState<PolyOdds>({});
  const key = (live ?? []).filter(r => r.status === 'live' && r.id).map(r => `${r.id}|${r.team1}|${r.team2}`).sort().join(';');
  const books = useRef<Record<string, Book>>({});
  useEffect(() => {
    if (!key) { setOdds({}); return; }
    let alive = true, ws: WebSocket | null = null, flush: ReturnType<typeof setInterval> | undefined, retry: ReturnType<typeof setTimeout> | undefined, ping: ReturnType<typeof setInterval> | undefined;
    const legs: Record<string, Leg> = {};
    let dirty = false;
    const price = (b: Book) => {
      if (b.bid != null && b.ask != null && b.ask - b.bid <= 0.1) return (b.bid + b.ask) / 2;
      return b.last ?? (b.bid != null && b.ask != null ? (b.bid + b.ask) / 2 : null);
    };
    const publish = () => {
      if (!dirty) return; dirty = false;
      const n: PolyOdds = {};
      for (const [t, leg] of Object.entries(legs)) {
        const p = price(books.current[t] ?? {});
        if (p == null || p <= 0.005 || p >= 0.995) continue;
        const m = (n[leg.match] ??= {});
        const pair = (m[leg.market] ??= [null, null]);
        pair[leg.side] = Math.round(10000 / (p * 100)) / 100;
      }
      setOdds(n);
    };
    const connect = () => {
      const ids = Object.keys(legs);
      if (!alive || !ids.length) return;
      ws = new WebSocket('wss://ws-subscriptions-clob.polymarket.com/ws/market');
      ws.onopen = () => { clearInterval(ping); ws?.send(JSON.stringify({ assets_ids: ids, type: 'market' })); ping = setInterval(() => { try { ws?.send('PING'); } catch { /* */ } }, 10000); };
      ws.onmessage = e => {
        if (typeof e.data !== 'string' || e.data[0] !== '[' && e.data[0] !== '{') return;
        let msgs: Row[]; try { const v = JSON.parse(e.data); msgs = Array.isArray(v) ? v : [v]; } catch { return; }
        for (const m of msgs) {
          const t = String(m.event_type ?? '');
          if (t === 'book') {
            const bids = (m.bids as Row[] ?? []).map(x => Number(x.price)), asks = (m.asks as Row[] ?? []).map(x => Number(x.price));
            const b = (books.current[String(m.asset_id)] ??= {});
            b.bid = bids.length ? Math.max(...bids) : undefined; b.ask = asks.length ? Math.min(...asks) : undefined; dirty = true;
          } else if (t === 'price_change') {
            for (const c of (m.price_changes as Row[] ?? [])) {
              const b = (books.current[String(c.asset_id)] ??= {});
              if (c.best_bid != null) b.bid = Number(c.best_bid);
              if (c.best_ask != null) b.ask = Number(c.best_ask);
              dirty = true;
            }
          } else if (t === 'last_trade_price') {
            (books.current[String(m.asset_id)] ??= {}).last = Number(m.price); dirty = true;
          }
        }
      };
      ws.onclose = () => { clearInterval(ping); if (alive) retry = setTimeout(connect, 3000); };
      ws.onerror = () => ws?.close();
    };
    (async () => {
      const found = await Promise.all(key.split(';').map(part => {
        const [id, a, b] = part.split('|');
        return marketsFor(id, a, b).catch(() => []);
      }));
      for (const list of found) for (const x of list) legs[x.token] = x.leg;
      for (const id of Object.keys(books.current)) if (!(id in legs)) delete books.current[id];
      if (!alive) return;
      connect();
      flush = setInterval(publish, 1000);
    })();
    return () => { alive = false; clearInterval(flush); clearInterval(ping); clearTimeout(retry); ws?.close(); };
  }, [key]);
  return odds;
}

/** Troca as cotações da Polymarket nas partidas ao vivo pelos valores em tempo real. */
export function withPolyOdds(live: Row[] | undefined, odds: PolyOdds): Row[] | undefined {
  if (!live || !Object.keys(odds).length) return live;
  return live.map(r => {
    const o = odds[String(r.id)];
    if (!o) return r;
    const list = (Array.isArray(r.odds) ? r.odds as Row[] : []).map(x => ({ ...x }));
    for (const [market, [o1, o2]] of Object.entries(o)) {
      let e = list.find(x => x.market === market && x.provider === 'polymarket');
      if (!e) { e = { market, provider: 'polymarket', market_status: 'open' }; list.push(e); }
      const p1 = Number(e.team1_odds), p2 = Number(e.team2_odds);
      if (o1 != null) { e.direction1 = isFinite(p1) && p1 ? Math.sign(o1 - p1) : 0; e.team1_odds = o1; }
      if (o2 != null) { e.direction2 = isFinite(p2) && p2 ? Math.sign(o2 - p2) : 0; e.team2_odds = o2; }
      e.source_at = new Date().toISOString();
    }
    return { ...r, odds: list };
  });
}
