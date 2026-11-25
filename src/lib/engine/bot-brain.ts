/**
 * The bot's live reasoning on a match (owner 2026-11-25: "ele vai escrevendo como se fosse uma pessoa, mostrando a call
 * dele, se comprou, vendeu, colocou mais, tudo com 100 dólares dele"; "ser crítico, ter amor ao dinheiro, medo de
 * perder"). Rule `bot-brain-v1`, fixed before any pick: pure functions that turn what the 7x sees (fix index, money
 * before/live, side switches, Polymarket live score and price, the bot's position, its day) into short first-person
 * messages and, at most, one reinforcement and one sale per match. The feelings are rules:
 * - fear of losing: stop entering for the day at −US$ 200; never averages down (no reinforcement below the entry);
 *   sells everything when the game turns against it (money live against + wallets switching, or the price falls 20+
 *   points with money against);
 * - love of money: reinforces only when the live money confirms its side and the odd still pays 1,30+;
 * - wanting a positive day: from +US$ 200 on, it protects the day (only very strong signals).
 * Paper only, never a real order.
 */
import type { Side } from "./match-integrity";

export const BRAIN = { version: "bot-brain-v1", stopDayUsd: -200, lockDayUsd: 200, sellDropPp: 20, confirmRatio: 1.5, minLiveUsd: 500 } as const;

export interface BrainLive { started: boolean; finished: boolean; map: number | null; series: [number, number];
  maps: { seq: number; a: number; b: number; finished: boolean }[] }
export interface BrainInput {
  now: number;
  teamA: string; teamB: string;
  kickoffMs: number;
  live: BrainLive | null;
  fix: { score: number; level: "normal" | "atencao" | "suspeita" | "alta"; side: Side | null; reasons: string[] } | null;
  /** Series price of team A now (0-1). */
  priceA: number | null;
  money: { pre: Record<Side, number>; live: Record<Side, number> };
  /** Wallets that bought one side and later the other, by the side they went to. */
  switchers: Record<Side, number>;
  pick: { side: Side; team: string; price: number; stakeUsd: number; at: number; observed: boolean; blockedBy: string[]; reasons: string[] } | null;
  moves: { kind: "reforco" | "venda"; price: number; usd: number; at: number }[];
  day: { profit: number };
}
export type BrainAction = "entrar" | "reforcar" | "vender" | "segurar" | "passar" | "observar";
export interface Thought { key: string; kind: "pensamento" | "call" | "placar" | "risco"; action?: BrainAction | undefined; text: string }
export interface BrainMove { kind: "reforco" | "venda"; price: number; reason: string }

const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const LEVEL = { normal: "normal", atencao: "Atenção", suspeita: "Suspeita", alta: "Suspeita alta" } as const;

/** Label of the live state shown on each message ("Mapa 2 · 8–5 · série 1–0"). */
export function stateLabel(i: Pick<BrainInput, "live" | "now" | "kickoffMs">): string {
  const l = i.live;
  if (l?.finished) return `Encerrado · ${l.series[0]}–${l.series[1]}`;
  if (l?.started) {
    const cur = l.maps.find((m) => !m.finished && m.seq === l.map);
    return `Mapa ${l.map ?? "?"}${cur ? ` · ${cur.a}–${cur.b}` : ""} · série ${l.series[0]}–${l.series[1]}`;
  }
  const min = Math.round((i.kickoffMs - i.now) / 60_000);
  return min > 0 ? `Começa em ${min} min` : "Começando";
}

/** Decide the bot's move on its position (at most one reinforcement and one sale per match). */
export function decideMove(i: BrainInput): BrainMove | null {
  const p = i.pick;
  if (!p || p.observed || i.priceA === null || !i.live?.started || i.live.finished) return null;
  if (i.moves.some((m) => m.kind === "venda")) return null;
  const other: Side = p.side === "A" ? "B" : "A";
  const sidePrice = p.side === "A" ? i.priceA : 1 - i.priceA;
  const mine = i.money.live[p.side], theirs = i.money.live[other];
  const against = theirs >= BRAIN.minLiveUsd && theirs >= mine * BRAIN.confirmRatio;
  const dropped = (p.price - sidePrice) * 100 >= BRAIN.sellDropPp;
  // Fear: the game turned — sell everything (a side already near zero is not worth selling).
  if (sidePrice >= 0.08 && ((against && i.switchers[other] >= 2) || (dropped && theirs > mine))) {
    const why = against && i.switchers[other] >= 2
      ? `o dinheiro ao vivo virou para ${other === "A" ? i.teamA : i.teamB} (${usd(theirs)} x ${usd(mine)}) e ${i.switchers[other]} carteiras trocaram de lado`
      : `a odd caiu ${Math.round((p.price - sidePrice) * 100)} pontos desde a minha entrada e o dinheiro está contra`;
    return { kind: "venda", price: Math.max(0.02, Math.round((sidePrice - 0.01) * 1000) / 1000), reason: why };
  }
  // Love of money, without chasing: reinforce once, only if the money confirms and the price is not below the entry.
  const confirms = mine >= BRAIN.minLiveUsd && mine >= theirs * BRAIN.confirmRatio;
  if (!i.moves.some((m) => m.kind === "reforco") && confirms && sidePrice <= 0.76 && sidePrice >= p.price - 0.1 && i.day.profit > BRAIN.stopDayUsd) {
    return { kind: "reforco", price: Math.round((sidePrice + 0.01) * 1000) / 1000,
      reason: `o dinheiro ao vivo confirma ${p.team} (${usd(mine)} x ${usd(theirs)}) e a odd ainda paga ${odd(sidePrice + 0.01)}` };
  }
  return null;
}

