/**
 * Audit Z2 (2026-11-14): a dossier computed or cached BEFORE the pick was recorded (server caches up to
 * INSIGHT_CACHE_MS, the board's pick memory, the persisted query cache) must never erase the valid
 * ledger pick. Uses only the Painel entry point (`boardInsightsNow`), so it also runs on the old code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { botPickVisual } from "./bot-pick-presentation";
import { frozenBotPickFromOpinion, type FrozenBotOpinion } from "./frozen-bot-pick";
import { mergePickMemory } from "./pick-memory";
import { boardInsightsNow, ledgerOnlyInsight } from "./recorded-insights";
import type { PregameInsight } from "./engine/pregame";

const now = Date.parse("2026-11-14T06:30:00Z");
const match = { id: "m1", team1_id: "spirit", team2_id: "mouz" };
const row: FrozenBotOpinion = {
  match_id: "m1", team1_id: "spirit", team2_id: "mouz", picked_team_id: "mouz",
  scheduled_at: "2026-11-14T08:00:00Z", recorded_at: "2026-11-14T05:02:00Z",
  kind: "recorded_model", basis: "model", outcome: "pending", inputs: { probability1: 0.38 },
};
/** A dossier computed at 04:58, before the recording: everything but a frozen pick. */
const staleDossier = (): PregameInsight => ({ ...ledgerOnlyInsight(frozenBotPickFromOpinion(row, match, now)!), frozenBotPick: null, title: "dossiê 04:58" });
const shown = (ins: PregameInsight | undefined, live = false) =>
  botPickVisual({ insight: ins, team1: "Spirit", team2: "MOUZ", live, eligible: true });

describe("a dossier never erases the valid ledger pick (audit Z2)", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
  afterEach(() => vi.useRealTimers());

  it("ledger row first, then a dossier cached before the recording: the pick stays", () => {
    const merged = boardInsightsNow([match], { m1: row }, { m1: staleDossier() });
    expect(shown(merged.get("m1"))).toMatchObject({ name: "MOUZ", percent: 62, kind: "validated" });
    // everything else still comes from the dossier
    expect(merged.get("m1")!.title).toBe("dossiê 04:58");
  });

  it("dossier first (no ledger row yet), then the row arrives on the next opinions refetch", () => {
    expect(shown(boardInsightsNow([match], {}, { m1: staleDossier() }).get("m1"))).toBeNull();
    expect(shown(boardInsightsNow([match], { m1: row }, { m1: staleDossier() }).get("m1"))).toMatchObject({ name: "MOUZ" });
  });

  it("the board's pick memory keeps the stale dossier when the refetch group fails: the pick stays", () => {
    const memory = mergePickMemory<PregameInsight>({ m1: staleDossier() }, undefined, ["m1"]);
    expect(shown(boardInsightsNow([match], { m1: row }, memory).get("m1"))).toMatchObject({ name: "MOUZ" });
  });

  it("the fixture going live keeps the recorded pick", () => {
    expect(shown(boardInsightsNow([match], { m1: row }, { m1: staleDossier() }).get("m1"), true)).toMatchObject({ name: "MOUZ" });
  });

  it("slots swapped after the dossier was computed: the same TEAM is shown, read on the current slots", () => {
    const old = { ...staleDossier(), frozenBotPick: frozenBotPickFromOpinion(row, match, now) }; // side team2 = MOUZ
    const swapped = { id: "m1", team1_id: "mouz", team2_id: "spirit" };
    const v = botPickVisual({ insight: boardInsightsNow([swapped], { m1: row }, { m1: old }).get("m1"), team1: "MOUZ", team2: "Spirit", live: false, eligible: true });
    expect(v).toMatchObject({ name: "MOUZ" });
  });

  it("an invalid ledger row is still rejected: recorded after kickoff, void, or a replaced team", () => {
    const late = { ...row, recorded_at: "2026-11-14T08:10:00Z" };
    expect(shown(boardInsightsNow([match], { m1: late }, { m1: staleDossier() }).get("m1"))).toBeNull();
    expect(shown(boardInsightsNow([match], { m1: { ...row, outcome: "void" } }, { m1: staleDossier() }).get("m1"))).toBeNull();
    const replaced = { id: "m1", team1_id: "spirit", team2_id: "falcons" };
    expect(shown(boardInsightsNow([replaced], { m1: row }, { m1: staleDossier() }).get("m1"))).toBeNull();
  });

  it("a stale dossier pick of a row whose team was replaced is dropped, not shown on the new opponent", () => {
    const old = { ...staleDossier(), frozenBotPick: frozenBotPickFromOpinion(row, match, now) };
    const replaced = { id: "m1", team1_id: "spirit", team2_id: "falcons" };
    const v = botPickVisual({ insight: boardInsightsNow([replaced], { m1: row }, { m1: old }).get("m1"), team1: "Spirit", team2: "Falcons", live: false, eligible: true });
    expect(v).toBeNull();
  });

  it("client clock behind the server: the dossier's own ledger pick is kept (no drop on clock alone)", () => {
    vi.setSystemTime(Date.parse(row.recorded_at) - 30_000);
    const server = { ...staleDossier(), frozenBotPick: frozenBotPickFromOpinion(row, match, Date.parse(row.recorded_at) + 60_000) };
    expect(shown(boardInsightsNow([match], { m1: row }, { m1: server }).get("m1"))).toMatchObject({ name: "MOUZ" });
  });

  it("a fresh dossier with the same frozen pick is returned untouched (same object)", () => {
    // as the server builds it: the same row read with the same rules (pick + ledger state)
    const fresh = { ...staleDossier(), frozenBotPick: frozenBotPickFromOpinion(row, match, now), ledgerState: { kind: "pick" as const } };
    expect(boardInsightsNow([match], { m1: row }, { m1: fresh }).get("m1")).toBe(fresh);
  });
});

