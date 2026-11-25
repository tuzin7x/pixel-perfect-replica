import { describe, expect, it } from "vitest";
import { eliteReference, normTeam, opProfile, opSimilarity, parseCsTitle, rankCandidates, referenceLine, type MatchInfo, type MatchLookup, type PublicTrade } from "./elite-candidates";

const T0 = 1_790_000_000;
const MATCHES: Record<string, MatchInfo> = {
  "a|b": { matchId: "m1", tier: "c", tournament: "CCT Europe" },
  "c|d": { matchId: "m2", tier: "b", tournament: "ESEA Advanced" },
  "e|f": { matchId: "m3", tier: "s", tournament: "IEM Major" },
  "g|h": { matchId: "m4", tier: "s", tournament: "BLAST Premier" },
};
const lookup: MatchLookup = (pair) => (pair ? MATCHES[pair] ?? null : null);
const tr = (n: number, title: string, o: Partial<PublicTrade> = {}): PublicTrade[] =>
  Array.from({ length: n }, (_, i) => ({ title, side: "BUY", size: 300, price: 0.45, timestamp: T0 + i * 3600, ...o }));
const lowTier = () => [...tr(15, "Counter-Strike: A vs B (BO3) - CCT Europe"), ...tr(15, "Counter-Strike: C vs D - Map 1 Winner")];
const tierS = () => [...tr(15, "Counter-Strike: E vs F (BO3) - IEM Major"), ...tr(15, "Counter-Strike: G vs H (BO3) - BLAST")];

describe("elite candidates by operational profile (owner 2026-11-25, v2)", () => {
  it("parses CS titles: market kind and team pair", () => {
    expect(parseCsTitle("Counter-Strike: Team Spirit vs FaZe Clan (BO3) - IEM")).toMatchObject({ cs: true, kind: "serie", pair: "fazeclan|spirit" });
    expect(parseCsTitle("Counter-Strike: A vs B - Map 2 Winner").kind).toBe("mapa");
    expect(parseCsTitle("Will X win the election?").cs).toBe(false);
    expect(normTeam("ENCE Esports")).toBe("ence");
    expect(normTeam("Gaming")).toBe("gaming");
  });
  it("profiles where a wallet bets (tiers, tournaments, matches, kinds)", () => {
    const p = opProfile([...lowTier(), ...tr(10, "Will X win the election?", { size: 10 })], lookup)!;
    expect(p.csShare).toBeGreaterThan(0.9);
    expect(p.tiers.c + p.tiers.b).toBeCloseTo(1, 5);
    expect(Object.keys(p.matches).sort()).toEqual(["m1", "m2"]);
    expect(p.kinds.mapa).toBeCloseTo(0.5, 5);
    expect(opProfile(tr(3, "Counter-Strike: A vs B"), lookup)).toBeNull();
  });
  it("same games and tiers score high; a tier S bettor with similar numbers is pushed down", () => {
    const elite = eliteReference([opProfile(lowTier(), lookup)!])!;
    const twin = opProfile(lowTier().map((t) => ({ ...t, size: 50 })), lookup)!; // much smaller stakes: numbers differ, profile same
    const sHeavy = opProfile(tierS(), lookup)!; // same stakes and prices as the elite, other games
    const a = opSimilarity(twin, elite), b = opSimilarity(sHeavy, elite);
    expect(a.score).toBeGreaterThanOrEqual(85);
    expect(b.tierSHeavy).toBe(true);
    expect(b.score).toBeLessThan(30);
    expect(referenceLine(elite)).toMatch(/Tier 3/);
  });
  it("never suggests an elite wallet, a wallet with few trades or one outside CS", () => {
    const elite = eliteReference([opProfile(lowTier(), lookup)!])!;
    const good = opProfile(lowTier(), lookup)!;
    const out = rankCandidates([
      { address: "0xA", profile: good, sharedMarkets: 3 },
      { address: "0xE", profile: good, sharedMarkets: 5 },
      { address: "0xF", profile: { ...good, trades: 10 }, sharedMarkets: 5 },
      { address: "0xN", profile: { ...good, csShare: 0.1 }, sharedMarkets: 5 },
    ], elite, new Set(["0xe"]));
    expect(out.map((c) => c.address)).toEqual(["0xa"]);
    expect(out[0]!.reasons.join(" ")).toMatch(/jogo\(s\) em comum/);
  });
});
