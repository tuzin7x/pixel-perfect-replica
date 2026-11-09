import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { pageBankrolls } from "./bankroll.functions";

/** Fake PostgREST builder returning `total` rows in pages; records the ranges asked. */
const builder = (total: number, asked: Array<[number, number]> = []) => () => ({
  range: async (from: number, to: number) => {
    asked.push([from, to]);
    return { data: Array.from({ length: Math.max(0, Math.min(total, to + 1) - from) }, (_, i) => ({ id: from + i })), error: null };
  },
});

// Gestor de Banca D4 (2026-11-09): loadBankrolls read `.limit(5000)` and never failed at the limit.
describe("bankrolls reads are strict", () => {
  it("reads every page below the cap, in 1000-row pages", async () => {
    const asked: Array<[number, number]> = [];
    expect((await pageBankrolls(builder(2500, asked), 20_000, "apostas")).length).toBe(2500);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("fails with a visible error at the cap instead of truncating", async () => {
    await expect(pageBankrolls(builder(5000), 3000, "apostas das bancas")).rejects.toThrow(/acima do teto de 3000/);
  });
  it("fails on a read error instead of showing empty banks", async () => {
    await expect(pageBankrolls(() => ({ range: async () => ({ data: null, error: { message: "x" } }) }), 1000, "apostas"))
      .rejects.toThrow(/Não foi possível ler as bancas fictícias/);
  });
  it("loadBankrolls pages every table read, ordered with an id tie-break, and has no silent limit", () => {
    const src = readFileSync("src/lib/bankroll.functions.ts", "utf8");
    const body = src.slice(src.indexOf("async function loadBankrolls"));
    expect(body).not.toMatch(/\.limit\(/);
    expect(body).toMatch(/pageBankrolls\(\(\) => db\.from\("bank_bets"\)[\s\S]*?\.order\("recorded_at", \{ ascending: true \}\)\.order\("id", \{ ascending: true \}\)/);
    expect(body.match(/pageBankrolls\(\(\) => db\.from\("value_bets_paper"\)[\s\S]*?\.order\("id", \{ ascending: true \}\)/g)?.length).toBe(2);
  });
});
