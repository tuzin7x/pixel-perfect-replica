import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "../supabase";
import { IMPLEMENTATION_STATUS } from "@/lib/implementation-status";

export default defineTool({
  name: "get_platform_status",
  title: "Estado da plataforma",
  description:
    "Mostra quais fontes de dados estão conectadas e o estado de implementação de cada funcionalidade (pronto, aguardando integração, não iniciado). Use antes de interpretar ausência de dados.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_args, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
    const supabase = supabaseForUser(ctx);
    const { data, error } = await supabase.from("data_sources").select("id, name, kind, status, priority, last_sync_at").order("priority");
    if (error) throw new ToolError(`Erro ao ler fontes: ${error.message}`);
    const sources = (data ?? []).map((s) => ({ ...s }));
    const features = IMPLEMENTATION_STATUS.map((i) => ({ ...i }));
    const text = [
      "Fontes:",
      ...sources.map((s) => `- ${s.name}: ${s.status}${s.last_sync_at ? ` (última sync ${s.last_sync_at})` : ""}`),
      "Funcionalidades:",
      ...features.map((f) => `- [${f.state}] Etapa ${f.stage}: ${f.area}`),
    ].join("\n");
    return { content: [{ type: "text", text }], structuredContent: { sources, features } };
  },
});
