import { normalizePandascoreMatches } from "./pandascore";
import type { NormalizedMatch } from "./types";

/** Pequena consulta de status para manter o painel atualizado sem publicar o site. */
async function readStatus(endpoint: "running" | "past", apiKey: string, at: string) {
  const url = new URL("https://api.pandascore.co/csgo/matches/" + endpoint);
  url.searchParams.set("page", "1");
  url.searchParams.set("per_page", "100");
  if (endpoint === "past") url.searchParams.set("sort", "-begin_at");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: "Bearer " + apiKey, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("PandaScore indisponível ou demorou a responder.");
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("PandaScore recusou o acesso configurado.");
  if (response.status === 429)
    throw new Error("Limite de consultas da PandaScore atingido.");
  if (!response.ok) throw new Error("PandaScore HTTP " + response.status);
  return normalizePandascoreMatches(await response.json(), at);
}

/**
 * Verifica jogos em andamento e concluídos recentemente sem reinserir todo
 * o calendário, equipes e torneios. Atualiza SOMENTE partidas existentes.
 * O retorno não contém segredos nem dados não públicos.
 */
export async function refreshPandascoreLiveMatches() {
  const apiKey = process.env.PANDASCORE_API_KEY;
  if (!apiKey) throw new Error("Configure a chave PandaScore nos Secrets.");
  if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
    throw new Error("Verifique a autorização da licença antes de consultar a PandaScore.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const fetchedAt = new Date().toISOString();
  const [running, past] = await Promise.all([
    readStatus("running", apiKey, fetchedAt),
    readStatus("past", apiKey, fetchedAt),
  ]);

  // Running wins if a provider includes a transition in both endpoint lists.
  const byExternalId = new Map<string, NormalizedMatch>();
  for (const m of [...past, ...running]) byExternalId.set(m.externalId, m);
  const externalIds = [...byExternalId.keys()];
  const externalToLocal = new Map<string, string>();
  for (let offset = 0; offset < externalIds.length; offset += 100) {
    const chunk = externalIds.slice(offset, offset + 100);
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", "pandascore").eq("entity_type", "match")
      .in("external_id", chunk);
    if (error) throw new Error("Falha ao localizar partidas existentes.");
    for (const row of data ?? []) externalToLocal.set(row.external_id, row.entity_id);
  }

  const ids = [...new Set(externalToLocal.values())];
  const current = new Map<string, {
    id: string; status: string; team1_score: number | null;
    team2_score: number | null;
  }>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data, error } = await supabaseAdmin.from("matches")
      .select("id,status,team1_score,team2_score")
      .in("id", ids.slice(offset, offset + 100));
    if (error) throw new Error("Falha ao consultar status armazenados.");
    for (const row of data ?? []) current.set(row.id, row);
  }

  const changes: Array<{ id: string; match: NormalizedMatch }> = [];
  for (const [externalId, match] of byExternalId) {
    const id = externalToLocal.get(externalId);
    if (!id) continue;
    const row = current.get(id);
    if (!row) continue;
    // Do not downgrade completed games to upcoming, and don't erase scores.
    const stateChanged = row.status !== match.status;
    const scoreChanged =
      (match.team1Score != null && row.team1_score !== match.team1Score) ||
      (match.team2Score != null && row.team2_score !== match.team2Score);
    if (stateChanged || scoreChanged) changes.push({ id, match });
  }

  let updated = 0;
  for (let offset = 0; offset < changes.length; offset += 8) {
    const chunk = changes.slice(offset, offset + 8);
    await Promise.all(chunk.map(async ({ id, match }) => {
      const values: {
        status: NormalizedMatch["status"]; fetched_at: string;
        live_updated_at?: string;
        team1_score?: number; team2_score?: number;
      } = { status: match.status, fetched_at: fetchedAt };
      if (match.status === "live") values.live_updated_at = fetchedAt;
      if (match.team1Score != null) values.team1_score = match.team1Score;
      if (match.team2Score != null) values.team2_score = match.team2Score;
      const { error } = await supabaseAdmin.from("matches").update(values).eq("id", id);
      if (error) throw new Error("Falha ao atualizar status de uma partida.");
      updated++;
    }));
  }

  return { checked: byExternalId.size, running: running.length, updated, fetchedAt };
}
