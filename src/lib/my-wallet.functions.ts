import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ReserveInput, VaultInput } from "./my-wallet.server";

/** Minha carteira (opção B): every signed-in user, scoped to their own rows. The server never sees a key. */
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

export const getMyWallet = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import("./my-wallet.server")).readMyWallet(await admin(), context.userId));

export const saveMyWalletVault = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((v: VaultInput) => v)
  .handler(async ({ context, data }) => (await import("./my-wallet.server")).saveMyVault(await admin(), context.userId, data));

export const deleteMyWalletVault = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import("./my-wallet.server")).deleteMyVault(await admin(), context.userId));

export const saveMyCopySettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((c: { enabled: boolean; follows: string[]; max_order_cents: number; max_day_cents: number; max_price: number; max_signal_age_s: number; min_source_usd: number; max_drift: number }) => {
    if (!Array.isArray(c?.follows) || c.follows.length > 50) throw new Error("Lista de carteiras inválida.");
    return {
      enabled: !!c.enabled, follows: c.follows.map(String), max_order_cents: Math.round(Number(c.max_order_cents)), max_day_cents: Math.round(Number(c.max_day_cents)),
      max_price: Number(c.max_price), max_signal_age_s: Math.round(Number(c.max_signal_age_s)), min_source_usd: Math.round(Number(c.min_source_usd)), max_drift: Number(c.max_drift),
    };
  })
  .handler(async ({ context, data }) => (await import("./my-wallet.server")).saveMyCopy(await admin(), context.userId, data));

export const getMyCopySignals = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await import("./my-wallet.server")).readMyCopySignals(await admin(), context.userId));

export const reserveMyRealOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((r: ReserveInput) => {
    if (!/^[\w:.-]{8,200}$/.test(r?.idempotencyKey ?? "")) throw new Error("Chave inválida.");
    if (!/^\d{10,90}$/.test(r?.tokenId ?? "")) throw new Error("Token inválido.");
    if (r.side !== "BUY" && r.side !== "SELL") throw new Error("Lado inválido.");
    if (!(Number(r.limitPrice) > 0 && Number(r.limitPrice) < 1)) throw new Error("Preço inválido.");
    if (!(Number.isInteger(r.amountCents) && r.amountCents > 0)) throw new Error("Valor inválido.");
    if (r.source !== "manual" && r.source !== "copytrade") throw new Error("Origem inválida.");
    return r;
  })
  .handler(async ({ context, data }) => (await import("./my-wallet.server")).reserveMyOrder(await admin(), context.userId, data));

export const finishMyRealOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((u: { id: string; status: string; reason?: string | null; clobOrderId?: string | null; response?: unknown }) => {
    if (!/^[0-9a-f-]{36}$/.test(u?.id ?? "")) throw new Error("Ordem inválida.");
    return u;
  })
  .handler(async ({ context, data }) => (await import("./my-wallet.server")).finishMyOrder(await admin(), context.userId, data.id, data));
