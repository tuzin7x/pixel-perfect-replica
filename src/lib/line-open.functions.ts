import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { firstExecutableMids, type LineOpen } from "@/lib/line-open";

/** Signed-in read of each fixture's opening line (first executable Polymarket tick per team),
 * for the card's display-only line-movement chip. `polymarket_odds_ticks` is admin-only
 * plumbing, so it is read with the service role and only the opening midpoint and its time
 * leave the server (identical for every viewer). An opening line never changes once found
 * (append-only ticks): found ones are memoised 6 h per isolate, missing ones 10 min. */
const MAX_IDS = 80;
const memo = new Map<string, { at: number; open: LineOpen }>();
const FOUND_MS = 6 * 3600_000, MISSING_MS = 10 * 60_000;

export const getLineOpenings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: { matchIds: string[] }) => {
    const ids = Array.isArray(d?.matchIds) ? d.matchIds.filter((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)) : [];
    return { matchIds: [...new Set(ids)].slice(0, MAX_IDS) };
  })
  .handler(async ({ data }): Promise<Record<string, LineOpen>> => {
    const now = Date.now();
    const out: Record<string, LineOpen> = {};
    const todo: string[] = [];
    for (const id of data.matchIds) {
      const m = memo.get(id);
      const ttl = m && Object.keys(m.open).length >= 2 ? FOUND_MS : MISSING_MS;
      if (m && now - m.at < ttl) out[id] = m.open; else todo.push(id);
    }
    if (todo.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db: any = supabaseAdmin;
      // Small indexed reads (match_id, observed_at): the first few tradeable ticks of each fixture.
      for (let i = 0; i < todo.length; i += 8) {
        await Promise.all(todo.slice(i, i + 8).map(async (id) => {
          const { data: ticks, error } = await db.from("polymarket_odds_ticks")
            .select("observed_at,team1_id,team2_id,tradeable,team1_ask,team1_bid,team2_ask,team2_bid")
            .eq("match_id", id).eq("tradeable", true).order("observed_at", { ascending: true }).limit(12);
          if (error) return; // display only: an unread line shows as unknown
          const open = firstExecutableMids(ticks ?? []);
          memo.set(id, { at: now, open });
          out[id] = open;
        }));
      }
    }
    return out;
  });