/** The messages the bot would write now; keys make each one appear once (the caller skips keys already written). */
export function think(i: BrainInput): Thought[] {
  const out: Thought[] = [];
  const name = (s: Side) => (s === "A" ? i.teamA : i.teamB);
  const p = i.pick;
  // Opening read.
  const preTotal = i.money.pre.A + i.money.pre.B;
  const lead: Side | null = preTotal ? (i.money.pre.A >= i.money.pre.B ? "A" : "B") : null;
  out.push({ key: "abertura", kind: "pensamento", text: lead
    ? `Estou de olho em ${i.teamA} x ${i.teamB}. Antes do jogo o dinheiro foi para ${name(lead)} (${usd(i.money.pre[lead])} de ${usd(preTotal)}). ${i.fix ? `Meu índice está em ${i.fix.score} (${LEVEL[i.fix.level]}).` : ""} ${i.fix && (i.fix.level === "normal" || i.fix.level === "atencao") ? "Por enquanto nada me faz querer entrar." : ""}`.replace(/\s+/g, " ").trim()
    : `Estou de olho em ${i.teamA} x ${i.teamB}. Ainda quase não tem dinheiro neste jogo; vou esperar.` });
  // Fix level changes.
  if (i.fix && (i.fix.level === "suspeita" || i.fix.level === "alta")) {
    out.push({ key: `nivel:${i.fix.level}`, kind: "pensamento", text: `O índice subiu para ${LEVEL[i.fix.level]} (${i.fix.score}).${i.fix.side ? ` O dinheiro aponta para ${name(i.fix.side)}.` : ""}${i.fix.reasons[0] ? ` O que mais pesa: ${i.fix.reasons[0]}` : ""}` });
  }
  // Risk of the day.
  if (i.day.profit <= BRAIN.stopDayUsd) out.push({ key: "risco:stop", kind: "risco", action: "passar", text: `Hoje já estou ${usd(i.day.profit)}. Paro de entrar até amanhã: perder mais não recupera nada.` });
  else if (i.day.profit >= BRAIN.lockDayUsd) out.push({ key: "risco:lock", kind: "risco", text: `Estou +${usd(i.day.profit)} no dia. Agora vou proteger esse lucro: só entro em sinal muito forte.` });
  // Entry / observed.
  if (p && !p.observed) {
    out.push({ key: "acao:entrada", kind: "call", action: "entrar", text: `ENTREI: ${usd(p.stakeUsd)} em ${p.team} a ${odd(p.price)}. ${p.reasons[0] ?? ""} Se o jogo confirmar, coloco mais ${usd(p.stakeUsd)}; se virar, eu vendo.`.replace(/\s+/g, " ").trim() });
  } else if (p && p.observed) {
    out.push({ key: "acao:observar", kind: "call", action: "observar", text: `Eu entraria em ${p.team} a ${odd(p.price)}, mas ${p.blockedBy.join(" e ") || "o meu histórico"} me segura. Só vou observar este.` });
  }
  // Wallets switching side.
  for (const s of ["A", "B"] as const) {
    const n = i.switchers[s];
    const bucket = [10, 5, 3, 1].find((b) => n >= b);
    if (bucket) out.push({ key: `troca:${s}:${bucket}`, kind: "pensamento", text: `${n} carteira(s) trocaram de lado para ${name(s)}.${p && !p.observed ? (p.side === s ? " Isso joga a meu favor." : " Isso vai contra a minha entrada, estou atento.") : ""}` });
  }
  // Live money leader.
  const liveTotal = i.money.live.A + i.money.live.B;
  if (liveTotal >= BRAIN.minLiveUsd) {
    const ll: Side = i.money.live.A >= i.money.live.B ? "A" : "B";
    out.push({ key: `vivo:${ll}`, kind: "pensamento", text: `Ao vivo o dinheiro está indo para ${name(ll)} (${usd(i.money.live[ll])} x ${usd(i.money.live[ll === "A" ? "B" : "A"])}).${p && !p.observed ? (p.side === ll ? " Bom sinal para mim." : " Não gosto disso.") : ""}` });
  }
  // Maps and rounds.
  const l = i.live;
  if (l?.started) {
    for (const m of l.maps) {
      out.push({ key: `mapa:${m.seq}:inicio`, kind: "placar", text: `Começou o mapa ${m.seq}.` });
      if (!m.finished && m.a + m.b >= 12) out.push({ key: `mapa:${m.seq}:metade`, kind: "placar", text: `Metade do mapa ${m.seq}: ${i.teamA} ${m.a}–${m.b} ${i.teamB}.` });
      if (m.finished) {
        const w: Side = m.a > m.b ? "A" : "B";
        // The map that decides the series is not "sigo segurando" (owner 2026-11-25): the closing message follows.
        const decides = l.finished && m.seq === Math.max(...l.maps.filter((x) => x.finished).map((x) => x.seq));
        const mine = decides ? ` ${name(w)} venceu a série ${l.series[0]}–${l.series[1]}.`
          : p && !p.observed ? (p.side === w ? " Bom para a minha posição; sigo segurando." : " Ruim para mim, mas uma série não acaba num mapa.") : "";
        out.push({ key: `mapa:${m.seq}:fim`, kind: "placar", action: p && !p.observed && !decides ? "segurar" : undefined, text: `${name(w)} fechou o mapa ${m.seq} (${Math.max(m.a, m.b)}–${Math.min(m.a, m.b)}).${mine}` });
      }
    }
  }
  // The end (owner 2026-11-25: "por último fala quanto vendeu"): what the position paid and the profit.
  if (l?.finished && p && !p.observed && !i.moves.some((m) => m.kind === "venda")) {
    const w: Side = l.series[0] > l.series[1] ? "A" : "B";
    const add = i.moves.find((m) => m.kind === "reforco");
    const shares = p.stakeUsd / p.price + (add ? add.usd / add.price : 0);
    const cost = p.stakeUsd + (add ? add.usd : 0);
    const paid = w === p.side ? shares : 0;
    out.push({ key: "fim", kind: "call", action: w === p.side ? "segurar" : "passar",
      text: `ACABOU: ${name(w)} venceu a série ${l.series[0]}–${l.series[1]}. Fechei a posição: ${w === p.side ? `recebi ${usd(paid)} pelos ${usd(cost)} apostados, lucro de +${usd(paid - cost)}.` : `perdi os ${usd(cost)} apostados.`}` });
  }
  // Price moves of my side (or team A without a position), in steps of 10 points.
  if (i.priceA !== null) {
    const s: Side = p ? p.side : "A";
    const pr = s === "A" ? i.priceA : 1 - i.priceA;
    out.push({ key: `odd:${s}:${Math.floor(pr * 10)}`, kind: "pensamento", text: `A odd de ${name(s)} está em ${odd(pr)} (${Math.round(pr * 100)}%).` });
  }
  return out;
}

