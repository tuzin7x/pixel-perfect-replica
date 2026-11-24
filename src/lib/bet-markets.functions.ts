import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/**
 * Every Polymarket market of a fixture with its outcome tokens (owner 2026-11-24: "betar em qualquer mercado do jogo",
 * "mapa 1, 2, todos os outros"): the event of the linked market, read from the public Gamma API; viewer-independent,
 * shared 20 s (R33). The bet itself
 * leaves the viewer's own browser vault (R58); this only says which tokens exist.
 */
export const getMatchBetMarkets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input?.matchId ?? "")) throw new Error("Partida inválida.");
    return input.matchId.toLowerCase();
  })
  .handler(async ({ data }) => {
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`bet-markets-v2:${data}`, { ttlMs: 20_000, staleMs: 10 * 60_000 }, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { parseEventMarkets } = await import("./polymarket/event-markets");
      const db = supabaseAdmin as any;
      const { data: links } = await db.from("match_market_links").select("condition_id").eq("match_id", data).limit(30);
      const conds = [...new Set<string>((links ?? []).map((l: any) => String(l.condition_id).toLowerCase()))].slice(0, 20);
      if (!conds.length) return [];
      const get = async (url: string) => {
        const r = await fetch(url, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } });
        if (!r.ok) throw new Error(`gamma ${r.status}`);
        return r.json();
      };
      // The linked market names its event; the event holds every market of the match (maps, totals, handicaps).
      const linked: any[] = await get(`https://gamma-api.polymarket.com/markets?${conds.map((c) => `condition_ids=${c}`).join("&")}`);
      const slugs = [...new Set((Array.isArray(linked) ? linked : []).flatMap((m) => (m?.events ?? []).map((e: any) => String(e?.slug ?? ""))).filter((x) => /^[\w-]{3,200}$/.test(x)))].slice(0, 3);
      const seen = new Set<string>();
      const out = [];
      for (const slug of slugs) {
        const evs = await get(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`);
        for (const m of parseEventMarkets(Array.isArray(evs) ? evs[0] : null)) if (!seen.has(m.conditionId)) { seen.add(m.conditionId); out.push(m); }
      }
      return out;
    });
  });
