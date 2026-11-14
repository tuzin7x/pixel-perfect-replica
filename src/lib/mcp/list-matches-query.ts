/**
 * Query and text of the MCP `list_matches` tool (re-audit F10, 2026-11-14), kept apart from the tool
 * definition (zod / mcp-js) so it is tested in both test runtimes (the owner's runner runs vitest under
 * bun, where importing the tool module in a test failed). The team filter used to run on the first 500
 * rows AFTER the limit, so a team that only appeared later read as "no matches": the name now resolves
 * to team ids first and the filter runs in the query, before the limit; one extra row says whether the
 * page was cut. RLS applies (the caller passes the user's client).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const MAX_TEAM_MATCHES = 100;
export const DEFAULT_LIMIT = 25;
export const MATCH_SELECT =
  "id, status, format, scheduled_at, stage, is_lan, team1_score, team2_score, source_id, source_url, fetched_at, tournament:tournaments(name), team1:teams!matches_team1_id_fkey(id,name), team2:teams!matches_team2_id_fkey(id,name)";

/** Literal text for ILIKE: `%`, `_` and PostgREST's `*` wildcard are dropped, so "a_b" never widens the search. */
export const likeLiteral = (s: string) => s.replace(/[%_*]/g, "").trim();

/** A user-facing refusal (the tool turns it into a ToolError). */
export class ListMatchesError extends Error {}

export type MatchesPage<R> = { rows: R[]; truncated: boolean; nextOffset: number | null; from: number; unknownTeam: string | null };

export async function listMatchesPage<R = Record<string, unknown>>(supabase: Db,
  a: { status?: string | undefined; team?: string | undefined; limit?: number | undefined; offset?: number | undefined }): Promise<MatchesPage<R>> {
  const size = a.limit ?? DEFAULT_LIMIT;
  const from = a.offset ?? 0;
  let teamIds: string[] | null = null;
  if (a.team) {
    const text = likeLiteral(a.team);
    if (!text) throw new ListMatchesError("Informe parte do nome de uma equipe.");
    const { data: teams, error } = await supabase.from("teams").select("id")
      .ilike("name", `%${text}%`).order("name").limit(MAX_TEAM_MATCHES + 1);
    if (error) throw new Error(`Erro ao ler equipes: ${error.message}`);
    if ((teams ?? []).length > MAX_TEAM_MATCHES)
      throw new ListMatchesError(`Mais de ${MAX_TEAM_MATCHES} equipes contêm "${text}": refine o nome da equipe.`);
    const ids: string[] = (teams ?? []).map((t: { id: string }) => t.id);
    if (!ids.length) return { rows: [], truncated: false, nextOffset: null, from, unknownTeam: text };
    teamIds = ids;
  }
  let q = supabase.from("matches").select(MATCH_SELECT);
  if (teamIds) {
    const list = teamIds.join(",");
    q = q.or(`team1_id.in.(${list}),team2_id.in.(${list})`);
  }
  if (a.status) q = q.eq("status", a.status);
  const { data, error } = await q.order("scheduled_at", { ascending: true }).order("id", { ascending: true }).range(from, from + size);
  if (error) throw new Error(`Erro ao ler partidas: ${error.message}`);
  const page = (data ?? []) as R[];
  const truncated = page.length > size;
  return { rows: page.slice(0, size), truncated, nextOffset: truncated ? from + size : null, from, unknownTeam: null };
}

type Line = { id: string; status: string; format: string | null; scheduled_at: string | null; team1: { name: string } | null; team2: { name: string } | null };
/** The tool's text answer: one line per match, plus an explicit "more" line when the page was cut. */
export function matchesText(lines: readonly Line[], p: Pick<MatchesPage<unknown>, "truncated" | "nextOffset" | "from" | "unknownTeam">): string {
  if (p.unknownTeam !== null) return `Nenhuma equipe registrada com "${p.unknownTeam}" no nome.`;
  if (!lines.length) return p.from > 0 ? "Nenhuma partida nesta página (offset além do fim da lista)."
    : "Nenhuma partida registrada. Nenhuma fonte de dados conectada ainda ou nenhum resultado para o filtro.";
  return lines.map((m) => `${m.id}: ${m.team1?.name ?? "?"} vs ${m.team2?.name ?? "?"} · ${m.status} · ${m.format ?? "—"} · ${m.scheduled_at ?? "sem data"}`)
    .join("\n") + (p.truncated ? `\n… há mais partidas: repita com offset=${p.nextOffset}.` : "");
}