/** Text of a move for the chat and Telegram. */
export function moveText(m: BrainMove, team: string, usdAmount: number, result: number | null): string {
  return m.kind === "reforco"
    ? `COLOQUEI MAIS: ${usd(usdAmount)} em ${team} a ${odd(m.price)}, porque ${m.reason}.`
    : `VENDI TUDO a ${odd(m.price)}, porque ${m.reason}.${result !== null ? ` Resultado: ${result >= 0 ? "+" : "−"}${usd(Math.abs(result))}.` : ""}`;
}

/**
 * Reading of stored chat messages of a finished match (owner 2026-11-25: "partida acabou, sigo segurando?"): the last
 * map's message, written before the end was known, no longer says "sigo segurando". Display only; rows stay as stored.
 */
export function finishedChat<T extends { key: string; text: string }>(rows: T[], finished: boolean): T[] {
  if (!finished) return rows;
  const last = rows.filter((r) => /^mapa:\d+:fim$/.test(r.key)).map((r) => Number(r.key.split(":")[1])).reduce((a, b) => Math.max(a, b), 0);
  return rows.map((r) => (r.key === `mapa:${last}:fim` ? { ...r, text: r.text.replace(/ Bom para a minha posição; sigo segurando\.| Ruim para mim, mas uma série não acaba num mapa\./, " Fim da série.") } : r));
}
