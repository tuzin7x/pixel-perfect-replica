import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_teams",
  title: "Listar equipes",
  description: "Lista equipes de CS2 registradas a partir de fontes conectadas, com busca opcional por nome.",
  inputSchema: {
    search: z.string().min(1).max(80).optional().describe("Parte do nome da equipe."),
    limit: z.number().int().min(1).max(100).optional().describe("Máximo de equipes (padrão 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, limit }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
    const supabase = supabaseForUser(ctx);
    let q = supabase.from("teams").select("id, name, short_name, country, source_id, source_url, fetched_at").order("name").limit(limit ?? 50);
    if (search) q = q.ilike("name", `%${search.replace(/[%_]/g, "")}%`);
    const { data, error } = await q;
    if (error) throw new ToolError(`Erro ao ler equipes: ${error.message}`);
    const teams = (data ?? []).map((t) => ({ ...t }));
    const text = teams.length === 0 ? "Nenhuma equipe registrada." : teams.map((t) => `${t.id}: ${t.name}${t.country ? ` (${t.country})` : ""}`).join("\n");
    return { content: [{ type: "text", text }], structuredContent: { teams } };
  },
});
