import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Every Polymarket market of a fixture with its outcome tokens (owner 2026-11-24: "betar em qualquer mercado do jogo").
 * Public market metadata from the official Gamma identity read; viewer-independent, shared 60 s (R33). The bet itself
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
    return sharedCached(`bet-markets-v1:${data}`, { ttlMs: 60_000, staleMs: 10 * 60_000 }, async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as any;
      const { data: links } = await db.from("match_market_links").select("condition_id,market_name").eq("match_id", data).limit(30);
      const names = new Map<string, string>((links ?? []).map((l: any) => [String(l.condition_id).toLowerCase(), String(l.market_name ?? "").replace(/^Counter-Strike:\s*/i, "")]));
      const conds = [...names.keys()];
      if (!conds.length) return [];
      const { fetchTerminalMarketIdentities } = await import("./terminal-market-identity.server");
      const out: { conditionId: string; market: string; outcomes: { name: string; tokenId: string }[] }[] = [];
      for (let i = 0; i < conds.length; i += 20) {
        const ids = await fetchTerminalMarketIdentities(conds.slice(i, i + 20), Date.now()).catch(() => []);
        for (const m of ids) {
          const c = m.conditionId.toLowerCase();
          out.push({ conditionId: c, market: names.get(c) || c.slice(0, 10), outcomes: m.clobTokenIds.map((t, k) => ({ name: m.outcomes[k] ?? `Opção ${k + 1}`, tokenId: String(t) })) });
        }
      }
      // Series first, then maps in order, then the rest.
      const rank = (s: string) => (/\(BO\d\)/i.test(s) ? 0 : /map(a)?\s*(\d)/i.test(s) ? 1 + Number(/(\d)/.exec(s)?.[1] ?? 9) : 20);
      return out.sort((a, b) => rank(a.market) - rank(b.market) || a.market.localeCompare(b.market));
    });
  });
