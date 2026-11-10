/**
 * Picks ALREADY recorded in the ledger, shown with the first screen of the Painel
 * (performance v2, 2026-11-10) instead of only after the whole dossier arrives.
 *
 * For each open fixture whose `pregame_opinions` row is a counted pick, this builds an
 * otherwise EMPTY dossier that carries only `frozenBotPick`: the very field the real dossier
 * fills from the same row with the same `frozenBotPickFromOpinion`. Cards, highlights and the
 * value reading then go through their usual code (`botPickVisual` renders a frozen ledger pick
 * before anything else), so the early pick and the dossier's pick are the same by construction.
 * R18: display of the frozen row only. Nothing is derived, no side/tier/gate is chosen here
 * (no assessment, no form, no ML/ensemble forecast: those wait for the dossier), and a fixture
 * without a counted ledger row gets no entry at all.
 */
import type { FormSummary, PregameInsight } from "./engine/pregame";
import { frozenBotPickFromOpinion, type FrozenBotOpinion, type FrozenBotPick, type FrozenFixture } from "./frozen-bot-pick";

const noForm = (): FormSummary => ({
  played: 0, wins: 0, losses: 0, lastFive: [],
  last30Days: { played: 0, wins: 0 }, last90Days: { played: 0, wins: 0 }, trend: "insufficient",
});

/** A dossier with nothing in it but the pick frozen in the ledger. */
export function ledgerOnlyInsight(frozen: FrozenBotPick): PregameInsight {
  return {
    type: "insufficient", pickTeamId: null, pickTeamName: null, title: "", reason: "",
    probability1: null, confidenceLabel: "", evidence: [], strengths: [], risks: [],
    form1: noForm(), form2: noForm(), h2h: { total: 0, team1Wins: 0, team2Wins: 0 },
    rank1: null, rank2: null, rankingDate: null, rankingSource: null,
    frozenBotPick: frozen,
  };
}

export function recordedInsights(
  matches: readonly FrozenFixture[],
  opinions: Readonly<Record<string, FrozenBotOpinion>> | null | undefined,
  now: number,
): Map<string, PregameInsight> {
  const out = new Map<string, PregameInsight>();
  if (!opinions) return out;
  for (const m of matches) {
    const frozen = frozenBotPickFromOpinion(opinions[m.id], m, now);
    // Only ledger tiers render as the 7x pick (same rule as `botPickVisual`).
    if (frozen?.basis) out.set(m.id, ledgerOnlyInsight(frozen));
  }
  return out;
}

/** The dossier always wins over the early ledger-only entry of the same fixture. */
export function withDossiers(
  recorded: ReadonlyMap<string, PregameInsight>,
  dossiers: Readonly<Record<string, PregameInsight>>,
): Map<string, PregameInsight> {
  const out = new Map(recorded);
  for (const [id, insight] of Object.entries(dossiers)) out.set(id, insight);
  return out;
}

/**
 * What the Painel knows about each fixture at this moment: the ledger picks recorded up to NOW
 * (a row "recorded" after the clock is refused by `frozenBotPickFromOpinion`, the same integrity
 * rule the dossier applies), under the dossiers already received. The board calls only this, so
 * the clock it reads is the real one (pinned in recorded-insights.test.ts).
 */
export function boardInsightsNow(
  matches: readonly FrozenFixture[],
  opinions: Readonly<Record<string, FrozenBotOpinion>> | null | undefined,
  dossiers: Readonly<Record<string, PregameInsight>>,
): Map<string, PregameInsight> {
  return withDossiers(recordedInsights(matches, opinions, Date.now()), dossiers);
}
