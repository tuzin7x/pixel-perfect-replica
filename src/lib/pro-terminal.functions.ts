import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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
