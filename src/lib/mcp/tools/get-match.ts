import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "get_match",
  title: "Detalhes da partida",
  description:
    "Retorna uma partida pelo ID com as previsões registradas pelo modelo quantitativo (se houver). Nunca inventa probabilidades: sem previsão, informa que não existe.",
  inputSchema: { match_id: z.string().uuid().describe("ID da partida, obtido em list_matches.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ match_id }, ctx) => {
    if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
    const supabase = supabaseForUser(ctx);
    const [{ data: m, error }, { data: preds, error: pErr }] = await Promise.all([
      supabase
        .from("matches")
        .select("id, status, format, scheduled_at, stage, is_lan, team1_score, team2_score, source_id, source_url, fetched_at, tournament:tournaments(name), team1:teams!matches_team1_id_fkey(id,name), team2:teams!matches_team2_id_fkey(id,name)")
        .eq("id", match_id)
        .maybeSingle(),
      supabase
        .from("predictions")
        .select("id, model_version_id, created_at, is_pre_match, team1_win_prob, team2_win_prob, confidence, brier, log_loss")
        .eq("match_id", match_id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    if (error) throw new ToolError(`Erro ao ler partida: ${error.message}`);
    if (pErr) throw new ToolError(`Erro ao ler previsões: ${pErr.message}`);
    if (!m) throw new ToolError("Partida não encontrada.");
    const match = {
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
    };
    const predictions = (preds ?? []).map((p) => ({ ...p }));
    const head = `${match.team1?.name ?? "?"} vs ${match.team2?.name ?? "?"} · ${match.status} · ${match.format ?? "—"}`;
    const predText =
      predictions.length === 0
        ? "Nenhuma previsão registrada para esta partida."
        : predictions.map((p) => `Modelo ${p.model_version_id} (${p.created_at}): ${p.team1_win_prob} / ${p.team2_win_prob}`).join("\n");
    return { content: [{ type: "text", text: `${head}\n${predText}` }], structuredContent: { match, predictions } };
  },
});
