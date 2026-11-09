import { describe, expect, it } from "vitest";
import { pickPendingText } from "./match-card";

const base = { hasPick: false, eligible: true, teamsKnown: true, hasInsight: false, insightLoading: false, side: false, lean: null };

describe("pickPendingText", () => {
  it("a fixture without both teams is a plain dash, never loading or unavailable", () => {
    expect(pickPendingText({ ...base, teamsKnown: false })).toBe("—");
    expect(pickPendingText({ ...base, teamsKnown: false, insightLoading: true })).toBe("—");
  });
  it("loading only while a request is in flight; otherwise unavailable", () => {
    expect(pickPendingText({ ...base, insightLoading: true })).toBe("Analisando histórico…");
    expect(pickPendingText(base)).toBe("Análise indisponível");
  });
  it("keeps abstention, lean and pick states", () => {
    expect(pickPendingText({ ...base, hasInsight: true })).toBe("—");
    expect(pickPendingText({ ...base, hasInsight: true, lean: "X" })).toBe("Tendência: X · não validada");
    expect(pickPendingText({ ...base, hasPick: true })).toBeNull();
  });
});
