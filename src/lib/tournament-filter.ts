/**
 * A PandaScore edition may have several tournament-stage IDs with the same
 * championship title. The dashboard picker groups by DISPLAY NAME, not by ID;
 * filtering must use the same key to preserve games from every stage.
 */
type MatchWithTournament = {
  tournament?: { id: string; name: string } | null;
};

export function tournamentNameKey(name: string | null | undefined): string {
  return (name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

export type TournamentFilterOption = { key: string; name: string };

/** Exactly one visible item per normalized championship name. */
export function tournamentFilterOptions(matches: readonly MatchWithTournament[]): TournamentFilterOption[] {
  const byName = new Map<string, string>();
  for (const match of matches) {
    const name = match.tournament?.name?.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = tournamentNameKey(name);
    if (!byName.has(key)) byName.set(key, name);
  }
  return [...byName].map(([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
}

/** A selected championship includes all of its PandaScore tournament IDs. */
export function matchesTournamentFilter(match: MatchWithTournament, selected: string): boolean {
  return selected === "all" || (
    !!match.tournament?.name && tournamentNameKey(match.tournament.name) === selected
  );
}
