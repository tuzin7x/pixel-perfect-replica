import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";
import { validateTerminalMarketIdentityRequest } from "./terminal-market-identity.server";
import { validateTerminalMarketTimelineRequest } from "./terminal-market-timeline.server";
import { validatePublicPositionInput } from "@/features/terminal/lib/terminal-public-positions";
import {
  validateTerminalArchiveConditions,
  validateTerminalMatch,
  validateTerminalWallet,
} from "./pro-terminal-contracts";

/** Limita as condições consultadas pela tela de partida, sem ampliar os privilégios de leitura. */
function validateMatchConditions(input: { conditionIds: string[] }) {
  const ids = input?.conditionIds;
  if (
    !Array.isArray(ids) ||
    ids.length > 10 ||
    ids.some((id) => typeof id !== "string" || !/^0x[0-9a-f]{64}$/i.test(id))
  ) {
    throw new Error("Há mais mercados do que o limite desta tela ou uma condição inválida.");
  }
  return ids.map((id) => id.toLowerCase());
}

function validateMatchAnomalyRead(input: { matchId: string; conditionIds: string[] }) {
  return {
    matchId: validateTerminalMatch({ matchId: input?.matchId }),
    conditionIds: validateMatchConditions({ conditionIds: input?.conditionIds }),
  };
}


export const addWatchedTerminalWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalWallet)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { addTerminalWallet } = await import("./pro-terminal-admin.server");
    const out = await addTerminalWallet(supabaseAdmin, data);
    // Audit trail (migration 0186); a failed audit write never blocks the follow.
    await (supabaseAdmin as any).from("operations_audit_log").insert({ user_id: context.userId, action: "wallet_followed", details: { address: data.address } });
    return out;
  });

/** Read the same watched-wallet rows as the browser used to read, through the
 * authenticated caller's RLS-scoped Supabase client (never service role).
 */
export const readWatchedTerminalWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readWatchedWallets } = await import("./pro-terminal-readers");
    // Only fields consumed by SettingsView cross the server boundary. Metadata
    // is intentionally not serialized (Record<string, unknown> is not safe).
    const wallets = await readWatchedWallets(context.supabase);
    return wallets.map(({ id, address, alias }) => ({ id, address, alias: alias ?? null }));
  });

/** All match statuses use the same page-bounded reader as the former browser view. */
export const readTerminalMatchesForView = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { status: "all" | "live" | "upcoming" | "finished" }) => {
    if (!["all", "live", "upcoming", "finished"].includes(input?.status))
      throw new Error("Filtro de partidas inválido.");
    return { status: input.status };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readMatches } = await import("./pro-terminal-readers");
    const statuses = data.status === "all"
      ? (["live", "upcoming", "finished"] as const) : [data.status];
    const pages = await Promise.all(statuses.map((status) => readMatches(context.supabase, status)));
    return JSON.stringify(pages.flat());
  });

export const readTerminalMatchRankingForView = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readAnomalyRanking } = await import("./pro-terminal-readers");
    return JSON.stringify(await readAnomalyRanking(context.supabase, 100));
  });

export const readTerminalClaimsForView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { conditionIds: string[] }) => {
    const ids = input?.conditionIds;
    if (!Array.isArray(ids) || ids.length > 500 ||
      ids.some((id) => typeof id !== "string" || !/^0x[0-9a-f]{64}$/i.test(id)))
      throw new Error("Lista de mercados inválida.");
    return { conditionIds: ids };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readConditionClaims } = await import("./pro-terminal-readers");
    return JSON.stringify(await readConditionClaims(context.supabase, data.conditionIds));
  });

/** Full stored-history read, with the same complete-or-error page cap as before. */
export const readTerminalFullTradesForView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { asOf: string }) => {
    if (typeof input?.asOf !== "string" || !Number.isFinite(Date.parse(input.asOf)))
      throw new Error("Data de referência inválida.");
    return { asOf: input.asOf };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readFullTerminalTrades } = await import("./pro-terminal-readers");
    return JSON.stringify(await readFullTerminalTrades(context.supabase, data.asOf));
  });

