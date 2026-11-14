import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { PolicySummary } from "@/lib/engine/pick-policy-backtest";

export type PickPolicyResult =
  | { ready: false; reason: string; history: number; editions: number }
  | { ready: true; summary: PolicySummary; history: number; editions: number; computedAt: string };

let memo: { at: number; value: PickPolicyResult } | null = null;
const CACHE_MS = 30 * 60_000;

/** Signed-in read of the historical pick-policy backtest (official results +
 * as-of Valve VRS editions). Computed on demand, cached 30 min; writes nothing. */
export const getPickPolicyBacktest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<PickPolicyResult> => {
    if (memo && Date.now() - memo.at < CACHE_MS) return memo.value;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const page = async (table: string, cols: string, filter: (q: any) => any, max: number) => {
      const out: any[] = [];
      for (let from = 0; from < max; from += 1000) {
        const { data, error } = await filter(db.from(table).select(cols)).range(from, from + 999);
        if (error) throw new Error("Falha ao carregar dados do backtest.");
        out.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return out;
    };
    // The whole finished history since the fixed warm-up start, or an error (incident 2026-11-14:
    // the old ascending OFFSET read capped at 40 000 rows silently dropped every result after ~2026-05-22).
    const { pageAllByKickoff, FINISHED_HISTORY_SINCE, FINISHED_HISTORY_MAX } = await import("@/lib/kickoff-pages");
    const [matches, teams, entries] = await Promise.all([
      pageAllByKickoff(() => db.from("matches").select("id,scheduled_at,status,format,team1_id,team2_id,team1_score,team2_score")
        .eq("status", "finished").gte("scheduled_at", FINISHED_HISTORY_SINCE), FINISHED_HISTORY_MAX)
        .catch(() => { throw new Error("Falha ao carregar dados do backtest."); }),
      page("teams", "id,name", (q) => q.order("id", { ascending: true }), 20_000),
      page("valve_ranking_entries", "published_on,position,team_key,roster", (q) => q.order("published_on", { ascending: true }).order("position", { ascending: true }), 40_000)
        .catch(() => [] as any[]),
    ]);
    const { prepareMatches } = await import("@/lib/engine/ai-v4-lab");
    const { VrsArchive } = await import("@/lib/valve-archive");
    const { backtestPickPolicy, summarizePolicy } = await import("@/lib/engine/pick-policy-backtest");
    const names = new Map<string, string>(teams.map((t: any) => [t.id, t.name]));
    const { matches: ms } = prepareMatches(matches);
    const vrs = new VrsArchive(entries.map((e: any) => ({ ...e, published_on: String(e.published_on).slice(0, 10) })));
    if (vrs.size === 0) {
      const value: PickPolicyResult = { ready: false, reason: "O arquivo histórico do ranking Valve ainda está sendo importado.", history: ms.length, editions: 0 };
      memo = { at: Date.now(), value };
      return value;
    }
    const decisions = backtestPickPolicy(
      ms.map((m) => ({ ...m, name1: names.get(m.a) ?? "", name2: names.get(m.b) ?? "" })),
      vrs, { from: Date.parse("2024-08-07T00:00:00Z") });
    const value: PickPolicyResult = { ready: true, summary: summarizePolicy(decisions), history: ms.length, editions: vrs.size, computedAt: new Date().toISOString() };
    memo = { at: Date.now(), value };
    return value;
  });
