import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizePandascoreMatches } from "@/lib/providers/pandascore";
import type { NormalizedMatch } from "@/lib/providers/types";

type PlayerSummary = { id: string; nickname: string; imageUrl: string | null };

async function pandaRequest(url: URL, key: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new Error("A PandaScore não respondeu. Tente novamente mais tarde.");
  }
  if (response.status === 429) throw new Error("Limite da PandaScore atingido. Aguarde a próxima atualização.");
  if (response.status === 401 || response.status === 403) {
    throw new Error("A PandaScore não permitiu consultar o histórico/roster com esta credencial.");
  }
  if (!response.ok) throw new Error("Consulta de contexto indisponível na PandaScore.");
  return response.json();
}

function parsePlayers(value: unknown): PlayerSummary[] {
  const root = value && typeof value === "object" ? value as Record<string, unknown> : null;
  const raw = root?.players;
  if (!Array.isArray(raw)) return [];
  const players = raw.flatMap((p): PlayerSummary[] => {
    if (!p || typeof p !== "object") return [];
    const item = p as Record<string, unknown>;
    const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : null;
    const nickname = typeof item.name === "string" ? item.name.trim()
      : typeof item.slug === "string" ? item.slug.trim() : "";
    if (!id || !nickname) return [];
    return [{
      id,
      nickname: nickname.slice(0, 80),
      imageUrl: typeof item.image_url === "string" && /^https:\/\//.test(item.image_url)
        ? item.image_url : null,
    }];
  });
  return players.slice(0, 12);
}

/**
 * Fixture-only context: historic match results and team public rosters.
 * No paid map veto or in-game statistics endpoints are called.
 * Only the admin may cause paid API usage; the browser receives normalized data.
 */
export const getPandascoreMatchContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string }) => {
    const matchId = typeof input?.matchId === "string" ? input.matchId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(matchId)) {
      throw new Error("Partida inválida.");
    }
    return { matchId };
  })
  .handler(async ({ context, data }) => {
    const { data: admin, error: roleError } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (roleError || !admin) throw new Error("Consulta de fontes restrita ao administrador.");

    const key = process.env.PANDASCORE_API_KEY;
    if (!key) throw new Error("PandaScore não configurada.");
    if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
      throw new Error("Confirme a licença antes de consultar os dados.");
    }
    // Viewer-independent (R33): one PandaScore read per fixture every 5 min serves every staff page view
    // (the match page waited ~3 s for two external calls on each visit, owner 2026-11-23).
    const { sharedCached } = await import("@/lib/shared-cache.server");
    return sharedCached(`ps-match-context-v1:${data.matchId}`, { ttlMs: 5 * 60_000, staleMs: 60 * 60_000 }, async () => {

    const { data: match, error } = await context.supabase.from("matches")
      .select("id,source_id,team1_id,team2_id,scheduled_at")
      .eq("id", data.matchId).maybeSingle();
    if (error || !match) throw new Error("Partida não encontrada.");
    if (match.source_id !== "pandascore") {
      return {
        teamExternalIds: { left: null as string | null, right: null as string | null },
        history: [] as NormalizedMatch[],
        players: { left: [] as PlayerSummary[], right: [] as PlayerSummary[] },
        fetchedAt: new Date().toISOString(),
      };
    }

    const localIds = [match.team1_id, match.team2_id].filter((id): id is string => !!id);
    if (!localIds.length) {
      return {
        teamExternalIds: { left: null as string | null, right: null as string | null },
        history: [] as NormalizedMatch[],
        players: { left: [] as PlayerSummary[], right: [] as PlayerSummary[] },
        fetchedAt: new Date().toISOString(),
      };
    }
    const { data: mapping, error: mapError } = await context.supabase.from("external_ids")
      .select("entity_id,external_id")
      .eq("source_id", "pandascore").eq("entity_type", "team")
      .in("entity_id", localIds);
    if (mapError) throw new Error("Não foi possível consultar as equipes.");
    const external = new Map<string, string>((mapping ?? []).map((item) => [item.entity_id, item.external_id]));
    const left = match.team1_id ? external.get(match.team1_id) ?? null : null;
    const right = match.team2_id ? external.get(match.team2_id) ?? null : null;
    const ids = [...new Set([left, right].filter((id): id is string => !!id))];

    const fetchedAt = new Date().toISOString();
    const responses = await Promise.all(ids.map(async (id) => {
      const historyUrl = new URL("https://api.pandascore.co/teams/" + encodeURIComponent(id) + "/matches");
      historyUrl.searchParams.set("sort", "-begin_at");
      historyUrl.searchParams.set("per_page", "100");
      const teamUrl = new URL("https://api.pandascore.co/teams/" + encodeURIComponent(id));
      // The team roster may be absent even when its match history is accessible.
      const [matchResult, teamResult] = await Promise.allSettled([
        pandaRequest(historyUrl, key),
        pandaRequest(teamUrl, key),
      ]);
      if (matchResult.status === "rejected" && teamResult.status === "rejected") {
        throw matchResult.reason;
      }
      return {
        id,
        matches: matchResult.status === "fulfilled" ? matchResult.value : [],
        players: teamResult.status === "fulfilled" ? parsePlayers(teamResult.value) : [],
      };
    }));

    const historyById = new Map<string, NormalizedMatch>();
    const playerMap = new Map<string, PlayerSummary[]>();
    for (const response of responses) {
      playerMap.set(response.id, response.players);
      const matches = normalizePandascoreMatches(response.matches, fetchedAt);
      for (const fixture of matches) {
        // A team's generic history may contain more than one videogame.
        if (fixture.status !== "finished") continue;
        if (fixture.team1Score == null || fixture.team2Score == null) continue;
        if (!fixture.scheduledAt || (match.scheduled_at && fixture.scheduledAt >= match.scheduled_at)) continue;
        if (!(fixture.team1?.externalId === response.id || fixture.team2?.externalId === response.id)) continue;
        historyById.set(fixture.externalId, fixture);
      }
    }

    const history = [...historyById.values()]
      .sort((a, b) => (b.scheduledAt ?? "").localeCompare(a.scheduledAt ?? ""))
      .slice(0, 160);
    return {
      teamExternalIds: { left, right },
      history,
      players: {
        left: left ? playerMap.get(left) ?? [] : [],
        right: right ? playerMap.get(right) ?? [] : [],
      },
      fetchedAt,
    };
    });
  });
