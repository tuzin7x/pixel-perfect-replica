import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { FormSummary, PregameInsight } from "@/lib/engine/pregame";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import { buildCoverageMatrix, type CoverageResult } from "@/lib/engine/evidence-coverage";
import { competitiveContext, withRecentAgenda, LOAD_WINDOW_MS } from "@/lib/engine/competitive-context";
import { redFlags } from "@/lib/engine/red-flags";
import { matchImportance } from "@/lib/engine/match-importance";
import { PregameInsightPanel } from "./pregame-insight";

/**
 * Analista Esportivo v1 (critérios 4-5, defeito D3): every fact of a sample dossier
 * must show a source and a date. The sample is built with the real engines
 * (coverage, calendar, red flags, importance), so a fact the engine produces
 * without a date shows up here.
 */
const H = 3600_000, D = 24 * H;
const KICK = Date.parse("2026-11-09T19:00:00Z");
const COMPUTED = "2026-11-09T12:00:00.000Z";
const FIXTURE_READ = "2026-11-09T11:55:00.000Z";
const iso = (t: number) => new Date(t).toISOString();
const res = (id: string, daysAgo: number, a: string, b: string, sa: number, sb: number): CoverageResult =>
  ({ id, scheduledAt: iso(KICK - daysAgo * D), format: "BO3", team1Id: a, team2Id: b, team1Score: sa, team2Score: sb });
const history = [res("1", 3, "A", "X", 2, 1), res("2", 6, "A", "B", 2, 0), res("3", 9, "B", "Y", 2, 1), res("4", 12, "Y", "A", 2, 0),
  res("5", 15, "B", "A", 1, 2), res("6", 20, "X", "B", 0, 2)];
const form: FormSummary = { wins: 3, losses: 1, played: 4, lastFive: ["W", "W", "L", "W"], last30Days: { wins: 3, played: 4 },
  last90Days: { wins: 3, played: 4 }, trend: "insufficient" };
const assessment: TransparentAssessment = {
  probability1: 0.62, probability2: 0.38, kind: "recorded_model", evidenceCount: 3, confidence: "moderada",
  summary: "7x Intelligence AI: palpite em Alfa.", botViews: [{ mode: "ai", label: "7x Intelligence AI", side: "team1", evidence: ["Elo"] }],
  validatedModel: true,
} as TransparentAssessment;

