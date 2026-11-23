import { describe, expect, it } from "vitest";
import {
  PUBLICATION_DEADLINE_MS, PUBLICATION_LABEL, PUBLICATION_RECORD_WINDOW_MS, ledgerStateFromRow,
  publicationState, publicationTitle, publicationTitleForLabel, type PublicationState,
} from "./publication-state";
import { OPINION_ABSTAIN_DEFER_MS, OPINION_RECORD_WINDOW_MS } from "./pregame-opinions.server";

const kickoff = Date.parse("2026-11-14T08:00:00Z");
const base = { paused: false, hasPick: false, applicable: true, kickoffMs: kickoff, ledger: null, read: true, loading: false };
const at = (h: number) => kickoff - h * 3600_000;

describe("publication state (audit Z3)", () => {
  it("mirrors the recorder's windows exactly", () => {
    expect(PUBLICATION_RECORD_WINDOW_MS).toBe(OPINION_RECORD_WINDOW_MS);
    expect(PUBLICATION_DEADLINE_MS).toBe(OPINION_ABSTAIN_DEFER_MS);
  });

  it("waiting, a failed read and a decided abstention no longer look the same", () => {
    const s = (x: Partial<Parameters<typeof publicationState>[0]>) => publicationState({ ...base, now: at(5), ...x });
    expect(s({})).toBe("waiting_window");                         // T-5h: before the T-3h window
    expect(s({ now: at(2) })).toBe("waiting_record");             // inside the window, not recorded yet
    expect(s({ now: at(2), priceReadFailed: true })).toBe("price_read_failed");
    expect(s({ now: at(0.5) })).toBe("waiting_record");           // the next recorder run decides
    expect(s({ now: kickoff - 30_000 })).toBe("no_record");       // the recorder never writes in the last minute
    expect(s({ now: kickoff + 600_000 })).toBe("no_record");      // started without a record
    expect(s({ ledger: { kind: "abstained", cause: "no_polymarket_odd", unavailable: [] } })).toBe("abstained_no_odd");
    expect(s({ ledger: { kind: "abstained", cause: "unavailable", unavailable: ["ml"] } })).toBe("abstained_unavailable");
    expect(s({ ledger: { kind: "abstained", cause: "decided", unavailable: [] } })).toBe("abstained_decided");
    expect(s({ hasPick: true })).toBe("pick");
    expect(s({ applicable: false })).toBe("not_applicable");
    expect(s({ read: false, loading: true })).toBe("loading");
    expect(s({ read: false })).toBe("unavailable");
  });

  it("only a recorded pick is 'pick': a recorded abstention or a failed read is never one", () => {
    const states: PublicationState[] = ["waiting_window", "waiting_record", "price_read_failed", "abstained_no_odd", "abstained_unavailable",
      "abstained_decided", "abstained_unrecorded", "loading", "unavailable", "no_record", "not_applicable"];
    for (const st of states) expect(PUBLICATION_LABEL[st as Exclude<PublicationState, "pick">]).toBeTruthy();
    expect(publicationState({ ...base, now: at(2), ledger: { kind: "pick" } })).toBe("waiting_record"); // pick row but no visual = not shown
  });

  it("reads the abstention cause from the full inputs (server) and the flattened select (browser), never the side", () => {
    const full = { picked_team_id: null, outcome: "pending", inputs: { marketGate: { reason: "no_polymarket_odd", side: "team1" }, unavailable: [] } };
    expect(ledgerStateFromRow(full, false)).toEqual({ kind: "abstained", cause: "no_polymarket_odd", unavailable: [] });
    expect(JSON.stringify(ledgerStateFromRow(full, false))).not.toContain("team1");
    const flat = { picked_team_id: null, outcome: "pending", inputs: { gateReason: null, unavailable: ["ml", "ensemble", "bogus"] } };
    expect(ledgerStateFromRow(flat, false)).toEqual({ kind: "abstained", cause: "unavailable", unavailable: ["ml", "ensemble"] });
    // p10 rows always say what was missing ([] = all present): decided. Older rows do not: unknown, never "decided".
    expect(ledgerStateFromRow({ picked_team_id: null, inputs: { unavailable: [] } }, false)).toEqual({ kind: "abstained", cause: "decided", unavailable: [] });
    expect(ledgerStateFromRow({ picked_team_id: null, inputs: {} }, false)).toEqual({ kind: "abstained", cause: "unrecorded", unavailable: [] });
    expect(ledgerStateFromRow({ picked_team_id: null, inputs: { gateReason: null, unavailable: null } }, false)).toMatchObject({ cause: "unrecorded" });
    expect(publicationState({ ...base, now: kickoff - 600_000, ledger: { kind: "abstained", cause: "unrecorded", unavailable: [] } })).toBe("abstained_unrecorded");
    expect(publicationTitle("abstained_unrecorded")).toMatch(/não guarda/);
    expect(publicationTitle("abstained_unrecorded")).not.toMatch(/nenhum lado passou/);
    expect(ledgerStateFromRow({ picked_team_id: "t1", inputs: {} }, true)).toEqual({ kind: "pick" });
    // a picked row that does not count (legacy tier / integrity failure) is not an official answer
    expect(ledgerStateFromRow({ picked_team_id: "t1", inputs: {} }, false)).toBeNull();
    expect(ledgerStateFromRow({ picked_team_id: null, outcome: "void", inputs: {} }, false)).toBeNull();
    expect(ledgerStateFromRow(null, false)).toBeNull();
  });

  it("short labels fit the 360 px card line and every label has an explanation", () => {
    for (const [st, label] of Object.entries(PUBLICATION_LABEL)) {
      expect(label.length).toBeLessThanOrEqual(24);
      expect(publicationTitleForLabel(label)).toBe(publicationTitle(st as Exclude<PublicationState, "pick">));
    }
    expect(publicationTitle("abstained_unavailable", { kind: "abstained", cause: "unavailable", unavailable: ["ml", "elo"] })).toContain("(ML, Elo)");
    // A missing Elo can come from a short history: never claim it is not a lack of team data (review 2026-11-14).
    expect(publicationTitle("abstained_unavailable", { kind: "abstained", cause: "unavailable", unavailable: ["elo"] })).not.toMatch(/falta de (evidência|dados)/);
    expect(publicationTitle("waiting_window")).toContain("Ainda não é uma abstenção");
  });
});

describe("publication state under the p14 pause", () => {
  it("a fixture without a recorded row says the bot is paused; recorded rows keep their state", () => {
    const k = Date.UTC(2026, 10, 23, 18);
    const x = { hasPick: false, applicable: true, kickoffMs: k, now: k - 3600_000, ledger: null, read: true, loading: false };
    expect(publicationState(x)).toBe("paused");
    expect(publicationState({ ...x, hasPick: true })).toBe("pick");
    expect(publicationState({ ...x, ledger: { kind: "abstained", cause: "decided", unavailable: [] } })).toBe("abstained_decided");
    expect(publicationState({ ...x, applicable: false })).toBe("not_applicable");
    expect(PUBLICATION_LABEL.paused).toBe("Bot pausado");
  });
});
