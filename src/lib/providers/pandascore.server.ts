import { normalizePandascoreMatches } from "./pandascore";
import { slugify } from "./normalize";
import type { NormalizedMatch, NormalizedTeam } from "./types";

const SOURCE = "pandascore";

/** Keep all PandaScore access on the server. Never expose tokens in URL or logs. */
async function fetchMatches(status: "upcoming" | "running", token: string, timestamp: string) {
  const output: NormalizedMatch[] = [];
  for (let page = 1; page <= 2; page++) {
    const url = new URL("https://api.pandascore.co/csgo/matches/" + status);
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", "100");
    let response: Response;
    try {
      response = await fetch(url.toString(), {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error("PandaScore indisponível ou tempo de espera excedido.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("PandaScore recusou a credencial ou o acesso contratado.");
    }
    if (response.status === 429) throw new Error("Limite de chamadas da PandaScore atingido.");
    if (!response.ok) throw new Error("Falha na PandaScore: HTTP " + response.status + ".");
    const data: unknown = await response.json();
    output.push(...normalizePandascoreMatches(data, timestamp));
    if (!Array.isArray(data) || data.length < 100) break;
  }
  return output;
}

async function entityId(db: any, type: "team" | "match", externalId: string): Promise<string | null> {
  const { data, error } = await db.from("external_ids").select("entity_id")
    .eq("entity_type", type).eq("source_id", SOURCE).eq("external_id", externalId).maybeSingle();
  if (error) throw new Error("Falha na consulta dos IDs externos.");
  return data?.entity_id || null;
}

async function link(db: any, type: "team" | "match", externalId: string, id: string) {
  const { error } = await db.from("external_ids").upsert({
    source_id: SOURCE, entity_type: type, external_id: externalId, entity_id: id,
  }, { onConflict: "source_id,entity_type,external_id" });
  if (error) throw new Error("Falha ao registrar ID externo.");
}

async function persistTeam(db: any, team: NormalizedTeam | null) {
  if (!team) return null;
  const values = {
    name: team.name, short_name: team.shortName,
    logo_url: team.logoUrl, country: team.country,
    source_id: SOURCE, source_url: team.sourceUrl, fetched_at: team.fetchedAt,
  };
  const known = await entityId(db, "team", team.externalId);
  if (known) {
    const { error } = await db.from("teams").update(values).eq("id", known);
    if (error) throw new Error("Falha ao atualizar equipe.");
    return known;
  }
  const slug = slugify(team.name);
  if (!slug) return null;
  const { data, error } = await db.from("teams").upsert({ slug, ...values }, {
    onConflict: "slug",
  }).select("id").single();
  if (error || !data?.id) throw new Error("Falha ao salvar equipe.");
  await link(db, "team", team.externalId, data.id);
  return data.id as string;
}

async function persistTournament(db: any, match: NormalizedMatch) {
  if (!match.tournament) return null;
  const { data, error } = await db.from("tournaments").upsert({
    slug: "pandascore-" + match.tournament.externalId,
    name: match.tournament.name,
    tier: match.tournament.tier,
    source_id: SOURCE,
    source_url: "https://api.pandascore.co/tournaments/" + encodeURIComponent(match.tournament.externalId),
    fetched_at: match.fetchedAt,
  }, { onConflict: "slug" }).select("id").single();
  if (error || !data?.id) throw new Error("Falha ao salvar torneio.");
  return data.id as string;
}

/** Updates real fixtures in PostgreSQL, idempotent by provider IDs. */
export async function syncPandascoreSchedule() {
  const token = process.env.PANDASCORE_API_KEY;
  if (!token) throw new Error("Configure PANDASCORE_API_KEY em Settings > Secrets.");
  if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
    throw new Error("Antes de importar, confirme licença PandaScore para uso ligado a apostas e configure PANDASCORE_BETTING_LICENSE_APPROVED=true.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const fetchedAt = new Date().toISOString();
  const [upcoming, running] = await Promise.all([
    fetchMatches("upcoming", token, fetchedAt),
    fetchMatches("running", token, fetchedAt),
  ]);
  const deduped = new Map<string, NormalizedMatch>();
  for (const match of [...upcoming, ...running]) deduped.set(match.externalId, match);
  // A versão anterior consultava os mesmos IDs, times e torneios repetidamente,
  // em sequência, gerando centenas de round-trips para uma única agenda.
  const fixtures = [...deduped.values()];
  const knownMatchIds = new Map<string, string>();
  for (let i = 0; i < fixtures.length; i += 100) {
    const ids = fixtures.slice(i, i + 100).map((m) => m.externalId);
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", SOURCE)
      .eq("entity_type", "match")
      .in("external_id", ids);
    if (error) throw new Error("Falha ao consultar IDs existentes de partidas.");
    for (const item of data ?? []) knownMatchIds.set(item.external_id, item.entity_id);
  }

  // Guardar a Promise evita gravar duas vezes a mesma equipe ou torneio,
  // mesmo quando partidas do mesmo evento são processadas em paralelo.
  const teams = new Map<string, Promise<string | null>>();
  const tournaments = new Map<string, Promise<string | null>>();
  const teamId = (team: NormalizedTeam | null): Promise<string | null> => {
    if (!team) return Promise.resolve(null);
    const cached = teams.get(team.externalId);
    if (cached) return cached;
    const pending = persistTeam(supabaseAdmin, team);
    teams.set(team.externalId, pending);
    return pending;
  };
  const tournamentId = (match: NormalizedMatch): Promise<string | null> => {
    if (!match.tournament) return Promise.resolve(null);
    const id = match.tournament.externalId;
    const cached = tournaments.get(id);
    if (cached) return cached;
    const pending = persistTournament(supabaseAdmin, match);
    tournaments.set(id, pending);
    return pending;
  };

  let imported = 0;
  const persistMatch = async (match: NormalizedMatch) => {
    const [team1Id, team2Id, tournamentIdValue] = await Promise.all([
      teamId(match.team1),
      teamId(match.team2),
      tournamentId(match),
    ]);
    const values = {
      team1_id: team1Id, team2_id: team2Id, tournament_id: tournamentIdValue,
      status: match.status, scheduled_at: match.scheduledAt, format: match.format,
      team1_score: match.team1Score, team2_score: match.team2Score,
      source_id: SOURCE, source_url: match.sourceUrl, fetched_at: fetchedAt,
      is_lan: match.isLan,
      live_updated_at: match.status === "live" ? fetchedAt : null,
    };
    const knownId = knownMatchIds.get(match.externalId);
    if (knownId) {
      const { error } = await supabaseAdmin.from("matches").update(values).eq("id", knownId);
      if (error) throw new Error("Falha ao atualizar partida.");
    } else {
      const { data, error } = await supabaseAdmin.from("matches").insert(values).select("id").single();
      if (error || !data?.id) throw new Error("Falha ao inserir partida.");
      await link(supabaseAdmin, "match", match.externalId, data.id);
      knownMatchIds.set(match.externalId, data.id);
    }
    imported++;
  };

  // Lotes pequenos evitam sobrecarregar o banco e são muito mais rápidos
  // do que executar todo o trabalho estritamente em série.
  for (let i = 0; i < fixtures.length; i += 6) {
    await Promise.all(fixtures.slice(i, i + 6).map(persistMatch));
  }
  return { fetched: fixtures.length, imported };
}