describe("match page: the same rule through withLedgerPick / ledgerReading (audit Z2)", () => {
  it("grafts the ledger pick into a dossier without one and renders what recordedOpenPick renders", async () => {
    const { withLedgerPick, ledgerReading } = await import("./recorded-insights");
    const { recordedOpenPick } = await import("./closed-match-pick");
    const reading = ledgerReading(row, match, now);
    const merged = withLedgerPick(staleDossier(), reading);
    expect(shown(merged)).toEqual(recordedOpenPick(row, match, "Spirit", "MOUZ", now));
    expect(withLedgerPick(staleDossier(), null).frozenBotPick).toBeNull();
    expect(ledgerReading(undefined, match, now)).toBeNull();
    expect(ledgerReading({ ...row, picked_team_id: null, outcome: "pending", inputs: { unavailable: [] } }, match, now))
      .toMatchObject({ frozen: null, misfit: false, state: { kind: "abstained", cause: "decided", unavailable: [] } });
    expect(ledgerReading({ ...row, picked_team_id: null, outcome: "pending", inputs: {} }, match, now)!.state)
      .toEqual({ kind: "abstained", cause: "unrecorded", unavailable: [] });
    // review of audit Z3: a replaced team's row is "superseded", never a promise of a record to come
    expect(ledgerReading(row, { ...match, team2_id: "falcons" }, now)).toEqual({ frozen: null, misfit: true, state: { kind: "superseded" }, invalidated: true });
  });
  it("a replaced team reads 'Equipe trocada' on the card, never 'Aguardando registro' (review of audit Z3)", async () => {
    const { withLedgerPick, ledgerReading } = await import("./recorded-insights");
    const { pickPendingText } = await import("@/components/match-card");
    const replaced = { ...match, team2_id: "falcons" };
    const merged = withLedgerPick({ ...staleDossier(), ledgerState: { kind: "abstained", cause: "decided", unavailable: [] } }, ledgerReading(row, replaced, now));
    expect(merged.ledgerState).toEqual({ kind: "superseded" });
    expect(pickPendingText({ hasPick: false, eligible: true, teamsKnown: true, hasInsight: true, insightLoading: false,
      kickoffMs: Date.parse(row.scheduled_at), now, ledger: merged.ledgerState ?? null })).toBe("Equipe trocada");
  });
});

describe("an authoritative ledger row beats an older dossier's frozen pick (performance mission, 2026-11-14)", () => {
  const withPick = (): PregameInsight => ({ ...ledgerOnlyInsight(frozenBotPickFromOpinion(row, match, now)!), title: "dossiê com palpite" });
  it("a voided, abstained or non-counted row drops the dossier's pick; a settled row, a missing row or a future row does not", async () => {
    const { ledgerReading, withLedgerPick } = await import("./recorded-insights");
    expect(withPick().frozenBotPick).not.toBeNull();
    const drop = [{ ...row, outcome: "void" }, { ...row, picked_team_id: null, outcome: "pending", inputs: { unavailable: [] } },
      { ...row, picked_team_id: null, outcome: "abstained", inputs: {} }, { ...row, kind: "preliminary", basis: "form" }];
    for (const r of drop) expect(withLedgerPick(withPick(), ledgerReading(r as FrozenBotOpinion, match, now)).frozenBotPick, JSON.stringify(r).slice(0, 80)).toBeNull();
    const keep = [{ ...row, outcome: "won" }, { ...row, recorded_at: "2026-11-14T07:00:00Z" }];
    for (const r of keep) expect(withLedgerPick(withPick(), ledgerReading(r as FrozenBotOpinion, match, now)).frozenBotPick).not.toBeNull();
    expect(withLedgerPick(withPick(), null).frozenBotPick).not.toBeNull();             // nothing read: the dossier stands
    expect(withLedgerPick(withPick(), ledgerReading(row, match, now)).frozenBotPick).not.toBeNull(); // the valid pick itself
  });
});
