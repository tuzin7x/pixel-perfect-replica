import { describe, expect, it } from "vitest";
import { suspicionAlerts } from "./alerts.server";

describe("alert center: suspicion alerts", () => {
  it("alerts once per level reached, never for the same level twice or for a drop", () => {
    const rows = [
      { match_id: "m", as_of: "2026-11-23T10:00:00Z", verdict: "alta", score: 50 },
      { match_id: "m", as_of: "2026-11-23T10:10:00Z", verdict: "alta", score: 55 },
      { match_id: "m", as_of: "2026-11-23T10:20:00Z", verdict: "extremamente_alta", score: 80 },
      { match_id: "m", as_of: "2026-11-23T10:30:00Z", verdict: "alta", score: 60 },
    ];
    const a = suspicionAlerts(rows, new Map([["m", "A x B"]]));
    expect(a.map((x) => x.key)).toEqual(["suspeita:m:alta", "suspeita:m:extremamente_alta"]);
    expect(a[1]!.priority).toBe(1);
    expect(a[0]!.title).toMatch(/A x B/);
    expect(a[0]!.detail).toMatch(/Não é prova/);
  });
});

import { groupWalletMoves, scoreRiseAlerts, type WalletMove } from "./alerts.server";

describe("alert grouping and score rises (7x NEXT seção 9)", () => {
  const mv = (id: string, wallet: string, at: number, usd = 1000): WalletMove => ({ id, wallet, walletLabel: wallet, matchId: "m1", condition: null, at, usd, kind: "Compra grande", score: 50, fresh: false });
  it("groups moves of one wallet in one match within 30 minutes", () => {
    const g = groupWalletMoves([mv("a", "w1", 0), mv("b", "w1", 10 * 60_000), mv("c", "w1", 45 * 60_000), mv("d", "w2", 5 * 60_000)]);
    expect(g.map((x) => x.map((m) => m.id))).toEqual([["a", "b"], ["d"], ["c"]]);
  });
  it("alerts a rise of 15+ points between two checks, once per hour", () => {
    const t = Date.parse("2026-11-23T10:00:00Z");
    const rows = [
      { match_id: "m", as_of: new Date(t).toISOString(), verdict: "baixa", score: 10 },
      { match_id: "m", as_of: new Date(t + 60_000).toISOString(), verdict: "moderada", score: 30 },
      { match_id: "m", as_of: new Date(t + 120_000).toISOString(), verdict: "alta", score: 50 },
      { match_id: "m", as_of: new Date(t + 3 * 3_600_000).toISOString(), verdict: "alta", score: 55 },
    ];
    const out = scoreRiseAlerts(rows, new Map([["m", "A x B"]]));
    expect(out).toHaveLength(1);
    expect(out[0]!.title).toContain("de 10 para 30");
  });
});
