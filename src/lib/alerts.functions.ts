import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Alert center inbox for the signed-in admin. */
export const getAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readFlags } = await import("./ops-control.server");
    const { readAlerts } = await import("./alerts.server");
    // Flags and the bell in parallel (one round trip instead of two).
    const [flags, alerts] = await Promise.all([readFlags(supabaseAdmin), readAlerts(supabaseAdmin, context.userId)]);
    if (!flags.alerts) return { items: [], unread: 0, gaps: ["A central de alertas está desligada em Ajustes › Terminal e coleta."], hours: 72 };
    return alerts;
  });

export const markAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { keys: string[] }) => {
    if (!Array.isArray(input?.keys) || input.keys.some((k) => typeof k !== "string")) throw new Error("Alertas inválidos.");
    return input.keys.slice(0, 500);
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { markAlertsRead } = await import("./alerts.server");
    return markAlertsRead(supabaseAdmin, context.userId, data);
  });

/** Latência medida (fonte, coletor, alerta) para exibir nas telas do Fixers. */
export const getLatency = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readLatency } = await import("./alerts.server");
    return readLatency(supabaseAdmin);
  });
