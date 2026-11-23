import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { pageStrict } from "@/lib/research/model-lab.functions";

/** Fake PostgREST builder returning `total` rows in pages. */
const builder = (total: number) => () => ({
  range: async (from: number, to: number) => ({ data: Array.from({ length: Math.max(0, Math.min(total, to + 1) - from) }, (_, i) => ({ id: from + i })), error: null }),
});

describe("model lab reads (quant review round 2)", () => {
  it("reads every page below the cap", async () => {
    expect((await pageStrict(builder(2500), 20_000, "x")).length).toBe(2500);
  });
  it("fails with a visible error at the cap instead of truncating", async () => {
    await expect(pageStrict(builder(5000), 3000, "previsões gravadas")).rejects.toThrow(/acima do teto de 3000/);
  });
  it("filters champion + challengers and breaks page ties by id", () => {
    const src = readFileSync("src/lib/research/model-lab.functions.ts", "utf8");
    expect(src).toContain('.in("model_version", versions)');
    expect(src).toMatch(/order\("settled_at", \{ ascending: true \}\)\.order\("id", \{ ascending: true \}\)/);
    expect(src).toMatch(/order\("created_at", \{ ascending: true \}\)\.order\("id", \{ ascending: true \}\)/);
    expect(src).not.toContain("market_kickoff_snapshots"); // the close comes from market-close.server.ts
  });
});
