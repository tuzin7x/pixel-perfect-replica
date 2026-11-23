import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { FlagKey } from "./ops-control.server";

const KEYS = ["integrity_recorder", "integrity_paper", "copytrade_sim", "alerts", "real_trading"];

/** Painel de administração (seção 15). Admin only. */
export const getOpsControl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readOpsControl } = await import("./ops-control.server");
    return readOpsControl(supabaseAdmin);
  });

export const setOpsFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { key: string; enabled: boolean }) => {
    if (!KEYS.includes(input?.key) || typeof input?.enabled !== "boolean") throw new Error("Módulo inválido.");
    return { key: input.key as FlagKey, enabled: input.enabled };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin, assertOwner } = await import("./pro-terminal-admin.server");
    // Switches that move the owner's real money stay with the owner; the rest is staff.
    if (data.key === "real_trading" || data.key === "copytrade_real") await assertOwner(context);
    else await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setFlag } = await import("./ops-control.server");
    return setFlag(supabaseAdmin, context.userId, data.key, data.enabled);
  });

export const pressEmergencyStop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { emergencyStop } = await import("./ops-control.server");
    return emergencyStop(supabaseAdmin, context.userId);
  });

export const runIntegrityNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { reprocessIntegrityNow } = await import("./ops-control.server");
    return reprocessIntegrityNow(supabaseAdmin, context.userId);
  });
