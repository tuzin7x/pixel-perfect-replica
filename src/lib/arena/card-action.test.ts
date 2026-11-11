import { describe, expect, it } from "vitest";
import { arenaCardAction, underdogPickNote } from "./card-action";

const NOW = Date.parse("2026-11-03T20:00:00Z");
const base = {
  status: "upcoming",
  scheduled_at: "2026-11-03T22:00:00Z",
  format: "BO3",
  team1_id: "a",
  team2_id: "b",
};

describe("arenaCardAction", () => {
  it("is open for an upcoming fixture more than 5 min away, regardless of bot pick or odds", () => {
    expect(arenaCardAction(base, NOW).kind).toBe("open");
  });
  it("stays open after the planned kickoff and while live (ledger v3)", () => {
    const at = Date.parse(base.scheduled_at);
    expect(arenaCardAction(base, at - 1)).toEqual({ kind: "open", live: false });
    expect(arenaCardAction(base, at + 60_000)).toEqual({ kind: "open", live: true });
    expect(arenaCardAction({ ...base, status: "live" }, NOW)).toEqual({ kind: "open", live: true });
  });
  it("offers no pick when the fixture has no Polymarket odd", () => {
    expect(arenaCardAction(base, NOW, null, false)).toEqual({ kind: "closed", reason: "Sem odd na Polymarket · sem palpite" });
    expect(arenaCardAction(base, NOW, null, true).kind).toBe("open");
    expect(arenaCardAction(base, NOW, "Zetta Games", false).kind).toBe("picked");
  });
  it("shows the user's existing pick instead of a second entry", () => {
    expect(arenaCardAction(base, NOW, "Zetta Games")).toEqual({
      kind: "picked",
      teamName: "Zetta Games",
    });
  });
  it("never opens finished, cancelled or postponed fixtures", () => {
    for (const status of ["finished", "cancelled", "postponed"])
      expect(arenaCardAction({ ...base, status }, NOW).kind).toBe("closed");
  });
  it("needs both confirmed teams and a BO1/BO3/BO5 format", () => {
    expect(arenaCardAction({ ...base, team2_id: null }, NOW)).toEqual({
      kind: "closed",
      reason: "Equipes a definir",
    });
    expect(arenaCardAction({ ...base, format: null }, NOW)).toEqual({
      kind: "closed",
      reason: "Formato a confirmar",
    });
  });
});

describe("underdogPickNote", () => {
  it("warns when the bot pick has the higher market odd (BESTIA Academy 1,23 × Zetta 4,76)", () => {
    const n = underdogPickNote("team2", { odds1: 1.23, odds2: 4.76 }, false);
    expect(n?.short).toBe("Mercado contra o palpite");
    expect(n?.long).toContain("21%");
  });
  it("says nothing when the pick is the market favourite or there are no odds", () => {
    expect(underdogPickNote("team1", { odds1: 1.23, odds2: 4.76 }, false)).toBeNull();
    expect(underdogPickNote("team2", null, false)).toBeNull();
    expect(underdogPickNote(null, { odds1: 1.23, odds2: 4.76 }, false)).toBeNull();
  });
});

import { arenaPickErrorMessage } from "./card-action";
describe("arenaPickErrorMessage", () => {
  it("explains auth and network failures explicitly", () => {
    expect(arenaPickErrorMessage(new Error("Unauthorized"))).toMatch(/sessão expirou/);
    expect(arenaPickErrorMessage(new TypeError("Failed to fetch"))).toMatch(/Sem conexão/);
    expect(arenaPickErrorMessage(new Error("Palpites encerrados"))).toBe("Palpites encerrados");
  });
});
