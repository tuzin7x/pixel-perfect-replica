import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { ListMatchesError, listMatchesPage, matchesText } from "../list-matches-query";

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
    // Re-audit F10: the team filter runs in the query, before the limit (list-matches-query.ts).
    let page;
    try {
      page = await listMatchesPage<any>(supabase, { status, team, limit, offset });
    } catch (e) {
      throw new ToolError(e instanceof ListMatchesError || e instanceof Error ? e.message : "Erro ao ler partidas.");
    }
    const { rows, truncated, nextOffset } = page;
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
    const text = matchesText(matches, page);
    return { content: [{ type: "text", text }], structuredContent: { matches, truncated, nextOffset } };
  },
});
