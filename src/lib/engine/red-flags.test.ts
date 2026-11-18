import { describe, expect, it } from "vitest";
import { RED_FLAGS_VERSION, isRedFlagsReport, recheckFrozenRoster, redFlagChips, redFlags, rosterTransition, seriesDurationMs, type RedFlagsInput } from "./red-flags";

const H = 3600_000, D = 24 * H;
const kickoff = Date.parse("2026-11-09T19:30:00Z");
const asOf = kickoff - 2 * H;
const five = ["p1", "p2", "p3", "p4", "p5"];
const base = (over: Partial<RedFlagsInput> = {}): RedFlagsInput => ({
  matchId: "m", team1Id: "a", team2Id: "b", kickoff, format: "BO1", asOf,
  observations: [
    { team_id: "a", observed_at: new Date(asOf - 3 * D).toISOString(), player_ids: five },
    { team_id: "b", observed_at: new Date(asOf - 3 * D).toISOString(), player_ids: five.map((p) => "b" + p) },
  ],
  rosterLoaded: () => true, schedule: [], scheduleLoaded: true,
  importance: { level: "normal", reasons: ["Fase: Group A"] }, ...over,
});
const state = (r: ReturnType<typeof redFlags>, team: "team1" | "team2", id: string) => r[team].checks.find((c) => c.id === id)!.state;

