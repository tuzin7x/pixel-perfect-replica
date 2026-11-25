import { describe, expect, it } from "vitest";
import { blockedFor, groupLine, groupsOf, learn, oddBucket, wilsonUpper, type LearnRow } from "./bot-learning";

const row = (o: Partial<LearnRow>): LearnRow => ({ price: 0.5, won: true, stakeUsd: 100, feeUsd: 0, stage: "pre", tier: "c", elite: null, nova: null, ...o });

describe("bot learning aprendizado-v1 (owner 2026-11-25)", () => {
  it("groups by odd, moment, tier and, when known, elite / new account", () => {
    expect(oddBucket(0.7)).toBe("odd 1,30–1,59");
    expect(oddBucket(0.3)).toBe("odd 3,00+");
    expect(groupsOf(row({ elite: true, nova: false })).map((g) => g.key)).toEqual(["odd:odd 2,00–2,99", "stage:pre", "tier:Tier 3", "elite:1", "nova:0"]);
  });
  it("blocks a group only with 12+ results losing beyond chance", () => {
    const losing = Array.from({ length: 12 }, (_, i) => row({ won: i < 2, stage: "live" })); // 2/12 at 50%
    const g = learn(losing).find((x) => x.key === "stage:live")!;
    expect(g.blocked).toBe(true);
    expect(wilsonUpper(2, 12)).toBeLessThan(0.48);
    expect(learn(losing.slice(0, 11)).find((x) => x.key === "stage:live")!.blocked).toBe(false);
    const fair = Array.from({ length: 12 }, (_, i) => row({ won: i < 5 })); // 5/12 at 50%: could be chance
    expect(learn(fair).find((x) => x.key === "stage:pre")!.blocked).toBe(false);
    expect(blockedFor(learn(losing), row({ stage: "live" })).map((x) => x.key)).toContain("stage:live");
    expect(blockedFor(learn(losing), row({ stage: "pre", tier: "a", price: 0.7 }))).toEqual([]);
  });
  it("plain line", () => {
    const g = learn(Array.from({ length: 12 }, (_, i) => row({ won: i < 2, stage: "live" }))).find((x) => x.key === "stage:live")!;
    expect(groupLine(g)).toBe("entrada ao vivo: 2/12 acertos (mercado dava 50%) · ROI −67% · BLOQUEADO");
  });
});