/** Return only operational status to an authorized admin, never a service-role client or secret. */
export const getTerminalSyncStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readTerminalSyncStatus } = await import("./pro-terminal-admin.server");
    return await readTerminalSyncStatus(supabaseAdmin);
  });

/** Explicit on-demand reconciliation. No writer or scheduled job is involved. */
export const verifyTerminalLinks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readVerifiedTerminalLinks } = await import("./terminal-market-links.server");
    return readVerifiedTerminalLinks(context.supabase);
  });

export const verifyTerminalArchivedLinks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalArchiveConditions)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readArchivedTerminalLinks } = await import("./terminal-market-archive.server");
    return readArchivedTerminalLinks(context.supabase, data);
  });

/** Market identity is read from Gamma by a strictly validated condition ID.
 * Admin-only even though the metadata itself is public: do not leak the
 * terminal's private selection of watched markets to non-admin accounts. */
/** Direct public API observation, read-only. Does not claim persistent 24/7 coverage. */
/** Verifiable on-demand history for the exact outcome token in a public trade.
 * Each lookup has a strict time window and is server-side, never a write. */
export const getTerminalMarketTimeline = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMarketTimelineRequest)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTerminalMarketTimeline } = await import("./terminal-market-timeline.server");
    return readTerminalMarketTimeline(data);
  });

/** Admin-only snapshot of one wallet + condition via the public Data API.
 * Read on demand: NEVER infer historical inventory from this response.
 */
export const readTerminalPublicWalletPositions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validatePublicPositionInput)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTerminalPublicPositions } = await import("./terminal-public-positions.server");
    return readTerminalPublicPositions(data);
  });

export const readTerminalLivePublicFills = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTerminalLivePublicSource } = await import("./terminal-live-source.server");
    return readTerminalLivePublicSource();
  });

export const readTerminalMarketIdentities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMarketIdentityRequest)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { fetchTerminalMarketIdentities } = await import("./terminal-market-identity.server");
    return fetchTerminalMarketIdentities(data.conditionIds);
  });

export const inspectTerminalMarket = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readTerminalMarketEvidence } = await import("./terminal-market-evidence.server");
    return readTerminalMarketEvidence(context.supabase, supabaseAdmin, data);
  });

/** Wallet-list read through authenticated, RLS-scoped Supabase client. */
export const readTerminalListWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTrackedWallets } = await import("./pro-terminal-readers");
    return JSON.stringify(await readTrackedWallets(context.supabase));
  });

/** Wallet-list read through authenticated, RLS-scoped Supabase client. */
export const readTerminalListTrades = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readRecentWalletTrades } = await import("./pro-terminal-readers");
    // ~25 000 rows of 24 h read for every viewer took 4,7 s (owner 2026-11-25): the same text for every staff member,
    // built once per server and served at once while it refreshes in the background (role checked above).
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached("terminal-list-trades-v1", { ttlMs: 15_000, staleMs: 5 * 60_000, memoryOnly: true }, async () => JSON.stringify(await readRecentWalletTrades(context.supabase)));
  });

/** Unresolved wallet anomaly badges, read with the caller's RLS permissions. */
export const readTerminalUnresolvedWalletAnomalies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readUnresolvedWalletAnomalies } = await import("./pro-terminal-readers");
    const rows = await readUnresolvedWalletAnomalies(context.supabase);
    return rows.map(({ id, wallet_id, score }) => ({ id, wallet_id, score }));
  });

/** RLS-scoped dashboard read. JSON transfer retains the existing reader payload. */
export const readTerminalDashboardWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTrackedWallets } = await import("./pro-terminal-readers");
    return JSON.stringify(await readTrackedWallets(context.supabase));
  });

