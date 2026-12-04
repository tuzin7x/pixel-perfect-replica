import type { SevenXEvidence, SevenXMode } from "./sevenx-signal.ts";
import { observedSevenXFills, summarizeSevenXWallets, type SevenXWalletFill } from "./sevenx-wallet-review.ts";

type PlayedMap = { name: string; score1: number; score2: number; complete: boolean };
type Round = {
  map: string;
  number: number;
  winner: "A" | "B";
  observedAt: number;
  manAdvantageForLoser: number | null;
  equipmentRatioForLoser: number | null;
};

type ReviewInput = {
  teamA: string;
  teamB: string;
  winner: "A" | "B";
  resultObservedAt: number;
  reviewAt: number;
  maps: readonly PlayedMap[];
  rounds: readonly Round[];
  market: { amountA: number; amountB: number; observedAt: number } | null;
  walletFills?: readonly SevenXWalletFill[];
  fix: { observedAt: number; level: string; reasons: readonly string[] } | null;
  signals: readonly {
    mode: SevenXMode;
    side: "A" | "B";
    recordedAt: number;
    conditionId?: string;
    entryEvidence: readonly SevenXEvidence[];
  }[];
};

/** Factual postgame summary. These facts are never used to regenerate an old signal. */
export function reviewSevenXMatch(input: ReviewInput) {
  const { resultObservedAt, reviewAt, maps, rounds, signals, market, fix } = input;
  if (!Number.isFinite(resultObservedAt) || !Number.isFinite(reviewAt) || resultObservedAt > reviewAt) {
    throw new Error("Resultado ainda indisponível");
  }
  const evidence: SevenXEvidence[] = [];
  const winner = input.winner === "A" ? input.teamA : input.teamB;
  const completedMaps = maps.filter(map => map.complete && map.name.trim() && map.score1 !== map.score2 &&
    [map.score1, map.score2].every(score => Number.isInteger(score) && score >= 0));
  for (const map of completedMaps) {
    evidence.push({ source: "cito", observedAt: resultObservedAt,
      description: `${map.name}: ${input.teamA} ${map.score1}–${map.score2} ${input.teamB}.` });
  }

  const validRounds = rounds.filter(round => Number.isFinite(round.observedAt) && round.observedAt <= reviewAt);
  const sameRound = new Map<string, Round>();
  for (const round of validRounds) {
    const key = `${round.map}:${round.number}`;
    if (round.observedAt >= (sameRound.get(key)?.observedAt ?? -Infinity)) sameRound.set(key, round);
  }
  const swings = Array.from(sameRound.values()).filter(round =>
    (round.manAdvantageForLoser ?? 0) >= 2 && (round.equipmentRatioForLoser ?? 0) >= 1.25);
  for (const round of swings) {
    const won = round.winner === "A" ? input.teamA : input.teamB;
    evidence.push({ source: "cito", observedAt: round.observedAt, description:
      `${won} venceu o round ${round.number} em ${round.map} após o adversário ter vantagem registrada de jogadores e equipamento.` });
  }

  if (market && Number.isFinite(market.observedAt) && market.observedAt <= reviewAt &&
      [market.amountA, market.amountB].every(amount => Number.isFinite(amount) && amount >= 0)) {
    evidence.push({ source: "polymarket", observedAt: market.observedAt, description:
      `Fluxo observado: US$ ${market.amountA.toFixed(2)} em ${input.teamA} e US$ ${market.amountB.toFixed(2)} em ${input.teamB}.` });
  }
  if (fix && Number.isFinite(fix.observedAt) && fix.observedAt <= reviewAt) {
    for (const reason of fix.reasons.filter(reason => reason.trim())) {
      evidence.push({ source: "fix", observedAt: fix.observedAt, description: reason });
    }
  }
  const walletFills = observedSevenXFills(input.walletFills ?? [], reviewAt);
  const wallets = summarizeSevenXWallets(walletFills);
  if (wallets.fills) {
    evidence.push({ source: "polymarket", observedAt: walletFills.at(-1)!.observedAt, description:
      `${wallets.fills} operações registradas na partida. Compras: US$ ${wallets.volume.A.bought.toFixed(2)} em ${input.teamA} e US$ ${wallets.volume.B.bought.toFixed(2)} em ${input.teamB}.` });
  }
  const citoEvidence = evidence.filter(item => item.source === "cito");
  const signalResults = signals.map(signal => {
    const won = signal.side === input.winner;
    const pickedTeam = signal.side === "A" ? input.teamA : input.teamB;
    const pickedMapWins = completedMaps.filter(map => signal.side === "A" ? map.score1 > map.score2 : map.score2 > map.score1).length;
    const otherMapWins = completedMaps.length - pickedMapWins;
    const predictedRoundSwings = swings.filter(round => round.observedAt >= signal.recordedAt && round.winner === signal.side).length;
    const opponentRoundSwings = swings.filter(round => round.observedAt >= signal.recordedAt && round.winner !== signal.side).length;
    const summary = [`${won ? "Acerto" : "Erro"}: o palpite foi ${pickedTeam}, e ${winner} venceu a série.`];
    if (completedMaps.length) {
      summary.push(`A Cito registrou ${pickedMapWins} mapa(s) ganho(s) pelo time do palpite e ${otherMapWins} pelo adversário.`);
    }
    if (predictedRoundSwings || opponentRoundSwings) {
      summary.push(`Após o sinal, o time do palpite virou ${predictedRoundSwings} round(s) com desvantagem registrada de jogadores e equipamento. O adversário virou ${opponentRoundSwings}.`);
    }
    if (!citoEvidence.length) summary.push("A Cito ainda não forneceu os mapas ou os rounds decisivos para detalhar o resultado.");
    const marketFills = signal.conditionId ? walletFills.filter(fill => fill.conditionId === signal.conditionId) : walletFills;
    const before = summarizeSevenXWallets(marketFills.filter(fill => fill.observedAt <= signal.recordedAt));
    const after = summarizeSevenXWallets(marketFills.filter(fill => fill.observedAt > signal.recordedAt));
    return {
      mode: signal.mode, won, pickedTeam, winner, summary, citoEvidence,
      walletFlow: { scope: signal.conditionId ? "mercado" : "partida", before, after },
      originalEvidence: signal.entryEvidence.filter(item =>
        Number.isFinite(item.observedAt) && item.observedAt <= signal.recordedAt),
    };
  });
  return {
    winner, evidence, wallets,
    coverage: { maps: completedMaps.length, rounds: sameRound.size, market: evidence.some(item => item.source === "polymarket") },
    anomalies: swings.length,
    signalResults,
  };
}
