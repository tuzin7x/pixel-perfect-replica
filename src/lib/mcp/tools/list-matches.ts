import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

const SELECT =
  "id, status, format, scheduled_at, stage, is_lan, team1_score, team2_score, source_id, source_url, fetched_at, tournament:tournaments(name), team1:teams!matches_team1_id_fkey(id,name), team2:teams!matches_team2_id_fkey(id,name)";

export default defineTool({
  name: "list_matches",
  title: "Listar partidas",
  description:
    "Lista partidas de CS2 registradas a partir de fontes conectadas, com filtro opcional por status e equipe. Retorna lista vazia quando nenhuma fonte está conectada.",
  inputSchema: {
    status: z.enum(["upcoming", "live", "finished", "cancelled", "postponed"]).optional().describe("Filtra pelo status da partida."),
    team: z.string().min(1).max(80).optional().describe("Parte do nome de uma equipe."),
    limit: z.number().int().min(1).max(100).optional().describe("Máximo de partidas (padrão 25)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ status, team, limit }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
    const supabase = supabaseForUser(ctx);
    let q = supabase.from("matches").select(SELECT).order("scheduled_at", { ascending: true }).limit(team ? 500 : (limit ?? 25));
    if (status) q = q.eq("status", status);
    const { data, error } = await q;
    if (error) throw new ToolError(`Erro ao ler partidas: ${error.message}`);
    let rows = data ?? [];
    if (team) {
      const t = team.toLowerCase();
      rows = rows.filter((m) => `${m.team1?.name ?? ""} ${m.team2?.name ?? ""}`.toLowerCase().includes(t));
    }
    rows = rows.slice(0, limit ?? 25);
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
        ? "Nenhuma partida registrada. Nenhuma fonte de dados conectada ainda ou nenhum resultado para o filtro."
        : matches
            .map((m) => `${m.id}: ${m.team1?.name ?? "?"} vs ${m.team2?.name ?? "?"} · ${m.status} · ${m.format ?? "—"} · ${m.scheduled_at ?? "sem data"}`)
            .join("\n");
    return { content: [{ type: "text", text }], structuredContent: { matches } };
  },
});
