/**
 * GRID live score via Polymarket (owner decision 2026-11-25, option "a"): for CS2 the Polymarket page itself shows only
 * the series and each map's round score from GRID (its rich player/economy panel exists only for League of Legends).
 * Pure: turns two consecutive series states into Live Log lines (round won by whom, map finished, series finished).
 */
export interface GridTeam { id: string; name: string; score: number; won?: boolean }
export interface GridGame { sequenceNumber: number; started: boolean; finished: boolean; teams: GridTeam[] }
export interface GridSeriesState { started: boolean; finished: boolean; format?: string; teams: GridTeam[]; games: GridGame[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Index (0 = team 1 of the page) of a GRID team, by name. */
export function sideOf(name: string, team1: string, team2: string): 0 | 1 | null {
  const n = norm(name), a = norm(team1), b = norm(team2);
  const hit = (x: string) => !!x && !!n && (x.includes(n) || n.includes(x));
  if (hit(a) && !hit(b)) return 0;
  if (hit(b) && !hit(a)) return 1;
  return null;
}

export interface GridLine { key: string; kind: "round" | "map" | "serie" | "start"; text: string; side: 0 | 1 | null }

export function gridLines(prev: GridSeriesState | null, next: GridSeriesState, team1: string, team2: string): GridLine[] {
  const nameOf = (t: GridTeam) => { const s = sideOf(t.name, team1, team2); return s === 0 ? team1 : s === 1 ? team2 : t.name; };
  const out: GridLine[] = [];
  if (!prev) {
    const g = next.games.filter((x) => x.started).at(-1);
    const maps = next.teams.map((t) => `${nameOf(t)} ${t.score}`).join(" x ");
    out.push({ key: `start`, kind: "start", side: null, text: `Placar da GRID conectado: mapas ${maps}${g ? ` · mapa ${g.sequenceNumber}: ${g.teams.map((t) => t.score).join("–")}` : ""}` });
    return out;
  }
  for (const g of next.games) {
    const p = prev.games.find((x) => x.sequenceNumber === g.sequenceNumber);
    for (const t of g.teams) {
      const before = p?.teams.find((x) => x.id === t.id)?.score ?? 0;
      const diff = t.score - before;
      if (diff >= 1 && diff <= 3) {
        const score = g.teams.map((x) => x.score).join("–");
        for (let k = 1; k <= diff; k++) out.push({ key: `r:${g.sequenceNumber}:${t.id}:${before + k}`, kind: "round", side: sideOf(t.name, team1, team2),
          text: `Mapa ${g.sequenceNumber} · round ${g.teams.reduce((s, x) => s + x.score, 0) - (diff - k)}: ${nameOf(t)} venceu (${score})` });
      }
    }
    if (g.finished && !p?.finished) {
      const w = g.teams.find((t) => t.won) ?? [...g.teams].sort((a, b) => b.score - a.score)[0];
      if (w) out.push({ key: `m:${g.sequenceNumber}`, kind: "map", side: sideOf(w.name, team1, team2), text: `Mapa ${g.sequenceNumber} encerrado: ${nameOf(w)} venceu ${g.teams.map((x) => x.score).join("–")}` });
    }
  }
  if (next.finished && !prev.finished) {
    const w = next.teams.find((t) => t.won);
    if (w) out.push({ key: "s", kind: "serie", side: sideOf(w.name, team1, team2), text: `Série encerrada: ${nameOf(w)} venceu ${next.teams.map((t) => t.score).join("–")}` });
  }
  return out;
}
