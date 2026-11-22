import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import real from "@/lib/__fixtures__/faceit-match-ecl.json";
import { buildFaceitObservation, linkFaceitObservation, observationCanonical, type LinkFixture } from "./faceit-observation";
import { captureFaceitObservation } from "./faceit-observation.server";

const ID = "1-ef23abf0-60b8-49a9-9ab5-480c4f6d2ae1";
const obs = buildFaceitObservation(real, ID)!;
const at = Date.parse(obs.startedAt!);
const fx = (over: Partial<LinkFixture> = {}): LinkFixture => ({ id: "m1", scheduledAt: new Date(at + 20 * 60_000).toISOString(),
  team1Id: "t-all", team2Id: "t-aim", team1Name: "Alliance", team2Name: "aimclub", ...over });

describe("buildFaceitObservation (real ESL Challenger League match, measured 2026-11-10)", () => {
  it("reads both lineups, the picked maps and the timestamps", () => {
    expect(obs).toMatchObject({ status: "FINISHED", competitionName: "EU ECL S52 Cup 11 - Playoffs", bestOf: 3, team1Name: "aimclub", team2Name: "Alliance",
      mapsPicked: ["de_inferno", "de_mirage", "de_anubis"] });
    expect(obs.roster1.length).toBe(5);
    expect(obs.roster2.map((p) => p.nickname).sort()).toEqual(["Twist", "avid-", "bobeksde", "eraa-_-", "upE"].sort());
    // Lineups and maps were fixed 16 minutes before the first round.
    expect(Math.round((Date.parse(obs.startedAt!) - Date.parse(obs.configuredAt!)) / 60_000)).toBe(16);
  });
  it("refuses another match id, another game and junk", () => {
    expect(buildFaceitObservation(real, "1-00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(buildFaceitObservation({ ...real, game: "valorant" }, ID)).toBeNull();
    expect(buildFaceitObservation(null, ID)).toBeNull();
    expect(buildFaceitObservation({ match_id: ID }, ID)).toMatchObject({ status: "UNKNOWN", roster1: [], mapsPicked: [] });
  });
  it("the canonical text changes only when status, maps or lineups change", () => {
    const again = buildFaceitObservation({ ...real, finished_at: 1 }, ID)!;
    expect(observationCanonical(again)).toBe(observationCanonical(obs));
    expect(observationCanonical(buildFaceitObservation({ ...real, status: "READY" }, ID)!)).not.toBe(observationCanonical(obs));
  });
});

describe("linkFaceitObservation", () => {
  const none = new Map<string, string>();
  it("links by the two team names in any order, inside 12 h", () => {
    expect(linkFaceitObservation(obs, [fx()], none, at)).toEqual({ matchId: "m1", method: "names_time" });
    expect(linkFaceitObservation(obs, [fx({ scheduledAt: new Date(at + 13 * 3600_000).toISOString() })], none, at)).toBeNull();
  });
  it("never links when two fixtures fit", () => {
    expect(linkFaceitObservation(obs, [fx(), fx({ id: "m2" })], none, at)).toBeNull();
  });
  it("falls back to players: at least 3 linked players on each side, one clear team each", () => {
    const fixture = fx({ team1Name: "ALL (antigo nome)", team2Name: "AIM" });
    const players = new Map<string, string>([
      ...obs.roster1.slice(0, 3).map((p) => [p.id, "t-aim"] as [string, string]),
      ...obs.roster2.slice(0, 3).map((p) => [p.id, "t-all"] as [string, string]),
    ]);
    expect(linkFaceitObservation(obs, [fixture], players, at)).toEqual({ matchId: "m1", method: "roster_overlap" });
    const two = new Map<string, string>([...players].filter((_, i) => i !== 0));
    expect(linkFaceitObservation(obs, [fixture], two, at)).toBeNull(); // only 2 on one side
    expect(linkFaceitObservation(obs, [fx({ team1Name: "X", team2Name: "Y", team1Id: "t-all", team2Id: "t-other" })], players, at)).toBeNull();
  });
});

describe("captureFaceitObservation", () => {
  const db = (upsertResult: { data: unknown[] | null; error: unknown }) => {
    const written: any[] = [];
    const q = (rows: unknown[]) => { const b: any = { select: () => b, gte: () => b, lte: () => b, not: () => b, neq: () => b, eq: () => b, in: () => b, is: () => b,
      limit: () => Promise.resolve({ data: rows, error: null }), then: (r: any) => Promise.resolve({ data: rows, error: null }).then(r) }; return b; };
    return { written, from: (t: string) => t === "faceit_match_observations"
      ? { upsert: (row: unknown) => { written.push(row); return { select: () => Promise.resolve(upsertResult) }; } }
      : q(t === "matches" ? [{ id: "m1", scheduled_at: new Date(at).toISOString(), team1_id: "a", team2_id: "b", team1: { name: "Alliance" }, team2: { name: "aimclub" } }] : []) } as unknown as SupabaseClient<Database> & { written: any[] };
  };
  it("stores the observation linked to our fixture, with a hash and the source url", async () => {
    const d = db({ data: [{ id: 1 }], error: null });
    expect(await captureFaceitObservation(d, ID, async () => real, at)).toBe("stored");
    expect(d.written[0]).toMatchObject({ faceit_match_id: ID, match_id: "m1", link_method: "names_time", maps_picked: ["de_inferno", "de_mirage", "de_anubis"] });
    expect(d.written[0].obs_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(d.written[0].source_url).toContain("/matches/" + ID);
    expect(d.written[0]).not.toHaveProperty("observed_at"); // the database stamps it
  });
  it("reports duplicates, foreign payloads and fetch failures without throwing", async () => {
    expect(await captureFaceitObservation(db({ data: [], error: null }), ID, async () => real, at)).toBe("duplicate");
    expect(await captureFaceitObservation(db({ data: null, error: null }), ID, async () => ({ match_id: "other" }), at)).toBe("not_a_match");
    expect(await captureFaceitObservation(db({ data: null, error: null }), ID, async () => { throw new Error("faceit_http_500"); }, at)).toBe("error");
    expect(await captureFaceitObservation(db({ data: null, error: { code: "42P01" } }), ID, async () => real, at)).toBe("error");
  });
});
