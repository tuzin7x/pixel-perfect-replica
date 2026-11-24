import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Ordens reais na conta da dona (2026-11-23). Admin only; the wallet key never leaves the server. */
export const getTradingStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // The server-side real account (orders, limits, wallet): only the person who holds it (src/lib/real-account.ts), never a role.
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readTradingStatus } = await import("./trading.server");
    return readTradingStatus(supabaseAdmin);
  });

export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (i: {
      tokenId: string;
      conditionId?: string | null;
      outcome?: string | null;
      side: "BUY" | "SELL";
      amountUsd: number;
      limitPrice: number;
      idempotencyKey: string;
    }) => {
      if (!/^\d{10,90}$/.test(i?.tokenId ?? "")) throw new Error("Token inválido.");
      if (i.side !== "BUY" && i.side !== "SELL") throw new Error("Lado inválido.");
      if (!(Number(i.amountUsd) >= 1 && Number(i.amountUsd) <= 1_000_000))
        throw new Error("Valor inválido.");
      if (!(Number(i.limitPrice) > 0 && Number(i.limitPrice) < 1))
        throw new Error("Preço inválido.");
      if (!/^[\w:.-]{8,200}$/.test(i.idempotencyKey ?? "")) throw new Error("Chave inválida.");
      return { ...i, amountUsd: Number(i.amountUsd), limitPrice: Number(i.limitPrice) };
    },
  )
  .handler(async ({ context, data }) => {
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { placeRealOrder } = await import("./trading.server");
    return placeRealOrder(supabaseAdmin, context.userId, {
      ...data,
      source: "manual",
      idempotencyKey: "manual:" + data.idempotencyKey,
    });
  });

export const cancelOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { id: string }) => {
    if (!/^[0-9a-f-]{36}$/.test(i?.id ?? "")) throw new Error("Ordem inválida.");
    return i.id;
  })
  .handler(async ({ context, data }) => {
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cancelRealOrder } = await import("./trading.server");
    return cancelRealOrder(supabaseAdmin, data);
  });

export const saveLimits = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (i: {
      maxOrderUsd: number;
      maxDayUsd: number;
      maxPriceCents: number;
      maxSignalAgeS: number;
      copyMinSourceUsd: number;
      maxDriftCents: number;
    }) => {
      const n = (x: unknown, lo: number, hi: number) => {
        const v = Number(x);
        if (!(v >= lo && v <= hi)) throw new Error("Limite fora do permitido.");
        return v;
      };
      return {
        maxOrderCents: Math.round(n(i?.maxOrderUsd, 1, 1000) * 100),
        maxDayCents: Math.round(n(i?.maxDayUsd, 1, 10000) * 100),
        maxPrice: n(i?.maxPriceCents, 1, 99) / 100,
        maxSignalAgeS: Math.round(n(i?.maxSignalAgeS, 30, 86400)),
        copyMinSourceUsd: Math.round(n(i?.copyMinSourceUsd, 1, 1_000_000)),
        maxPriceDrift: n(i?.maxDriftCents, 0, 50) / 100,
      };
    },
  )
  .handler(async ({ context, data }) => {
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveTradingSettings } = await import("./trading.server");
    return saveTradingSettings(supabaseAdmin, context.userId, data);
  });

export const approveCopyOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { id: string }) => {
    if (!/^[0-9a-f-]{36}$/.test(i?.id ?? "")) throw new Error("Ordem inválida.");
    return i.id;
  })
  .handler(async ({ context, data }) => {
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { approveCopy } = await import("./trading.server");
    return approveCopy(supabaseAdmin, context.userId, data);
  });

/**
 * How this viewer's manual bets leave (owner 2026-11-24): the real-account holder through the Stockholm server
 * (her key lives only there); everyone else from their own browser vault (R58). Never errors for other users.
 */
export const getBetRoute = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { holdsRealAccount } = await import("./real-account");
    if (!holdsRealAccount(context.userId)) return { holder: false as const };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readSettings, walletReady, spentTodayCents } = await import("./trading.server");
    const { readFlags } = await import("./ops-control.server");
    const settings = await readSettings(supabaseAdmin);
    const [ready, flags, spent] = await Promise.all([walletReady(supabaseAdmin, settings), readFlags(supabaseAdmin), spentTodayCents(supabaseAdmin)]);
    const hb = ready.hb;
    return {
      holder: true as const, executor: settings.executor,
      alive: !!hb && Date.now() - hb.at < 30_000, mode: hb?.mode ?? null, keyOk: !!hb?.keyOk,
      geo: ready.geo, balanceUsd: hb?.balanceUsd ?? null, realTrading: !!flags.real_trading,
      funder: typeof (hb as any)?.funder === "string" && /^0x[0-9a-fA-F]{40}$/.test((hb as any).funder) ? String((hb as any).funder).toLowerCase() : null,
      maxOrderCents: settings.maxOrderCents, maxDayCents: settings.maxDayCents, maxPrice: settings.maxPrice, spentTodayCents: spent,
    };
  });

/** One real order of the holder (the ticket follows it until the server reports the result). */
export const getRealOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { id: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(i?.id ?? "")) throw new Error("Ordem inválida.");
    return i.id;
  })
  .handler(async ({ context, data }) => {
    const { assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    await assertRealAccountHolder(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: o } = await (supabaseAdmin as any).from("real_orders").select("id,status,reason,filled_size,avg_price,amount_cents,sent_at,created_at,updated_at").eq("id", data).maybeSingle();
    return o ?? null;
  });