/** RLS-scoped dashboard read. JSON transfer retains the existing reader payload. */
export const readTerminalDashboardTrades = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readRecentWalletTrades } = await import("./pro-terminal-readers");
    return JSON.stringify(await readRecentWalletTrades(context.supabase));
  });

/** RLS-scoped dashboard read. JSON transfer retains the existing reader payload. */
export const readTerminalDashboardAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readIndividualTerminalAnomalies } = await import("./pro-terminal-readers");
    return JSON.stringify(await readIndividualTerminalAnomalies(context.supabase));
  });

/** Leitura autenticada e sujeita à RLS: nenhum dado interno é consultado no navegador. */
export const readTerminalMatchAnalysisDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readMatchDetail } = await import("./pro-terminal-readers");
    return JSON.stringify(await readMatchDetail(context.supabase, data));
  });

/** Preserva o limite de 200 operações por condição e no máximo dez condições. */
export const readTerminalMatchAnalysisTrades = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateMatchConditions)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readMatchTrades } = await import("./pro-terminal-readers");
    const rows = await Promise.all(data.map((id) => readMatchTrades(context.supabase, id, 200)));
    return JSON.stringify(rows.flat().sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)));
  });

/** A RLS da sessão e a verificação administrativa continuam aplicadas às anomalias. */
export const readTerminalMatchAnalysisAnomalies = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateMatchAnomalyRead)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readMatchAnomalies } = await import("./pro-terminal-readers");
    return JSON.stringify(
      await readMatchAnomalies(context.supabase, data.matchId, undefined, data.conditionIds),
    );
  });

/** Pausar uma carteira no copytrade: deixa de ser seguida (simulado e real). Histórico e operações ficam. */
export const unfollowTerminalWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { address: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(input?.address ?? "")) throw new Error("Endereço inválido.");
    return input.address.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { error } = await db.from("wallet_addresses").update({ is_watched: false }).ilike("address", data);
    if (error) throw new Error("Não foi possível pausar a carteira.");
    await db.from("operations_audit_log").insert({ user_id: context.userId, action: "wallet_followed", details: { address: data, following: false } });
    return { ok: true };
  });

export type WalletMarketOp = { at: string; side: "BUY" | "SELL"; price: number; usd: number; outcome: string | null; outcomeIndex: number | null; tokenId: string | null };
/** Every buy and sell of one wallet in one market inside a time window, for the price chart markers. */
export const getWalletMarketOperations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { wallet: string; conditionId: string; from: string; to: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.wallet ?? "") || !/^0x[0-9a-fA-F]{64}$/.test(i?.conditionId ?? "")) throw new Error("Pedido inválido.");
    const from = Date.parse(i.from), to = Date.parse(i.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 2 * 86_400_000) throw new Error("Janela inválida.");
    return { wallet: i.wallet.toLowerCase(), conditionId: i.conditionId.toLowerCase(), from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  })
  .handler(async ({ context, data }): Promise<{ operations: WalletMarketOp[] }> => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const { data: w } = await db.from("wallet_addresses").select("id").ilike("address", data.wallet).limit(1);
    const id = w?.[0]?.id;
    if (!id) return { operations: [] };
    const { data: rows, error } = await db.from("wallet_trades").select("timestamp,side,price,size,outcome,outcome_index,token_id")
      .eq("wallet_id", id).ilike("condition_id", data.conditionId).gte("timestamp", data.from).lte("timestamp", data.to)
      .order("timestamp", { ascending: true }).limit(300);
    if (error) throw new Error("Não foi possível ler as operações da carteira.");
    return {
      operations: (rows ?? []).map((r: any): WalletMarketOp => ({
        at: r.timestamp as string, side: r.side as "BUY" | "SELL", price: Number(r.price), usd: Number(r.size) * Number(r.price),
        outcome: r.outcome ?? null, outcomeIndex: r.outcome_index ?? null, tokenId: r.token_id ?? null,
      })),
    };
  });
