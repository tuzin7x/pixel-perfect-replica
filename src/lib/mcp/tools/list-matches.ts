import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

const SELECT =
  "id, status, format, scheduled_at, stage, is_lan, team1_score, team2_score, source_id, source_url, fetched_at, tournament:tournaments(name), team1:teams!matches_team1_id_fkey(id,name), team2:teams!matches_team2_id_fkey(id,name)";
/** Teams matched by the name filter before the match query (re-audit F10). More = ask to refine,
 * never a silent partial answer; keeps the PostgREST `in.(...)` list well under URL limits. */
export const MAX_TEAM_MATCHES = 100;
const DEFAULT_LIMIT = 25;

/** Literal text for ILIKE: `%`, `_` and PostgREST's `*` wildcard are dropped, so "a_b" never widens the search. */
export const likeLiteral = (s: string) => s.replace(/[%_*]/g, "").trim();

export default defineTool({
  name: "list_matches",
  title: "Listar partidas",
  description:
    "Lista partidas de CS2 registradas a partir de fontes conectadas, com filtro opcional por status e equipe e paginação (offset). Retorna lista vazia quando nenhuma fonte está conectada; indica quando há mais partidas.",
  inputSchema: {
    status: z.enum(["upcoming", "live", "finished", "cancelled", "postponed"]).optional().describe("Filtra pelo status da partida."),
    team: z.string().min(1).max(80).optional().describe("Parte do nome de uma equipe."),
    limit: z.number().int().min(1).max(100).optional().describe("Máximo de partidas (padrão 25)."),
    offset: z.number().int().min(0).max(100000).optional().describe("Partidas a pular, para a página seguinte (padrão 0)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ status, team, limit, offset }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
    const supabase = supabaseForUser(ctx);
    const size = limit ?? DEFAULT_LIMIT;
    const from = offset ?? 0;
    // Re-audit F10: the team filter used to run on the first 500 rows AFTER the limit, so a team that only
    // appeared later read as "no matches". The name now resolves to team ids first and the filter runs in
    // the query, before the limit; one extra row says whether the page was cut.
    let teamIds: string[] | null = null;
    if (team) {
      const text = likeLiteral(team);
      if (!text) throw new ToolError("Informe parte do nome de uma equipe.");
      const { data: teams, error: teamError } = await supabase.from("teams").select("id")
        .ilike("name", `%${text}%`).order("name").limit(MAX_TEAM_MATCHES + 1);
      if (teamError) throw new ToolError(`Erro ao ler equipes: ${teamError.message}`);
      if ((teams ?? []).length > MAX_TEAM_MATCHES)
        throw new ToolError(`Mais de ${MAX_TEAM_MATCHES} equipes contêm "${text}": refine o nome da equipe.`);
      teamIds = (teams ?? []).map((t) => t.id);
      if (!teamIds.length) {
        return { content: [{ type: "text", text: `Nenhuma equipe registrada com "${text}" no nome.` }],
          structuredContent: { matches: [], truncated: false, nextOffset: null } };
      }
    }
    let q = supabase.from("matches").select(SELECT);
    if (teamIds) {
      const list = teamIds.join(",");
      q = q.or(`team1_id.in.(${list}),team2_id.in.(${list})`);
    }
    if (status) q = q.eq("status", status);
    const { data, error } = await q.order("scheduled_at", { ascending: true }).order("id", { ascending: true })
      .range(from, from + size);
    if (error) throw new ToolError(`Erro ao ler partidas: ${error.message}`);
    const page = data ?? [];
    const truncated = page.length > size;
    const rows = page.slice(0, size);
    const nextOffset = truncated ? from + size : null;
    const matches = rows.map((m) => ({
      id: m.id,
      status: m.status,
      format: m.format,
      scheduled_at: m.scheduled_at,
      stage: m.stage,
      is_lan: m.is_lan,
      tournament: m.tournament?.name ?? null,
      team1: m.team1 ? { id: m.team1.id, name: m.team1.name } : null,
      team2: m.team2 ? { id: m.team2.id, name: m.team2.name } : null,
      team1_score: m.team1_score,
      team2_score: m.team2_score,
      source_id: m.source_id,
      source_url: m.source_url,
      fetched_at: m.fetched_at,
    }));
    const text =
      matches.length === 0
        ? from > 0
          ? "Nenhuma partida nesta página (offset além do fim da lista)."
          : "Nenhuma partida registrada. Nenhuma fonte de dados conectada ainda ou nenhum resultado para o filtro."
        : matches
            .map((m) => `${m.id}: ${m.team1?.name ?? "?"} vs ${m.team2?.name ?? "?"} · ${m.status} · ${m.format ?? "—"} · ${m.scheduled_at ?? "sem data"}`)
            .join("\n") + (truncated ? `\n… há mais partidas: repita com offset=${nextOffset}.` : "");
    return { content: [{ type: "text", text }], structuredContent: { matches, truncated, nextOffset } };
  },
});
