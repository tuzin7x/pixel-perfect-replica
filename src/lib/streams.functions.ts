import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseOfficialStream } from "@/lib/streams";

type StreamResult = { url: string; platform: "YouTube" | "Twitch" | "Kick"; language: string | null };

/**
 * On-demand, authenticated lookup of a match's official video links.
 * Nothing is fetched until the user requests the broadcast.
 */
export const getOfficialMatchStreams = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { matchId: string }) => {
    const matchId = typeof input?.matchId === "string" ? input.matchId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(matchId)) {
      throw new Error("Identificador de partida inválido.");
    }
    return { matchId };
  })
  .handler(async ({ data, context }) => {
    const { data: match, error } = await context.supabase
      .from("matches")
      .select("source_id,source_url")
      .eq("id", data.matchId)
      .maybeSingle();
    if (error || !match) throw new Error("Partida não encontrada.");

    if (match.source_id !== "pandascore" || !match.source_url) {
      return { streams: [] as StreamResult[], note: "Esta fonte não fornece links de vídeo." };
    }
    const matchId = /^https:\/\/api\.pandascore\.co\/csgo\/matches\/(\d+)$/.exec(match.source_url)?.[1];
    if (!matchId) return { streams: [] as StreamResult[], note: "Link de partida incompatível." };

    const key = process.env.PANDASCORE_API_KEY;
    if (!key) return { streams: [] as StreamResult[], note: "PandaScore ainda não configurada." };
    if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
      return { streams: [] as StreamResult[], note: "Acesso à API não habilitado para esta aplicação." };
    }

    let response: Response;
    try {
      response = await fetch("https://api.pandascore.co/csgo/matches/" + matchId, {
        headers: { Authorization: "Bearer " + key, Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
        cache: "no-store",
      });
    } catch {
      throw new Error("Não foi possível consultar a transmissão na PandaScore.");
    }
    if (response.status === 429) throw new Error("Limite de consultas da PandaScore. Tente novamente mais tarde.");
    if (!response.ok) throw new Error("Transmissão não disponível pela fonte nesta consulta.");

    const payload: unknown = await response.json();
    const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const entries = Array.isArray(source.streams_list) ? source.streams_list : [];
    const results: StreamResult[] = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const urls = [item.raw_url, item.embed_url, item.url];
      const supported = urls
        .filter((candidate): candidate is string => typeof candidate === "string")
        .map((candidate) => parseOfficialStream(candidate))
        .find((candidate) => candidate !== null);
      if (!supported || results.some((r) => r.url === supported.watchUrl)) continue;
      results.push({
        url: supported.watchUrl,
        platform: supported.platform,
        language: typeof item.language === "string" ? item.language.slice(0, 20) : null,
      });
    }
    return {
      streams: results.slice(0, 8),
      note: results.length ? null : "A PandaScore não informou uma transmissão incorporável para esta partida.",
    };
  });
