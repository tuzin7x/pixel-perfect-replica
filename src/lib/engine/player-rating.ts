/**
 * Player-level rating (research, pure). Team strength = blend of the team's
 * own Elo and the mean rating of the five players on its dated roster. Every
 * series moves the team Elo AND each player's rating, so when a player moves
 * teams (or a stand-in plays) the new line-up's strength reflects the players'
 * own history the same day, instead of waiting weeks for the team Elo.
 * Rosters must be as-of (published before the forecast); a player first seen
 * starts at his team's current Elo. Odds never enter.
 */
export const PLAYER_RATING_VERSION = "player-v1";
export type PlayerParams = { kTeam: number; kPlayer: number; base: number; weight: number; minKnown: number };
/** Predeclared: team K24 (production), player K16, 50/50 blend when >= 3 known players. */
export const PLAYER_PARAMS: PlayerParams = { kTeam: 24, kPlayer: 16, base: 1500, weight: 0.5, minKnown: 3 };

const E = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

/** Dated roster lookup: latest roster published at or before `at`. */
export class RosterBook {
  private by = new Map<string, { at: number; players: string[] }[]>();
  add(team: string, at: number, players: readonly string[]) {
    const list = this.by.get(team) ?? [];
    list.push({ at, players: [...new Set(players.map((p) => p.toLowerCase()))] });
    list.sort((x, y) => x.at - y.at);
    this.by.set(team, list);
  }
  at(team: string, at: number, maxAgeDays = 75): string[] | null {
    const list = this.by.get(team);
    if (!list) return null;
    let found: { at: number; players: string[] } | null = null;
    for (const x of list) { if (x.at <= at) found = x; else break; }
    if (!found || at - found.at > maxAgeDays * 86400_000) return null;
    return found.players;
  }
}

export class PlayerRating {
  private team = new Map<string, number>();
  private player = new Map<string, number>();
  constructor(private p: PlayerParams = PLAYER_PARAMS) {}

  teamElo(t: string): number { return this.team.get(t) ?? this.p.base; }

  /** Effective strength of a line-up; falls back to the team Elo. */
  strength(t: string, roster: readonly string[] | null): { r: number; known: number } {
    const te = this.teamElo(t);
    if (!roster?.length) return { r: te, known: 0 };
    const known = roster.filter((x) => this.player.has(x));
    if (known.length < this.p.minKnown) return { r: te, known: known.length };
    const pm = roster.reduce((s, x) => s + (this.player.get(x) ?? te), 0) / roster.length;
    return { r: (1 - this.p.weight) * te + this.p.weight * pm, known: known.length };
  }

  win(a: string, b: string, ra: readonly string[] | null, rb: readonly string[] | null): number {
    return E(this.strength(a, ra).r, this.strength(b, rb).r);
  }

  update(a: string, b: string, ra: readonly string[] | null, rb: readonly string[] | null, aWon: boolean) {
    const e = this.win(a, b, ra, rb), d = (aWon ? 1 : 0) - e;
    for (const [t, roster, sign] of [[a, ra, 1], [b, rb, -1]] as const) {
      const te = this.teamElo(t);
      for (const x of roster ?? []) if (!this.player.has(x)) this.player.set(x, te);
      this.team.set(t, te + sign * this.p.kTeam * d);
      for (const x of roster ?? []) this.player.set(x, this.player.get(x)! + sign * this.p.kPlayer * d);
    }
  }
}
