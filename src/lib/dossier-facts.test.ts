import { describe, expect, it } from "vitest";
import { teamSeriesHistory } from "@/lib/engine/team-history";
import { matchSummaryFacts } from "./dossier-facts";

const games = [
  { id: "1", scheduled_at: "2026-11-07T18:00:00Z", team1_id: "a", team2_id: "x", team1_score: 2, team2_score: 1, status: "finished", team2: { name: "Xis" } },
  { id: "2", scheduled_at: "2026-11-05T18:00:00Z", team1_id: "y", team2_id: "a", team1_score: 2, team2_score: 0, status: "finished", team1: { name: "Ypsilon" } },
  { id: "3", scheduled_at: "2026-11-03T18:00:00Z", team1_id: "a", team2_id: "z", team1_score: 2, team2_score: 0, status: "finished", team2: { name: "Zeta" } },
];
const KICK = "2026-11-09T19:00:00Z";

describe("resumo da partida: fonte e data em cada linha (Analista Esportivo v1)", () => {
  const last1 = teamSeriesHistory(games, "a", KICK, 5);
  const facts = matchSummaryFacts({ team1: "Alfa", team2: "Beta", last1, last2: [], kickoff: KICK, tz: "America/Sao_Paulo",
    h2h: { total: 2, team1Wins: 1 }, rank: { team1: 3, team2: null, date: "2026-11-02" } });

  it("gives every line a source and a date", () => {
    expect(facts.map((f) => f.id)).toEqual(["form1", "form2", "h2h", "rank"]);
    for (const f of facts) {
      expect(f.source.trim()).not.toBe("");
      expect(f.date).toMatch(/\d{2}/);
    }
  });

  it("keeps the form summary text and dates the last series", () => {
    expect(facts[0]).toMatchObject({ label: "Alfa", source: "PandaScore · resultados oficiais",
      text: "2V-1D nas últimas 3 · última: venceu Xis 2-1", date: "última em 07 de nov., 15:00" });
    // No series: the cutoff the search used.
    expect(facts[1]).toMatchObject({ text: "não disponível", date: "nenhuma série antes de 09 de nov., 16:00" });
  });

  it("dates the H2H cutoff (24h embargo) and keeps the Valve edition as a civil date", () => {
    expect(facts[2]).toMatchObject({ text: "1-1 em 2 séries (base verificada, até 24h antes)", date: "séries até 08 de nov., 16:00" });
    expect(facts[3]).toMatchObject({ source: "Valve VRS", text: "#3 × sem ranking", date: "edição de 02/11/2026" });
  });
});
