import { beforeEach, describe, expect, it } from "vitest";
import { fakeDb } from "@/test/fake-postgrest";
import { DOSSIER_MAP_CAP, dossierKeyOf, dossierMapRows, dossierPlayerRows, dossierTeamNames, mapRowsInWindow, matchPageMapRows, matchPageVetoRows, resetDossierMemos } from "./dossier-memo.server";
import { liquipediaTeamKey } from "./team-key";

const DAY = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"];

/** Deterministic pseudo-random rows over the last 130 days (some exact ties). */
function maps(n: number, now: number) {
  let s = 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return Array.from({ length: n }, (_, i) => ({
    id: "00000000-0000-4000-8000-" + String(100000000000 + Math.floor(rnd() * 8e11)).padStart(12, "0") + String(i).slice(-1),
    team1_name: NAMES[Math.floor(rnd() * NAMES.length)]!, team2_name: NAMES[Math.floor(rnd() * NAMES.length)]!,
    played_at: iso(now - Math.floor(rnd() * 130) * DAY - (i % 3) * 3600_000),
  }));
}

/** The ORIGINAL dossier semantics: played_at in [from, to), most recent first, cap 20 000. */
function original(rows: ReturnType<typeof maps>, from: number, to: number, keyOf: (n: string) => string) {
  return rows.filter((r) => Date.parse(r.played_at) >= from && Date.parse(r.played_at) < to)
    .sort((a, b) => Date.parse(b.played_at) - Date.parse(a.played_at)).slice(0, DOSSIER_MAP_CAP)
    .map((r) => ({ a: keyOf(r.team1_name), b: keyOf(r.team2_name), at: Date.parse(r.played_at) }));
}
const canon = (xs: { a: string; b: string; at: number }[]) => xs.map((x) => `${x.at}|${x.a}|${x.b}`).sort();

beforeEach(() => resetDossierMemos());

describe("dossier map window memo", () => {
  it("returns exactly the rows of the original query, and reads the table once for many dossiers", async () => {
    const now = Date.now();
    const rows = maps(3500, now);
    const { db, calls } = fakeDb({ liquipedia_map_results: rows });
    const keyOf = liquipediaTeamKey;
    let afterFirst = 0;
    for (const [kick, to] of [[now + 2 * 3600_000, now], [now + 20 * 3600_000, now], [now - 6 * 3600_000, now - 6 * 3600_000]] as const) {
      const from = kick - 90 * DAY;
      const got = await dossierMapRows(db, from, to, keyOf);
      expect(canon(got)).toEqual(canon(original(rows, from, to, keyOf)));
      afterFirst ||= calls["liquipedia_map_results"]!;
    }
    // ~2 500 rows in the 93-day window = 3 keyset pages, read ONCE for the three dossiers
    // (the old code paged the window with OFFSET on every call).
    expect(afterFirst).toBe(3);
    expect(calls["liquipedia_map_results"]).toBe(3);
  });

  it("falls back to a direct read when the request starts before the memo window", async () => {
    const now = Date.now();
    const rows = maps(800, now);
    const { db, calls } = fakeDb({ liquipedia_map_results: rows });
    await dossierMapRows(db, now - 90 * DAY, now, liquipediaTeamKey);
    const before = calls["liquipedia_map_results"]!;
    const from = now - 120 * DAY;
    const got = await dossierMapRows(db, from, now, liquipediaTeamKey);
    expect(canon(got)).toEqual(canon(original(rows, from, now, liquipediaTeamKey)));
    expect(calls["liquipedia_map_results"]).toBeGreaterThan(before);
  });

  it("match page map card: same rows as its old query, sharing the dossier's single read", async () => {
    const now = Date.now();
    const rows = maps(1500, now).map((r, i) => ({ ...r, map_name: ["Mirage", "Inferno", "Nuke"][i % 3]!, score1: 13, score2: i % 12 }));
    const { db, calls } = fakeDb({ liquipedia_map_results: rows, liquipedia_map_vetoes: [] });
    await dossierMapRows(db, now - 90 * DAY, now, liquipediaTeamKey);
    const reads = calls["liquipedia_map_results"];
    const asOf = now - 2 * 3600_000, from = asOf - 90 * DAY;
    const got = await matchPageMapRows(db, from, asOf);
    const want = rows.filter((r) => Date.parse(r.played_at) >= from && Date.parse(r.played_at) < asOf)
      .map(({ played_at, team1_name, team2_name, map_name, score1, score2 }) => ({ played_at, team1_name, team2_name, map_name, score1, score2 }));
    const key = (x: any) => [x.played_at, x.team1_name, x.team2_name, x.map_name, x.score1, x.score2].join("|");
    expect(got.map(key).sort()).toEqual(want.map(key).sort());
    expect(got.every((r, i) => i === 0 || Date.parse(got[i - 1]!.played_at!) >= Date.parse(r.played_at!))).toBe(true);
    expect(calls["liquipedia_map_results"]).toBe(reads);
    expect(await matchPageVetoRows(db, from, asOf)).toEqual([]);
  });

  it("a truncated window is never served", () => {
    expect(mapRowsInWindow({ fromMs: 0, truncated: true, rows: [] }, 10, 20)).toBeNull();
    expect(mapRowsInWindow({ fromMs: 100, truncated: false, rows: [] }, 10, 20)).toBeNull();
    expect(mapRowsInWindow({ fromMs: 0, truncated: false, rows: [{ t1: "a", t2: "b", at: 15 }, { t1: "a", t2: "b", at: 20 }] }, 10, 20))
      .toEqual([{ t1: "a", t2: "b", at: 15 }]);
  });
});

