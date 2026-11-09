/**
 * Data-quality watchdog rules (pure). Each rule returns concrete issues with
 * the ids involved, so an admin can check them; nothing is auto-repaired.
 */
export type DqMatch = {
  id: string; status: string; scheduled_at: string | null; format: string | null;
  team1_id: string | null; team2_id: string | null; team1_score: number | null; team2_score: number | null;
  fetched_at?: string | null;
};
export type DqIssue = { rule: string; severity: "alta" | "media" | "baixa"; message: string; ids: string[] };

const need = (f: string | null) => (f?.toUpperCase() === "BO1" ? 1 : f?.toUpperCase() === "BO3" ? 2 : f?.toUpperCase() === "BO5" ? 3 : null);

/** Same pair of teams scheduled twice within 3 hours (duplicate fixture). */
export function duplicateFixtures(rows: readonly DqMatch[]): DqIssue[] {
  const by = new Map<string, DqMatch[]>();
  for (const r of rows) {
    if (!r.team1_id || !r.team2_id || !r.scheduled_at || r.status === "cancelled") continue;
    const k = [r.team1_id, r.team2_id].sort().join("|");
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  const out: DqIssue[] = [];
  for (const g of by.values()) {
    const s = g.sort((a, b) => Date.parse(a.scheduled_at!) - Date.parse(b.scheduled_at!));
    for (let i = 1; i < s.length; i++) {
      if (Date.parse(s[i]!.scheduled_at!) - Date.parse(s[i - 1]!.scheduled_at!) <= 3 * 3600_000)
        out.push({ rule: "partida_duplicada", severity: "alta", message: "Mesmo confronto duas vezes em menos de 3h.", ids: [s[i - 1]!.id, s[i]!.id] });
    }
  }
  return out;
}

/** Finished rows whose score is missing or inconsistent with the format. */
export function inconsistentScores(rows: readonly DqMatch[]): DqIssue[] {
  const bad = rows.filter((r) => {
    if (r.status !== "finished") return false;
    const n = need(r.format);
    if (n == null || r.team1_score == null || r.team2_score == null) return true;
    const hi = Math.max(r.team1_score, r.team2_score), lo = Math.min(r.team1_score, r.team2_score);
    return hi !== n || lo >= n || lo < 0;
  });
  return bad.length ? [{ rule: "placar_inconsistente", severity: "media", message: `${bad.length} partida(s) finalizada(s) sem placar completo para o formato (não entram no WinRate até corrigir).`, ids: bad.slice(0, 20).map((r) => r.id) }] : [];
}

/** Live for too long (likely a stale feed that never closed). */
export function staleLive(rows: readonly DqMatch[], now: number): DqIssue[] {
  const bad = rows.filter((r) => r.status === "live" && r.scheduled_at && now - Date.parse(r.scheduled_at) > 8 * 3600_000);
  return bad.length ? [{ rule: "ao_vivo_travado", severity: "media", message: `${bad.length} partida(s) "ao vivo" há mais de 8h.`, ids: bad.slice(0, 20).map((r) => r.id) }] : [];
}

/** Upcoming fixtures in the next 24h without both teams defined. */
export function missingTeams(rows: readonly DqMatch[], now: number): DqIssue[] {
  const bad = rows.filter((r) => r.status === "upcoming" && r.scheduled_at && Date.parse(r.scheduled_at) - now < 24 * 3600_000 && Date.parse(r.scheduled_at) > now && (!r.team1_id || !r.team2_id));
  return bad.length ? [{ rule: "times_indefinidos", severity: "baixa", message: `${bad.length} partida(s) nas próximas 24h ainda sem os dois times.`, ids: bad.slice(0, 20).map((r) => r.id) }] : [];
}

/** One external alias pointing to two of our teams, or one team with many aliases from one method. */
export function aliasConflicts(rows: readonly { source: string; alias: string; team_id: string }[]): DqIssue[] {
  const by = new Map<string, Set<string>>();
  for (const r of rows) { const k = r.source + "|" + r.alias.toLowerCase(); by.set(k, (by.get(k) ?? new Set()).add(r.team_id)); }
  const bad = [...by].filter(([, s]) => s.size > 1);
  return bad.length ? [{ rule: "alias_ambiguo", severity: "alta", message: `${bad.length} nome(s) externo(s) ligado(s) a mais de um time.`, ids: bad.slice(0, 20).map(([k]) => k) }] : [];
}

/** A source with no new data for longer than its expected cadence. */
export function staleSources(sources: readonly { name: string; last: string | null; maxHours: number }[], now: number): DqIssue[] {
  return sources.flatMap((s) => {
    const t = s.last ? Date.parse(s.last) : NaN;
    if (Number.isFinite(t) && now - t <= s.maxHours * 3600_000) return [];
    const age = (ms: number) => ms < 3 * 3600_000 ? Math.round(ms / 60_000) + " min" : Math.round(ms / 3600_000) + "h";
    return [{ rule: "fonte_parada", severity: "alta" as const, message: `${s.name}: sem dados novos há ${Number.isFinite(t) ? age(now - t) : "tempo indeterminado"} (esperado ≤ ${age(s.maxHours * 3600_000)}).`, ids: [] }];
  });
}

export function dataQualityIssues(input: {
  matches: readonly DqMatch[]; aliases: readonly { source: string; alias: string; team_id: string }[];
  sources: readonly { name: string; last: string | null; maxHours: number }[]; now: number;
}): DqIssue[] {
  const order = { alta: 0, media: 1, baixa: 2 };
  return [
    ...staleSources(input.sources, input.now), ...duplicateFixtures(input.matches), ...aliasConflicts(input.aliases),
    ...inconsistentScores(input.matches), ...staleLive(input.matches, input.now), ...missingTeams(input.matches, input.now),
  ].sort((a, b) => order[a.severity] - order[b.severity]);
}
