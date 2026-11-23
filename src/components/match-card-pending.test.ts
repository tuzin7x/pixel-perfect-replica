import { describe, expect, it, vi } from "vitest";
import { pickPendingText } from "./match-card";

// These tests cover the board states of a running bot; the p14 pause has its own tests (publication-state).
vi.mock("@/lib/bot-pause", () => ({ BOT_PICKS_PAUSED: false }));

const kickoffMs = Date.parse("2026-11-14T08:00:00Z");
const base = { hasPick: false, eligible: true, teamsKnown: true, hasInsight: false, insightLoading: false, side: false, lean: null, kickoffMs };

describe("pickPendingText", () => {
  it("a fixture without both teams is a plain dash, never loading or unavailable", () => {
    expect(pickPendingText({ ...base, teamsKnown: false })).toBe("—");
    expect(pickPendingText({ ...base, teamsKnown: false, insightLoading: true })).toBe("—");
  });
  it("loading only while a request is in flight; otherwise unavailable", () => {
    expect(pickPendingText({ ...base, insightLoading: true })).toBe("Analisando histórico…");
    expect(pickPendingText(base)).toBe("Análise indisponível");
  });
  it("audit Z3: with a reading, the text is the publication state, not a blanket 'Skippar'", () => {
    const read = { ...base, hasInsight: true };
    expect(pickPendingText({ ...read, now: kickoffMs - 5 * 3600_000 })).toBe("Aguardando janela");
    expect(pickPendingText({ ...read, now: kickoffMs - 2 * 3600_000 })).toBe("Aguardando registro");
    expect(pickPendingText({ ...read, now: kickoffMs - 2 * 3600_000, priceReadFailed: true })).toBe("Falha na leitura de odds");
    expect(pickPendingText({ ...read, now: kickoffMs - 1800_000, ledger: { kind: "abstained", cause: "no_polymarket_odd", unavailable: [] } })).toBe("Sem odd · sem palpite");
    expect(pickPendingText({ ...read, now: kickoffMs - 1800_000, ledger: { kind: "abstained", cause: "decided", unavailable: [] } })).toBe("Skippar");
    expect(pickPendingText({ ...read, now: kickoffMs + 60_000 })).toBe("Sem palpite registrado");
    expect(pickPendingText({ ...base, hasPick: true })).toBeNull();
  });
});
