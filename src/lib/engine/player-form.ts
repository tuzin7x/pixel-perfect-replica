/**
 * Player behaviour from official FACEIT data (owner 2026-11-24: "comportamento dos jogadores… evidências reais").
 * Before the match: each player's normal (median of the last FACEIT matches: kills per round, ADR, K/D).
 * After each map FACEIT publishes: the map line of every player against his normal. A player far below his normal is
 * a fact to look at, never proof (bad days happen); several players of the same team far below on the same map is
 * the stronger sign. Pure parsing; display only (in test), never a pick, result or settlement input.
 */

export interface PlayerLine { kills: number; deaths: number; adr: number | null; kr: number | null; rounds: number | null }
export interface Baseline { n: number; kr: number | null; adr: number | null; kd: number | null }
export interface MapPlayer extends PlayerLine { id: string; nickname: string; team: 0 | 1 }
export interface MapStats { map: string; score: string; players: MapPlayer[] }
export type FormLevel = "normal" | "abaixo" | "muito_abaixo" | "acima" | "sem_base";

const num = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(x) ? x : null;
};
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

function lineOf(st: Record<string, unknown>): PlayerLine | null {
  const kills = num(st["Kills"]), deaths = num(st["Deaths"]);
  if (kills === null || deaths === null) return null;
  const rounds = num(st["Rounds"]);
  const kr = num(st["K/R Ratio"]) ?? (rounds ? kills / rounds : null);
  return { kills, deaths, adr: num(st["ADR"]), kr, rounds };
}

/** FACEIT `/players/{id}/games/cs2/stats` -> the player's recent map lines. */
export function parsePlayerHistory(raw: unknown): PlayerLine[] {
  const items: any[] = Array.isArray((raw as any)?.items) ? (raw as any).items : [];
  return items.map((it) => (it?.stats && typeof it.stats === "object" ? lineOf(it.stats) : null)).filter((x): x is PlayerLine => !!x);
}

export function baselineOf(lines: PlayerLine[]): Baseline {
  const kr = lines.map((l) => l.kr).filter((x): x is number => x !== null && x >= 0);
  const adr = lines.map((l) => l.adr).filter((x): x is number => x !== null && x >= 0);
  const kd = lines.filter((l) => l.deaths > 0).map((l) => l.kills / l.deaths);
  return { n: lines.length, kr: median(kr), adr: median(adr), kd: median(kd) };
}

/** FACEIT `/matches/{id}/stats` -> one entry per finished map with every player's line (team 0 = first FACEIT team). */
export function parseMatchStats(raw: unknown): MapStats[] {
  const rounds: any[] = Array.isArray((raw as any)?.rounds) ? (raw as any).rounds : [];
  return rounds.map((r) => {
    const teams: any[] = Array.isArray(r?.teams) ? r.teams : [];
    const players: MapPlayer[] = [];
    teams.slice(0, 2).forEach((t, ti) => {
      for (const p of Array.isArray(t?.players) ? t.players : []) {
        const l = p?.player_stats && typeof p.player_stats === "object" ? lineOf(p.player_stats) : null;
        if (l && typeof p.player_id === "string") players.push({ ...l, id: p.player_id, nickname: String(p.nickname ?? p.player_id).slice(0, 40), team: ti as 0 | 1 });
      }
    });
    return { map: String(r?.round_stats?.Map ?? "?").replace(/^de_/, ""), score: String(r?.round_stats?.Score ?? ""), players };
  }).filter((m) => m.players.length > 0);
}

/** One map line against the player's normal. Needs 8+ past maps; both kills per round and ADR must agree. */
export function formOf(line: PlayerLine, base: Baseline | undefined): { level: FormLevel; krRatio: number | null; adrRatio: number | null } {
  if (!base || base.n < 8 || !base.kr) return { level: "sem_base", krRatio: null, adrRatio: null };
  const krRatio = line.kr !== null ? line.kr / base.kr : null;
  const adrRatio = line.adr !== null && base.adr ? line.adr / base.adr : null;
  if (krRatio === null) return { level: "sem_base", krRatio, adrRatio };
  const low = (r: number | null, t: number) => r === null || r <= t;
  if (krRatio <= 0.55 && low(adrRatio, 0.6)) return { level: "muito_abaixo", krRatio, adrRatio };
  if (krRatio <= 0.75 && low(adrRatio, 0.8)) return { level: "abaixo", krRatio, adrRatio };
  if (krRatio >= 1.35) return { level: "acima", krRatio, adrRatio };
  return { level: "normal", krRatio, adrRatio };
}

/** Teams with 2+ players far below their normal on the same map (the stronger sign). */
export function teamCollapses(maps: MapStats[], bases: Map<string, Baseline>): { map: string; team: 0 | 1; players: string[] }[] {
  const out: { map: string; team: 0 | 1; players: string[] }[] = [];
  for (const m of maps) for (const team of [0, 1] as const) {
    const low = m.players.filter((p) => p.team === team && formOf(p, bases.get(p.id)).level === "muito_abaixo").map((p) => p.nickname);
    if (low.length >= 2) out.push({ map: m.map, team, players: low });
  }
  return out;
}
