import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateTerminalMarketIdentityRequest } from "./terminal-market-identity.server";
import { validateTerminalMarketTimelineRequest } from "./terminal-market-timeline.server";
import { validatePublicPositionInput } from "./terminal-public-positions";
import {
  validateTerminalArchiveConditions,
  validateTerminalMatch,
  validateTerminalWallet,
} from "./pro-terminal-contracts";

export const addWatchedTerminalWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalWallet)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { addTerminalWallet } = await import("./pro-terminal-admin.server");
    return addTerminalWallet(supabaseAdmin, data);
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
