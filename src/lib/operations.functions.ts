/* eslint-disable @typescript-eslint/no-explicit-any -- new 0185 tables are not in the generated types yet */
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

/** The signed-in user's saved copytrade rules and public address (migration 0185). */
export const getMyOperationsSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { data, error } = await (context.supabase as any).from("copytrade_settings").select("polymarket_address,rules,updated_at").eq("user_id", context.userId).maybeSingle();
    if (error) throw new Error("Não foi possível ler as suas preferências.");
    return { address: (data?.polymarket_address as string | null) ?? null, rules: (data?.rules ?? {}) as Partial<CopyRules>, updatedAt: (data?.updated_at as string | null) ?? null };
  });

/** Saves only validated values: a public 0x address (or none) and clamped rules. Never a key or signature. */
export const saveMyOperationsSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { address?: string | null; rules?: Partial<CopyRules> }) => {
    const address = input?.address ? String(input.address).trim().toLowerCase() : null;
    if (address && !ADDRESS_RE.test(address)) throw new Error("Endereço inválido.");
    return { address, rules: input?.rules };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { sanitizeRules } = await import("./operations.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row: Record<string, unknown> = { user_id: context.userId, updated_at: new Date().toISOString() };
    if (data.address !== undefined) row.polymarket_address = data.address;
    if (data.rules) row.rules = sanitizeRules(data.rules);
    const { error } = await (supabaseAdmin as any).from("copytrade_settings").upsert(row, { onConflict: "user_id" });
    if (error) throw new Error("Não foi possível salvar as suas preferências.");
    return { ok: true };
  });
