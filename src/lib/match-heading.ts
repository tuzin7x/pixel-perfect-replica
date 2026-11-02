/** PandaScore's tournament may be named "Group A"; this is a phase, not the event. */
export function looksLikeCompetitionStage(name: string): boolean {
  return /^(?:group(?:s)?(?:\s+stage)?(?:\s+[a-z0-9-]+)?|play[-\s]?offs?|regular\s+season|(?:quarter|semi)[-\s]?finals?|finals?|swiss(?:\s+stage)?|qualifiers?|(?:last|round)\s+\d+|stage\s+\d+)$/i.test(name.trim());
}

export function matchHeading(opts: {
  tournamentName: string | null | undefined;
  stage: string | null | undefined;
  liveEventName?: string | null;
}): { title: string; stage: string | null } {
  const raw = opts.tournamentName?.trim() ?? "";
  const stageFromTitle = raw && looksLikeCompetitionStage(raw) ? raw : null;
  const providedStage = opts.stage?.trim() || stageFromTitle;
  const event = opts.liveEventName?.trim();
  return {
    title: event && !looksLikeCompetitionStage(event) ? event
      : stageFromTitle ? "Campeonato não informado" : raw || "Campeonato não informado",
    stage: providedStage || null,
  };
}
