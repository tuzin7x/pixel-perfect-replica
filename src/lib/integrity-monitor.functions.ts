import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validateTerminalMatch } from "./pro-terminal-contracts";

/** Monitor de integridade (p14): leitura do quadro de partidas. Admin only, like the rest of the Pro Terminal. */
export const getIntegrityBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readIntegrityBoard } = await import("./integrity-monitor.server");
    return readIntegrityBoard(supabaseAdmin);
  });

/** Relatório passo a passo de uma partida, recalculado só com o que era conhecido em cada verificação. */
export const getIntegrityReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readIntegrityReport } = await import("./integrity-monitor.server");
    return readIntegrityReport(supabaseAdmin, data);
  });

/** Fluxo do dinheiro de uma partida: para qual lado e mapa foi, o que mudou em 1/5/15 min e quem acompanhou. */
export const getMoneyFlow = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMoneyFlow } = await import("./integrity-monitor.server");
    return readMoneyFlow(supabaseAdmin, data);
  });

/** Validação do monitor: resultados oficiais por faixa de suspeita e placar das entradas simuladas. */
export const getMonitorValidation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMonitorValidation } = await import("./integrity-monitor.server");
    return readMonitorValidation(supabaseAdmin);
  });
