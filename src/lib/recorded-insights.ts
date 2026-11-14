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
import { ledgerStateFromRow, type LedgerState } from "./publication-state";
import { frozenBotPickFromOpinion, ledgerRowFitsFixture, type FrozenBotOpinion, type FrozenBotPick, type FrozenFixture } from "./frozen-bot-pick";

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

/** What the ledger says about ONE open fixture, read NOW against its current identity (audit Z2):
 * `frozen` is the counted ledger pick (null when there is none or the row fails integrity), `misfit`
 * marks a row that no longer belongs to the fixture as it is now (team replaced). */
export type LedgerReading = { frozen: FrozenBotPick | null; misfit: boolean; state?: LedgerState | null;
  /** The row read now says there is NO pick to show (voided, an abstention, a row that does not count):
   * an older dossier's frozen pick must not survive it (performance mission, 2026-11-14). */
  invalidated?: boolean };

export function ledgerReading(o: FrozenBotOpinion | null | undefined, match: FrozenFixture, now: number): LedgerReading | null {
  if (!o) return null;
  const frozen = o.outcome && o.outcome !== "pending" ? null : frozenBotPickFromOpinion(o, match, now);
  const misfit = !ledgerRowFitsFixture(o, match);
  const counted = frozen?.basis ? frozen : null;
  // Only ledger tiers render as the 7x pick (same rule as `botPickVisual`). The ledger state (Z3) needs
  // the row to belong to the fixture and to be recorded by now, like the pick.
  // A row of a replaced team is never an answer for this fixture, but it is not "waiting" either: the
  // recorder never writes the fixture again (review of audit Z3), so it reads as `superseded`.
  const recorded = Date.parse(o.recorded_at);
  const state: LedgerState | null = misfit ? { kind: "superseded" }
    : !(recorded <= now) ? null : ledgerStateFromRow(o, Boolean(counted));
  // Settled rows are not "open" answers (the closed path shows them); a row recorded after `now` (clock
  // skew) is not authoritative yet.
  const settled = o.outcome === "won" || o.outcome === "lost";
  const invalidated = misfit || o.outcome === "void" || (!settled && recorded <= now && !counted);
  return { frozen: counted, misfit, state, invalidated };
}

const samePick = (a: FrozenBotPick, b: FrozenBotPick) =>
  a.side === b.side && a.recordedAt === b.recordedAt && a.basis === b.basis && a.percent === b.percent && a.elite === b.elite;

/**
 * Audit Z2 (2026-11-14): the dossier wins for everything it carries, but a dossier computed or cached
 * BEFORE the pick was recorded (server caches up to INSIGHT_CACHE_MS, the board's pick memory, the
 * persisted query cache) has no frozen pick and used to ERASE the valid ledger pick of the fixture.
 * Rule: the ledger pick read now is the pick shown; a dossier pick of a row that no longer fits the
 * fixture (team replaced) is dropped. The returned object is the dossier itself when nothing changes.
 */
export function withLedgerPick(dossier: PregameInsight, ledger: LedgerReading | null | undefined): PregameInsight {
  let out = dossier;
  if (ledger?.frozen) {
    const own = dossier.frozenBotPick;
    if (!(own?.basis && samePick(own, ledger.frozen))) out = { ...out, frozenBotPick: ledger.frozen };
  } else if ((ledger?.misfit || ledger?.invalidated) && dossier.frozenBotPick) out = { ...out, frozenBotPick: null };
  // Z3: the ledger state read now (a recorded abstention and its cause) is never erased by an older dossier.
  if (ledger?.state && !sameState(dossier.ledgerState, ledger.state)) out = { ...out, ledgerState: ledger.state };
  else if (ledger?.misfit && !ledger.state && dossier.ledgerState) out = { ...out, ledgerState: null };
  return out;
}

const sameState = (a: LedgerState | null | undefined, b: LedgerState) =>
  !!a && a.kind === b.kind && (a.kind !== "abstained" ||
    (b.kind === "abstained" && a.cause === b.cause && a.unavailable.join() === b.unavailable.join()));

export function recordedInsights(
  matches: readonly FrozenFixture[],
  opinions: Readonly<Record<string, FrozenBotOpinion>> | null | undefined,
  now: number,
): Map<string, PregameInsight> {
  const out = new Map<string, PregameInsight>();
  if (!opinions) return out;
  for (const m of matches) {
    const r = ledgerReading(opinions[m.id], m, now);
    if (r?.frozen) out.set(m.id, { ...ledgerOnlyInsight(r.frozen), ledgerState: { kind: "pick" } });
  }
  return out;
}

/** The dossier replaces the early ledger-only entry of the same fixture, keeping its ledger pick (Z2). */
export function withDossiers(
  recorded: ReadonlyMap<string, PregameInsight>,
  dossiers: Readonly<Record<string, PregameInsight>>,
  readings?: ReadonlyMap<string, LedgerReading>,
): Map<string, PregameInsight> {
  const out = new Map(recorded);
  for (const [id, insight] of Object.entries(dossiers)) {
    const early = recorded.get(id)?.frozenBotPick;
    out.set(id, withLedgerPick(insight, readings?.get(id) ?? (early?.basis ? { frozen: early, misfit: false } : null)));
  }
  return out;
}

/**
 * What the Painel knows about each fixture at this moment: the ledger picks recorded up to NOW
 * (a row "recorded" after the clock is refused by `frozenBotPickFromOpinion`, the same integrity
 * rule the dossier applies), under the dossiers already received, which never erase them (Z2).
 * The board calls only this, so the clock it reads is the real one (pinned in recorded-insights.test.ts).
 */
export function boardInsightsNow(
  matches: readonly FrozenFixture[],
  opinions: Readonly<Record<string, FrozenBotOpinion>> | null | undefined,
  dossiers: Readonly<Record<string, PregameInsight>>,
): Map<string, PregameInsight> {
  const now = Date.now();
  const readings = new Map<string, LedgerReading>();
  if (opinions) for (const m of matches) {
    const r = ledgerReading(opinions[m.id], m, now);
    if (r) readings.set(m.id, r);
  }
  return withDossiers(recordedInsights(matches, opinions, now), dossiers, readings);
}