describe("dossier alias / names / count memos", () => {
  it("keyOf: alias first, normalised fallback, one read per TTL, failures not cached", async () => {
    const { db, calls } = fakeDb({ team_aliases: [{ alias: "NAVI Junior", source: "liquipedia", team: { name: "Natus Vincere Junior" } }] });
    const k1 = await dossierKeyOf(db), k2 = await dossierKeyOf(db);
    expect(k1("NAVI Junior")).toBe(k2("NAVI Junior"));
    expect(k1("Some Team")).toBe(liquipediaTeamKey("Some Team"));
    expect(calls["team_aliases"]).toBe(1);
    resetDossierMemos();
    const broken = { from: () => { throw new Error("db down"); } };
    expect((await dossierKeyOf(broken))("X")).toBe(liquipediaTeamKey("X"));
    const { db: db2, calls: c2 } = fakeDb({ team_aliases: [] });
    await dossierKeyOf(db2);
    expect(c2["team_aliases"]).toBe(1);
  });

  // Review 2026-11-10: the stored alias "mibr.fe" -> MIBR gave the women's maps to the men's team.
  it("keyOf ignores a women's roster alias stored on the main roster", async () => {
    const { db } = fakeDb({ team_aliases: [
      { alias: "mibr.fe", source: "liquipedia", method: "name_key", team: { name: "MIBR" } },
      { alias: "mibr", source: "liquipedia", method: "name_key", team: { name: "MIBR" } },
      { alias: "furia.fe", source: "liquipedia", method: "manual", team: { name: "Queens" } }] });
    const keyOf = await dossierKeyOf(db);
    expect(keyOf("mibr")).toBe("mibr");
    expect(keyOf("mibr.fe")).toBe("mibrfe");
    expect(keyOf("furia.fe")).toBe("queens");
  });

  it("team names: only ids not cached are read", async () => {
    const { db, calls } = fakeDb({ teams: [{ id: "t1", name: "A" }, { id: "t2", name: "B" }, { id: "t3", name: "C" }] });
    expect([...(await dossierTeamNames(db, ["t1", "t2"]))]).toEqual([["t1", "A"], ["t2", "B"]]);
    const again = await dossierTeamNames(db, ["t1", "t2", "t3", "missing"]);
    expect(again.get("t3")).toBe("C");
    expect(again.has("missing")).toBe(false);
    expect(calls["teams"]).toBe(2);
    await dossierTeamNames(db, ["t1", "t2", "t3"]);
    expect(calls["teams"]).toBe(2);
  });

  it("player_statistics count is memoised; a failure counts 0 and is retried", async () => {
    const { db, calls } = fakeDb({ player_statistics: [{ id: 1 }, { id: 2 }] });
    expect(await dossierPlayerRows(db)).toBe(2);
    expect(await dossierPlayerRows(db)).toBe(2);
    expect(calls["player_statistics"]).toBe(1);
    resetDossierMemos();
    const failing = { from: () => ({ select: () => Promise.resolve({ count: null, error: { message: "x" } }) }) };
    expect(await dossierPlayerRows(failing)).toBe(0);
    expect(await dossierPlayerRows(db)).toBe(2);
  });
});