describe("red flags (display only)", () => {
  it("is clean for complete, stable rosters and a free agenda", () => {
    const r = redFlags(base());
    expect(r.count).toBe(0);
    expect(r.team1.checks.map((c) => c.state)).toEqual(["ok", "ok", "ok"]);
  });
  it("flags fewer than 5 players, and a missing roster as not found", () => {
    const r = redFlags(base({ observations: [{ team_id: "a", observed_at: new Date(asOf - D).toISOString(), player_ids: ["x", "y", "z", "x"] }] }));
    expect(state(r, "team1", "roster_incomplete")).toBe("flag");
    expect(r.team1.checks[0]!.detail).toContain("3 jogadores");
    // A team with no stored roster is missing data ("não encontrado"), never a red flag (owner report 2026-11-18).
    expect(state(r, "team2", "roster_incomplete")).toBe("unknown");
    expect(r.team2.checks[0]!.detail).toContain("não encontrado");
  });
  it("never reads roster observations after asOf", () => {
    const r = redFlags(base({ observations: [
      { team_id: "a", observed_at: new Date(asOf - D).toISOString(), player_ids: five },
      { team_id: "a", observed_at: new Date(asOf + H).toISOString(), player_ids: ["q", "w", "e", "r", "t"] },
      { team_id: "b", observed_at: new Date(asOf - D).toISOString(), player_ids: five },
    ] }));
    expect(state(r, "team1", "roster_changed")).toBe("ok");
  });
  it("flags a starter swap in 14 days, counting the roster in force when the window opened", () => {
    const obs = [
      { team_id: "a", observed_at: new Date(asOf - 20 * D).toISOString(), player_ids: five },
      { team_id: "a", observed_at: new Date(asOf - 2 * D).toISOString(), player_ids: ["p1", "p2", "p3", "p4", "p9"] },
      { team_id: "b", observed_at: new Date(asOf - 30 * D).toISOString(), player_ids: five },
      { team_id: "b", observed_at: new Date(asOf - 16 * D).toISOString(), player_ids: ["p1", "p2", "p3", "p4", "p8"] },
    ];
    const r = redFlags(base({ observations: obs }));
    expect(state(r, "team1", "roster_changed")).toBe("flag");
    expect(state(r, "team2", "roster_changed")).toBe("ok");
  });
  // Owner report 2026-11-11: "chopper" left Spirit's bench (roster 6 -> 5) and the card said
  // "Escalação mudou". PandaScore lists the bench too; only a change the bench cannot absorb counts.
  it("does not flag a reserve leaving or joining; flags when a starter certainly left or arrived", () => {
    const six = [...five, "p6"];
    const at = (d: number) => new Date(asOf - d * D).toISOString();
    const check = (first: string[], second: string[]) => {
      const r = redFlags(base({ observations: [{ team_id: "a", observed_at: at(6), player_ids: first }, { team_id: "a", observed_at: at(3), player_ids: second }] }));
      return r.team1.checks.find((c) => c.id === "roster_changed")!;
    };
    // The Spirit case: six players, the sixth leaves, the same five remain.
    const spirit = check(six, five);
    expect(spirit.state).toBe("ok");
    expect(spirit.detail).toBe("Só o banco pode ter mudado nos últimos 14 dias (elenco de 6 para 5 jogadores): nenhuma troca obrigatória entre os cinco que jogam");
    expect(check(five, six).state).toBe("ok");                                    // a new reserve
    expect(check(six, [...five, "p7"]).state).toBe("ok");                         // reserve replaced by a reserve
    expect(check(six, six).detail).toBe("1 escalação distinta nos últimos 14 dias");
    // A five-player roster has no bench: any swap reaches the starters.
    const swap = check(five, ["p1", "p2", "p3", "p4", "p9"]);
    expect(swap.state).toBe("flag");
    expect(swap.detail).toBe("Mudança entre os titulares nos últimos 14 dias: 1 jogador saiu e 1 entrou, mais do que o banco comporta");
    expect(check(six, ["p1", "p2", "p3", "p4", "p9"]).state).toBe("flag");        // two left a bench of one
    expect(check(five, ["p1", "p2", "p3", "p4", "p8", "p9"]).state).toBe("flag"); // two arrived, bench of one
    expect(check(["p1", "p2", "p3", "p4", "p5", "p6", "p7"], five).state).toBe("ok"); // two reserves left a bench of two
  });
  it("keeps a forced change flagged even when a later change is bench only", () => {
    const at = (d: number) => new Date(asOf - d * D).toISOString();
    const r = redFlags(base({ observations: [
      { team_id: "a", observed_at: at(9), player_ids: five },
      { team_id: "a", observed_at: at(6), player_ids: ["p1", "p2", "p3", "p4", "p9"] },
      { team_id: "a", observed_at: at(3), player_ids: ["p1", "p2", "p3", "p4", "p9", "p6"] },
    ] }));
    expect(state(r, "team1", "roster_changed")).toBe("flag");
  });
  it("rosterTransition counts who left and arrived against the bench size", () => {
    expect(rosterTransition(["a", "b", "c", "d", "e", "f"], ["a", "b", "c", "d", "e"])).toEqual({ left: 1, joined: 0, forced: false });
    expect(rosterTransition(["a", "b", "c", "d", "e"], ["a", "b", "c", "d", "x"])).toEqual({ left: 1, joined: 1, forced: true });
  });
  it("re-reads only the roster check of a report frozen under the old rule, as of the same moment", () => {
    const six = [...five, "p6"];
    const observations = [
      { team_id: "a", observed_at: new Date(asOf - 6 * D).toISOString(), player_ids: six },
      { team_id: "a", observed_at: new Date(asOf - 3 * D).toISOString(), player_ids: five },
      // Observed after the pick was recorded: never read.
      { team_id: "a", observed_at: new Date(asOf + H).toISOString(), player_ids: ["q", "w", "e", "r", "t"] },
      { team_id: "b", observed_at: new Date(asOf - 3 * D).toISOString(), player_ids: five.map((p) => "b" + p) },
    ];
    const now = redFlags(base({ observations }));
    // What v1 stored for the same inputs: the roster check as a flag.
    const frozen = { ...now, version: "red-flags-v1", count: now.count + 1,
      team1: { ...now.team1, checks: now.team1.checks.map((c) => (c.id === "roster_changed" ? { ...c, state: "flag" as const, detail: "2 escalações distintas nos últimos 14 dias" } : c)) } };
    const shown = recheckFrozenRoster(frozen, observations, () => true);
    expect(shown.team1.checks.find((c) => c.id === "roster_changed")!.state).toBe("ok");
    expect(shown.count).toBe(now.count);
    expect(shown.version).toBe("red-flags-v1");
    expect(shown.rosterRecheckedWith).toBe(RED_FLAGS_VERSION);
    expect(shown.asOf).toBe(frozen.asOf);
    // Every other check is exactly what was recorded.
    expect(shown.team1.checks.filter((c) => c.id !== "roster_changed")).toEqual(frozen.team1.checks.filter((c) => c.id !== "roster_changed"));
    expect(shown.team2).toEqual(frozen.team2);
    expect(shown.match).toEqual(frozen.match);
    expect(redFlagChips(frozen, "Spirit", "FUT")).toHaveLength(1);
    expect(redFlagChips(shown, "Spirit", "FUT")).toHaveLength(0);
    // A report of the current version, or a team whose history was not loaded, is left as recorded.
    expect(recheckFrozenRoster(now, observations, () => true)).toBe(now);
    expect(recheckFrozenRoster(frozen, observations, (id) => id !== "a").team1).toEqual(frozen.team1);
    expect(frozen.team1.checks.find((c) => c.id === "roster_changed")!.state).toBe("flag"); // the stored object is not mutated
  });
  it("reports unknown when the roster history was truncated", () => {
    const r = redFlags(base({ rosterLoaded: (id) => id !== "a" }));
    expect(state(r, "team1", "roster_incomplete")).toBe("unknown");
    expect(r.count).toBe(0);
  });
  it("flags a game of the same team within the series duration, before or after; cancelled ignored", () => {
    const sched = [
      // Honvéd case: BO3 at 18:00 still running at the 19:30 BO1 (5h > 1,5h).
      { id: "x", team1Id: "a", team2Id: "z", scheduledAt: "2026-11-09T18:00:00Z", format: "BO3", status: "upcoming" },
      { id: "y", team1Id: "b", team2Id: "z", scheduledAt: "2026-11-09T21:00:00Z", format: "BO1", status: "cancelled" },
      { id: "m", team1Id: "a", team2Id: "b", scheduledAt: "2026-11-09T19:30:00Z", format: "BO1", status: "upcoming" },
    ];
    const r = redFlags(base({ schedule: sched }));
    expect(state(r, "team1", "schedule_overlap")).toBe("flag");
    expect(r.team1.checks[2]!.detail).toBe("Outro jogo BO3 1,5 h antes do início");
    expect(state(r, "team2", "schedule_overlap")).toBe("ok");
    // A later game 2,5h after a BO1 (2h) is not an overlap; after a BO3 (5h) it is.
    const later = [{ id: "w", team1Id: "b", team2Id: "z", scheduledAt: "2026-11-09T22:00:00Z", format: "BO1", status: "upcoming" }];
    expect(state(redFlags(base({ schedule: later })), "team2", "schedule_overlap")).toBe("ok");
    expect(state(redFlags(base({ schedule: later, format: "BO3" })), "team2", "schedule_overlap")).toBe("flag");
    expect(state(redFlags(base({ scheduleLoaded: false })), "team1", "schedule_overlap")).toBe("unknown");
  });
  it("dates the decisive-stage check with the PandaScore read of the fixture (Analista Esportivo v1)", () => {
    const read = "2026-11-09T11:55:00.000Z";
    const r = redFlags(base({ importance: { level: "decisiva", reasons: ["Final do campeonato"] }, importanceReadAt: read }));
    expect(r.match[0]).toMatchObject({ id: "decisive_stage", state: "flag", source: "PandaScore · fase e tier", observedAt: read });
    expect(redFlags(base({ importance: null, importanceReadAt: read })).match[0]!.observedAt).toBe(read);
    expect(redFlags(base({ importanceReadAt: "nope" })).match[0]!.observedAt).toBeNull();
  });
  it("flags a decisive stage and builds number-free chips", () => {
    const r = redFlags(base({ importance: { level: "decisiva", reasons: ["Final do campeonato"] } }));
    expect(r.count).toBe(1);
    expect(redFlagChips(r, "A", "B")).toEqual([{ id: "decisive_stage", label: "Fase decisiva", long: "Bandeira vermelha: Fase decisiva. Só alerta; não muda o palpite." }]);
    expect(redFlagChips(null, "A", "B")).toEqual([]);
    expect(isRedFlagsReport(r)).toBe(true);
    expect(isRedFlagsReport({ version: "x" })).toBe(false);
  });
  it("uses the shadow-model series durations", () => {
    expect([seriesDurationMs("BO1"), seriesDurationMs("bo3"), seriesDurationMs("BO5"), seriesDurationMs(null)]).toEqual([2 * H, 5 * H, 8 * H, 2 * H]);
  });
});