function sampleDossier(): PregameInsight {
  // Agenda: B plays a BO1 30h before kickoff (inside 48h, outside 24h); it is not a finished result.
  const agenda = [{ id: "ag", team1Id: "B", team2Id: "Z", scheduledAt: iso(KICK - 30 * H), status: "upcoming", format: "BO1" }];
  const hist = history.map((h) => ({ ...h, status: "finished" }));
  const fixture = { id: "m", team1Id: "A", team2Id: "B", scheduledAt: iso(KICK) };
  const calendar = competitiveContext(withRecentAgenda(hist, agenda, KICK), fixture);
  const load = competitiveContext(withRecentAgenda(hist, agenda, KICK, LOAD_WINDOW_MS), fixture);
  calendar.team1.last48h = load.team1.last48h ?? 0; calendar.team2.last48h = load.team2.last48h ?? 0;
  const importance = matchImportance("Grand Final", "s", "BO3");
  const coverage = buildCoverageMatrix({
    team1Id: "A", team2Id: "B", team1Name: "Alfa", team2Name: "Beta", format: "BO3", kickoff: KICK, history,
    rankOf: (id) => ({ X: 5, Y: 40, B: 12, A: 3 } as Record<string, number>)[id] ?? null,
    rank1: 3, rank2: 12, rankingDate: "2026-11-02", h2h: { total: 2, team1Wins: 2, team2Wins: 0 },
    rosterPlayers1: 5, rosterPlayers2: 5, rosterObservedAt1: iso(KICK - 2 * D), rosterObservedAt2: iso(KICK - 3 * D),
    restHours1: calendar.team1.hoursSincePrevious, restHours2: calendar.team2.hoursSincePrevious,
    load48h1: calendar.team1.last48h ?? null, load48h2: calendar.team2.last48h ?? null,
    recordedModel: true, modelVersion: "elo-series-v1/k24", modelRecordedAt: "2026-11-08T19:00:00.000Z",
    mapResults1: 14, mapResults2: 9, mapsObservedAt: iso(KICK - 3 * D), playerStatRows: 0,
    venue: "offline", venueSource: "PandaScore", venueObservedAt: FIXTURE_READ,
  });
  const flags = redFlags({
    matchId: "m", team1Id: "A", team2Id: "B", kickoff: KICK, format: "BO3", asOf: Date.parse(COMPUTED),
    observations: [{ team_id: "A", observed_at: iso(KICK - 2 * D), player_ids: ["a1", "a2", "a3", "a4", "a5"] }],
    // B's roster history "not verified": its checks have no observation of their own.
    rosterLoaded: (id) => id === "A", schedule: agenda, scheduleLoaded: true, importance, importanceReadAt: FIXTURE_READ,
  });
  return {
    type: "model", pickTeamId: "A", pickTeamName: "Alfa", title: "Palpite: Alfa", reason: "Modelo registrado.",
    probability1: 0.62, confidenceLabel: "Modelo validado",
    evidence: ["Alfa: 3V/1D nos últimos 4 jogos registrados.", "Valve VRS (edição de 02/11/2026): Alfa #3, Beta #12."],
    strengths: ["Alfa: 3 vitórias em 4 partidas recentes registradas."],
    risks: ["Vetos e escalações podem alterar a vantagem."],
    form1: form, form2: { ...form, wins: 2, losses: 2 }, h2h: { total: 2, team1Wins: 2, team2Wins: 0 },
    rank1: { position: 3, points: 1800 }, rank2: { position: 12, points: 1300 },
    rankingDate: "2026-11-02", rankingSource: "https://github.com/ValveSoftware/counter-strike_regional_standings",
    assessment, coverage, calendarContext: calendar, redFlags: flags, matchImportance: importance,
    venue: { type: "offline", source: "PandaScore", liquipediaTitle: null, observedAt: FIXTURE_READ },
    teamNews: { status: "found", windowDays: 30, from: "2026-10-10", to: "2026-11-09", total: 1, checkedAt: "2026-11-09T11:30:00.000Z",
      items: [{ date: "2026-11-08", outlet: "HLTV.org", title: "Alfa anuncia elenco", url: "https://www.hltv.org/news/1/x", teamName: "Alfa",
        author: null, player: null, kind: "notícia", language: null, pageTitle: "Sample/2026",
        sourceUrl: "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2", fetchedAt: "2026-11-09T10:00:00.000Z" }] },
    evidenceDates: { formUntil: COMPUTED, rosterObservedAt1: iso(KICK - 2 * D), rosterObservedAt2: iso(KICK - 3 * D),
      maps1: 14, maps2: 9, mapsLatest: iso(KICK - 3 * D), agendaIncluded: true, computedAt: COMPUTED,
      fixtureReadAt: FIXTURE_READ, modelVersion: "elo-series-v1/k24", modelRecordedAt: "2026-11-08T19:00:00.000Z" },
    frozenBotPick: { side: "team1", percent: 62, source: "model", validated: false, recordedAt: "2026-11-08T19:05:00.000Z", basis: "model" },
  } as PregameInsight;
}

/** Facts the dossier must show; each must sit inside a `[data-fact]` with a source and a date. */
const EXPECTED_FACTS = [
  "Importância da partida", "Previsão do modelo", "Agenda real e confrontos repetidos", "Carga 48 h", "Descanso:",
  "Descanso e calendário", "Fase decisiva", "Elenco incompleto", "Escalação mudou", "Jogo colado na agenda",
  "Local do evento", "LAN vs online", "Ranking Valve oficial", "Valve VRS: #", "H2H:", "30 dias:", "90 dias:",
  "Últimas 5 / 10 / 20", "Notícias e entrevistas dos times", "Fundamentos da análise",
  "Por que esta equipe pode vencer?", "A favor de ", "Estimativa de modelo registrada",
];

