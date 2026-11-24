/**
 * "Leitura do dinheiro" (owner 2026-11-23, Fixers decision card): one descriptive sentence per match from facts the
 * 7x observed, with the checklist behind it. Pure. It NEVER says "aposte": it names the side the money points to and
 * how strongly the independent facts agree. A strong read needs agreement; when facts contradict each other the
 * read is "fraca" (the reference product told people to bet with a negative edge; this rule does not).
 * Display only: never a pick, a probability for the bot, a gate or an order (R03/R04/R25).
 */
import type { Side } from "./match-integrity";

export interface MoneyReadInput {
  teamA: string;
  teamB: string;
  /** Directional money observed (USD) toward each side, whole match so far. */
  overall: { A: number; B: number };
  /** Last 15 minutes. */
  last15: { A: number; B: number };
  /** Series price of team A when monitoring started, and now (0-1), when known. */
  priceOpenA: number | null;
  priceNowA: number | null;
  /** Best ask now for each side (0-1), from the live book. */
  askA: number | null;
  askB: number | null;
  /** 7x Elo champion probability for team A (display only), when recorded. */
  eloA: number | null;
  /** Suspicious wallets currently holding each side. */
  suspiciousOn: { A: number; B: number };
  /** Integrity index 0-100. */
  score: number;
  /** In play: the pregame Elo and the price move already include the live score, so they are context, not a check. */
  live?: boolean;
}

export interface MoneyCheck { ok: boolean | null; text: string }
export interface MoneyRead {
  side: Side | null;
  /** Side with more money even when the read is "dividido" (never a recommendation). */
  lean: Side | null;
  strength: "forte" | "moderada" | "fraca" | "dividido" | "sem_dados";
  headline: string;
  share: number | null;
  /** Fair decimal odds of the side from the Elo (1 / p) and edge in percentage points vs the ask. */
  fairOdds: number | null;
  edgePp: number | null;
  oddsNow: number | null;
  checks: MoneyCheck[];
}

export const MIN_READ_USD = 300;
const pp = (x: number) => Math.round(x * 100);

export function moneyRead(i: MoneyReadInput): MoneyRead {
  const total = i.overall.A + i.overall.B;
  const name = (s: Side) => (s === "A" ? i.teamA : i.teamB);
  if (!(total >= MIN_READ_USD)) {
    return { side: null, lean: null, strength: "sem_dados", headline: "Pouco dinheiro observado até agora", share: null, fairOdds: null, edgePp: null, oddsNow: null,
      checks: [{ ok: null, text: `Menos de US$ ${MIN_READ_USD} em operações observadas: ainda não há leitura.` }] };
  }
  const side: Side = i.overall.A >= i.overall.B ? "A" : "B";
  const share = Math.max(i.overall.A, i.overall.B) / total;
  const other: Side = side === "A" ? "B" : "A";
  const checks: MoneyCheck[] = [];
  checks.push({ ok: share >= 0.7, text: `${pp(share)}% do dinheiro observado foi para ${name(side)}` });

  const t15 = i.last15.A + i.last15.B;
  if (t15 >= 100) {
    const s15: Side = i.last15.A >= i.last15.B ? "A" : "B";
    const sh15 = Math.max(i.last15.A, i.last15.B) / t15;
    checks.push(s15 === side
      ? { ok: sh15 >= 0.6, text: `Últimos 15 min: ${pp(sh15)}% continua em ${name(side)}` }
      : { ok: false, text: `Últimos 15 min: o dinheiro virou para ${name(other)} (${pp(sh15)}%)` });
  } else {
    checks.push({ ok: null, text: "Últimos 15 min: quase nada entrou" });
  }

  const sOn = i.suspiciousOn[side], sOff = i.suspiciousOn[other];
  if (sOn || sOff) checks.push({ ok: sOn > sOff, text: `Carteiras suspeitas: ${sOn} em ${name(side)}, ${sOff} em ${name(other)}` });

  const ask = side === "A" ? i.askA : i.askB;
  const oddsNow = ask && ask > 0 && ask < 1 ? Math.round((1 / ask) * 100) / 100 : null;
  const pSide = i.eloA == null ? null : side === "A" ? i.eloA : 1 - i.eloA;
  const fairOdds = pSide && pSide > 0 ? Math.round((1 / pSide) * 100) / 100 : null;
  const edgePp = !i.live && pSide != null && ask ? Math.round((pSide - ask) * 1000) / 10 : null;
  if (edgePp != null) checks.push({ ok: edgePp >= 0, text: `Elo do 7x: ${pp(pSide!)}% para ${name(side)}; o preço pede ${pp(ask!)}% (${edgePp >= 0 ? "+" : ""}${edgePp.toLocaleString("pt-BR")} pp)` });
  else if (i.live && pSide != null) checks.push({ ok: null, text: `Elo do 7x antes do jogo: ${pp(pSide)}% para ${name(side)} (não considera o placar ao vivo)` });

  if (i.priceOpenA != null && i.priceNowA != null) {
    const moved = side === "A" ? i.priceNowA - i.priceOpenA : i.priceOpenA - i.priceNowA;
    if (i.live) { if (Math.abs(moved) >= 0.05) checks.push({ ok: null, text: `Preço de ${name(side)} ${moved > 0 ? "subiu" : "caiu"} ${pp(Math.abs(moved))} pp desde o início do monitor (inclui o placar)` }); }
    else if (moved >= 0.1) checks.push({ ok: false, text: `O preço de ${name(side)} já subiu ${pp(moved)} pp: boa parte da vantagem já está no preço` });
    else if (moved <= -0.05) checks.push({ ok: true, text: `O preço de ${name(side)} não acompanhou o dinheiro (${pp(moved)} pp)` });
  }
  checks.push({ ok: i.score >= 40, text: i.score >= 40 ? "Padrões do dinheiro fora do comum (leitura em 3 fases)" : "Padrões do dinheiro dentro do comum" });

  const good = checks.filter((c) => c.ok === true).length, bad = checks.filter((c) => c.ok === false).length;
  let strength: MoneyRead["strength"];
  if (share < 0.6) strength = "dividido";
  else if (share >= 0.7 && good >= 3 && bad <= 1 && !(edgePp != null && edgePp < -3)) strength = "forte";
  else if (good > bad) strength = "moderada";
  else strength = "fraca";
  const headline = strength === "dividido" ? `Dinheiro dividido entre ${i.teamA} e ${i.teamB}`
    : strength === "forte" ? `Dinheiro concentrado em ${name(side)}`
    : strength === "moderada" ? `Dinheiro inclinado para ${name(side)}`
    : `Sinal fraco em ${name(side)}: os fatos se contradizem`;
  return { side: strength === "dividido" ? null : side, lean: side, strength, headline, share, fairOdds, edgePp, oddsNow, checks };
}