describe("missing roster is never a red flag (owner report 2026-11-18)", async () => {
  const { missingRosterAsUnknown, recheckFrozenRoster } = await import("./red-flags");
  it("a frozen report with 'Elenco não encontrado' as a flag is shown as unknown, and the count drops", () => {
    const frozen = redFlags(base({ observations: [{ team_id: "a", observed_at: new Date(asOf - D).toISOString(), player_ids: ["x", "y", "z"] }] }));
    const old = { ...frozen, team2: { ...frozen.team2, checks: frozen.team2.checks.map((c) => c.id === "roster_incomplete" ? { ...c, state: "flag" as const } : c) } };
    const before = [...old.team1.checks, ...old.team2.checks, ...old.match].filter((c) => c.state === "flag").length;
    const shown = missingRosterAsUnknown({ ...old, count: before });
    expect(state(shown, "team2", "roster_incomplete")).toBe("unknown");
    expect(state(shown, "team1", "roster_incomplete")).toBe("flag"); // a real short roster (3 players) stays a flag
    expect(shown.count).toBe(before - 1);
    expect(state(recheckFrozenRoster({ ...old, count: before }, [], () => false), "team2", "roster_incomplete")).toBe("unknown");
  });
});

describe("Escalação mudou names who left and who joined (owner, 2026-11-18)", () => {
  const nick = (id: string) => ({ p1: "fallen", p2: "KSCERATO", p3: "yuurih", p4: "molodoy", p5: "skullz", p9: "YEKINDAR" } as Record<string, string>)[id] ?? null;
  const swapObs = [
    { team_id: "a", observed_at: new Date(asOf - 20 * D).toISOString(), player_ids: five },
    { team_id: "a", observed_at: new Date(asOf - 2 * D).toISOString(), player_ids: ["p1", "p2", "p3", "p4", "p9"] },
    { team_id: "b", observed_at: new Date(asOf - 3 * D).toISOString(), player_ids: five.map((p) => "b" + p) },
  ];
  it("says the nicknames instead of the counts", () => {
    const c = redFlags(base({ observations: swapObs, playerName: nick })).team1.checks.find((x) => x.id === "roster_changed")!;
    expect(c.state).toBe("flag");
    expect(c.detail).toBe("Mudança entre os titulares nos últimos 14 dias: saiu skullz e entrou YEKINDAR, mais do que o banco comporta");
  });
  it("falls back to the counts when a name is unknown, and never changes the state", () => {
    const c = redFlags(base({ observations: swapObs, playerName: (id) => (id === "p9" ? null : nick(id)) })).team1.checks.find((x) => x.id === "roster_changed")!;
    expect(c.state).toBe("flag");
    expect(c.detail).toBe("Mudança entre os titulares nos últimos 14 dias: saiu skullz e entrou 1, mais do que o banco comporta".replace("entrou 1", "1 entrou"));
  });
  it("a report frozen with the current rule gets the names on display, same states and count", () => {
    const frozen = redFlags(base({ observations: swapObs }));
    const shown = recheckFrozenRoster(frozen, swapObs, () => true, nick);
    expect(shown.team1.checks.find((x) => x.id === "roster_changed")!.detail).toContain("saiu skullz e entrou YEKINDAR");
    expect(shown.count).toBe(frozen.count);
    expect(shown.team1.checks.map((x) => x.state)).toEqual(frozen.team1.checks.map((x) => x.state));
    expect(frozen.team1.checks.find((x) => x.id === "roster_changed")!.detail).toContain("1 jogador saiu"); // stored object untouched
  });
});