function factProblems(container: HTMLElement): string[] {
  const out: string[] = [];
  // 1) Every marked fact has its own non-empty source and a real date.
  for (const el of container.querySelectorAll<HTMLElement>("[data-fact]")) {
    const src = [...el.querySelectorAll<HTMLElement>("[data-fact-source]")].find((s) => s.closest("[data-fact]") === el);
    const date = src?.getAttribute("data-fact-date")?.trim() ?? "";
    if (!src || !src.getAttribute("data-fact-source")?.trim()) out.push("sem fonte: " + el.getAttribute("data-fact"));
    else if (!/\d{2}/.test(date) || /não gravada/.test(date)) out.push("sem data: " + el.getAttribute("data-fact") + " (" + date + ")");
  }
  // 2) Every expected fact is shown AND sits inside a marked fact.
  const all = [...container.querySelectorAll<HTMLElement>("*")];
  for (const label of EXPECTED_FACTS) {
    const own = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").includes(label)));
    if (!own.length) { out.push("fato ausente: " + label); continue; }
    if (!own.some((e) => e.closest("[data-fact]"))) out.push("fato sem fonte e data: " + label);
  }
  return out;
}

describe("dossiê pré-jogo: fonte e data em todo fato (Analista Esportivo v1)", () => {
  it("counts zero facts without a source and a date in a sample dossier", () => {
    const { container } = render(<PregameInsightPanel insight={sampleDossier()} team1Name="Alfa" team2Name="Beta" tz="America/Sao_Paulo" />);
    expect(factProblems(container)).toEqual([]);
    expect(container.querySelectorAll("[data-fact]").length).toBeGreaterThanOrEqual(EXPECTED_FACTS.length);
  });

  it("shows the 48h load beside rest and the decisive-stage flag with PandaScore source and read date", () => {
    const { container } = render(<PregameInsightPanel insight={sampleDossier()} team1Name="Alfa" team2Name="Beta" tz="America/Sao_Paulo" />);
    const agenda = container.querySelector("[data-fact='agenda']")!;
    // Beta's BO1 30h before kickoff counts in 48h, not in 24h.
    expect(agenda.textContent).toContain("Carga 48 h: 1 série");
    expect(agenda.textContent).toContain("24h anteriores: 0 jogos");
    const stage = container.querySelector("[data-fact='red_flag:decisive_stage']")!;
    expect(stage.textContent).toContain("Fase decisiva");
    expect(stage.querySelector("[data-fact-source]")!.textContent).toBe("PandaScore · fase e tier · 09 de nov., 08:55");
    const model = container.querySelector("[data-fact='factor:model']")!;
    expect(model.querySelector("[data-fact-source]")!.textContent).toBe("7x Intelligence · elo-series-v1/k24 · 08/11/2026");
  });

  it("D3: the Valve edition is a civil date (02/11/2026), never shifted to 01/11 by the zone", () => {
    const { container } = render(<PregameInsightPanel insight={sampleDossier()} team1Name="Alfa" team2Name="Beta" tz="America/Sao_Paulo" />);
    // Old code: "Valve VRS · 01/11/2026" (UTC midnight converted to BRT).
    expect(container.textContent).not.toContain("01/11/2026");
    expect(container.textContent).toContain("Valve VRS · 02/11/2026");
    const ranking = container.querySelector("[data-fact='factor:ranking']")!;
    expect(ranking.querySelector("[data-fact-source]")!.textContent).toBe("Valve VRS · 02/11/2026");
  });

  it("a dossier cached before the change still dates every fact (red-flag as-of fallback)", () => {
    const old = sampleDossier();
    delete old.evidenceDates!.computedAt; delete old.evidenceDates!.fixtureReadAt;
    const { container } = render(<PregameInsightPanel insight={old} team1Name="Alfa" team2Name="Beta" tz="UTC" />);
    expect(factProblems(container)).toEqual([]);
    expect(container.querySelector("[data-fact='importance'] [data-fact-source]")!.textContent)
      .toBe("PandaScore · fase e tier · verificado em 09 de nov., 12:00");
  });
});
