import { describe, expect, it } from "vitest";
import { ledgerPickVisual } from "./bot-pick-presentation";
import { buildPickReport } from "./engine/pick-report";
import { OFFICIAL_BASES, frozenBotPickFromOpinion } from "./frozen-bot-pick";
import { KIND_LABEL, recordedOpinionProbability, statsByKind } from "./opinion-ledger-view";
import { ledgerPickDisplay, pickDisplay } from "./pick-display";

/** Policy p11 (owner, 2026-11-14): a recorded lean is an official pick, shown in the same cell but never as
 * "qualified", with a % only when it came from a model with the sample gate met (R15). */
const now = Date.parse("2026-11-15T06:00:00Z");
const match = { id: "m1", team1_id: "A", team2_id: "B" };
const op = (inputs: Record<string, unknown>, picked = "A") => ({
  match_id: "m1", team1_id: "A", team2_id: "B", picked_team_id: picked, scheduled_at: "2026-11-15T08:00:00Z",
  recorded_at: "2026-11-15T05:00:00Z", kind: "recorded_model", basis: "lean", outcome: "pending", inputs: { policyVersion: "p11-2026-11-14", ...inputs },
});

describe("policy p11 lean: display and ledger", () => {
  it("is an official recorded basis everywhere (frozen pick, ledger probability, kind groups)", () => {
    expect(OFFICIAL_BASES.has("lean")).toBe(true);
    const f = frozenBotPickFromOpinion(op({ probability1: 0.512, leanSource: "elo", leanShowPercent: true }), match, now);
    expect(f).toMatchObject({ side: "team1", basis: "lean", percent: 51.2 });
    expect(recordedOpinionProbability({ ...op({ probability1: 0.512 }) }, now)).toBeCloseTo(0.512, 6);
    expect(KIND_LABEL["lean"]).toBe("Inclinação (p11)");
    expect(statsByKind([]).map(k => k.kind)).toContain("lean");
  });

  it("R15: no % when the lean is form-based or below the sample gate; the side is still the pick", () => {
    const form = frozenBotPickFromOpinion(op({ probability1: null, leanSource: "form", leanShowPercent: false, formP1: 0.53 }), match, now);
    expect(form).toMatchObject({ side: "team1", basis: "lean", percent: null, probability: null });
    const thin = frozenBotPickFromOpinion(op({ probability1: 0.45, leanSource: "elo", leanShowPercent: false }, "B"), match, now);
    expect(thin).toMatchObject({ side: "team2", basis: "lean", percent: null });
  });

  it("same cell, honest label: kind 'lean', never 'Palpite Qualificado'/'validated', tier 'lean'", () => {
    const f = frozenBotPickFromOpinion(op({ probability1: 0.47, leanSource: "elo", leanShowPercent: true }, "B"), match, now)!;
    const v = ledgerPickVisual(f, "Spirit", "FURIA");
    expect(v).toMatchObject({ name: "FURIA", kind: "lean", percent: 53 });
    expect(v.title).toContain("Inclinação (regra p11)");
    expect(v.title).toContain("odds nunca escolhem");
    const d = ledgerPickDisplay(pickDisplay(null), { side: "team2", kind: v.kind });
    expect(d).toMatchObject({ side: "team2", tier: "lean", label: "Inclinação (p11)" });
  });

  it("the explainer names the lean and its real model (an ensemble lean is never shown as the Elo)", () => {
    const fx = { id: "m1", team1_id: "A", team2_id: "B", team1Name: "Spirit", team2Name: "FURIA", status: "upcoming", scheduled_at: "2026-11-15T08:00:00Z" };
    const r = buildPickReport({ ...op({ probability1: 0.44, leanSource: "ensemble", leanShowPercent: true, eloProbability1: 0.505, ensembleP1: 0.44 }, "B"),
      reference_odds: 1.92, reference_odds_source: "Polymarket CLOB", reference_odds_captured_at: "2026-11-15T05:00:00Z" } as any, fx, now);
    expect(r).toMatchObject({ status: "pick", team: "FURIA", basis: "lean" });
    expect(r.paragraphs[0]).toContain("inclinação da regra p11");
    const elo = r.signals.find(s => s.family === "Elo de séries")!;
    expect(elo.pickedSideProbability).toBeCloseTo(0.495, 6);          // 1 - 0.505, not the ensemble's 0.56
    expect(r.signals.find(s => s.family === "ensemble")!.pickedSideProbability).toBeCloseTo(0.56, 6);
  });
});

describe("evidence shown under a recorded lean (owner report 2026-11-15)", () => {
  it("uses the rubric graded for the recorded side, never the 'no side' grade", () => {
    const g = (level: 0 | 1 | 2 | 3, why: string) => ({ level, label: "x", reasons: [why] });
    const derived = { ...pickDisplay(null), evidence: g(0, "Nenhuma equipe escolhida: ..."),
      evidenceIfChosen: { team1: g(3, "lado 1 graduado"), team2: g(2, "lado 2 graduado") } };
    const d = ledgerPickDisplay(derived as any, { side: "team1", kind: "lean" });
    expect(d).toMatchObject({ side: "team1", tier: "lean", level: 3 });
    expect(d.evidence?.reasons).toEqual(["lado 1 graduado"]);
    // without per-side grades (old cached assessment) it stays as before
    const old = ledgerPickDisplay({ ...pickDisplay(null) }, { side: "team2", kind: "lean" });
    expect(old).toMatchObject({ side: "team2", tier: "lean", level: 0 });
  });
});

describe("history rows (owner report 2026-11-15)", () => {
  it("a lean row is labelled as a lean, never 'Palpite Qualificado'", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/pregame-opinion-history.tsx", "utf8");
    expect(src).toContain('r.basis==="lean"?"7x Bot · Inclinação (baixa confiança)":"7x Bot · Palpite Qualificado"');
  });
});
