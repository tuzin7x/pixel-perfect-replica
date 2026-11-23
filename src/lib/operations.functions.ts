import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { CopyRules } from "./engine/copytrade";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Minha Polymarket: public, read-only data of an address. Admin only (private product). */
export const getMyPolymarket = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { address: string }) => {
    if (!ADDRESS_RE.test(input?.address ?? "")) throw new Error("Endereço inválido: use o endereço público 0x… da sua conta.");
    return input.address.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { readMyPolymarket } = await import("./operations.server");
    return readMyPolymarket(data);
  });

/** Copytrade: simulation over the followed wallets' stored fills. Never sends an order. */
export const getCopytradeSimulation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { rules?: Partial<CopyRules>; days?: number }) => ({ rules: input?.rules ?? {}, days: Number(input?.days ?? 7) || 7 }))
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readCopytrade } = await import("./operations.server");
    return readCopytrade(supabaseAdmin, data.rules, data.days);
  });
