import { looksLikeCompetitionStage } from "@/lib/match-heading";

type Dict = Record<string, unknown>;
const obj = (value: unknown): Dict =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Dict : {};
const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 180) : null;

/**
 * PandaScore's hierarchy:
 * League -> Serie (the edition) -> Tournament (group/phase).
 * Do not display a bare "Group A" / "Playoffs" as the championship.
 * A missing parent cannot be guessed from the stage name.
 */
export function pandaTournamentIdentity(value: unknown): {
  title: string | null;
  stage: string | null;
} {
  const m = obj(value), t = obj(m.tournament);
  const series = obj(m.serie), league = obj(m.league);
  const embeddedLeague = obj(series.league);
  const titleLeague = str(league.name) ?? str(embeddedLeague.name);
  const fullSeries = str(series.full_name);
  const seriesName = fullSeries ?? str(series.name);
  const stage = str(m.stage) ?? str(t.name) ?? str(m.name);
  const title = seriesName && titleLeague
    ? seriesName.toLocaleLowerCase().includes(titleLeague.toLocaleLowerCase())
      ? seriesName : titleLeague + " " + seriesName
    : seriesName ?? titleLeague;

  // A tournament name can itself be a complete championship; keep it only
  // if the parent identity is absent and the name isn't a generic stage.
  const tournamentTitle = str(t.name) ?? str(m.name);
  const candidate = title ??
    (tournamentTitle && !looksLikeCompetitionStage(tournamentTitle) ? tournamentTitle : null);

  return {
    title: candidate && !looksLikeCompetitionStage(candidate) ? candidate : null,
    stage: stage && (looksLikeCompetitionStage(stage) || stage !== candidate) ? stage : null,
  };
}
