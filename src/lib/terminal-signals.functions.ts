import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateTerminalMatch } from "./pro-terminal-contracts";

export const listTerminalSignals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTerminalSignals } = await import("./terminal-signals.server");
    return readTerminalSignals(context.supabase);
  });

export const evaluateTerminalSignalHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { period: number }) => {
    const period = input?.period;
    if (period !== 7 && period !== 30 && period !== 90) throw new Error("Período inválido.");
    return period;
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readTerminalSignalEvaluation } = await import("./terminal-signals.server");
    return readTerminalSignalEvaluation(context.supabase, data);
  });

export const recordTerminalSignal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { captureTerminalInitialSignal } = await import("./terminal-signals.server");
    return captureTerminalInitialSignal(context.supabase, supabaseAdmin, data);
  });

export const inspectTerminalMoneyMove = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { condition: string }) => {
    const condition = input?.condition;
    if (typeof condition !== "string" || !/^0x[0-9a-f]{64}$/i.test(condition))
      throw new Error("Condição de mercado inválida.");
    return condition.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readTerminalMoneyMove } = await import("./terminal-signals.server");
    return readTerminalMoneyMove(context.supabase, supabaseAdmin, data);
  });
