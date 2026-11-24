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
    const { holdsRealAccount } = await import("./real-account");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { placeRealOrder } = await import("./trading.server");
    const args = { ...data, source: "manual" as const, idempotencyKey: "manual:" + data.idempotencyKey };
    if (holdsRealAccount(context.userId)) return placeRealOrder(supabaseAdmin, context.userId, args);
    // Another account on the robot: only its own key, its own switch.
    const { serverAccountFor, readManualSwitch } = await import("./server-accounts.server");
    const sa = await serverAccountFor(supabaseAdmin, context.userId);
    if (!sa.acct) throw new Error("Sua conta não está no servidor de Estocolmo.");
    return placeRealOrder(supabaseAdmin, context.userId, args, Date.now(), {
      realTrading: await readManualSwitch(supabaseAdmin, context.userId), ok: sa.alive && sa.acct.keyOk, geo: sa.geo, mode: sa.mode,
    });
  });

/** The "Apostas reais (manual)" switch of a non-principal account on the robot (its own, never another's). */
export const setMyServerManual = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { enabled: boolean }) => {
    if (typeof i?.enabled !== "boolean") throw new Error("Valor inválido.");
    return i.enabled;
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { serverAccountFor, setManualSwitch } = await import("./server-accounts.server");
    const sa = await serverAccountFor(supabaseAdmin, context.userId);
    if (!sa.acct || sa.principal) throw new Error("Sua conta não está no servidor de Estocolmo.");
    return setManualSwitch(supabaseAdmin, context.userId, data);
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
    if (!holdsRealAccount(context.userId)) {
      // Another account on the same Stockholm robot (owner 2026-11-24): bets go through the server too.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { serverAccountFor, readManualSwitch } = await import("./server-accounts.server");
      const sa = await serverAccountFor(supabaseAdmin, context.userId);
      if (!sa.acct) return { holder: false as const };
      return {
        holder: true as const, principal: false, executor: "vps" as const,
        alive: sa.alive, mode: sa.mode, keyOk: sa.acct.keyOk, geo: sa.geo, balanceUsd: sa.acct.balanceUsd,
        realTrading: await readManualSwitch(supabaseAdmin, context.userId), funder: sa.acct.funder,
        maxOrderCents: 100_000_000, maxDayCents: 100_000_000, maxPrice: 0.99, spentTodayCents: 0,
      };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readSettings, walletReady, spentTodayCents } = await import("./trading.server");
    const { readFlags } = await import("./ops-control.server");
    const settings = await readSettings(supabaseAdmin);
    const [ready, flags, spent] = await Promise.all([walletReady(supabaseAdmin, settings), readFlags(supabaseAdmin), spentTodayCents(supabaseAdmin)]);
    const hb = ready.hb;
    return {
      holder: true as const, principal: true, executor: settings.executor,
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
    const { holdsRealAccount } = await import("./real-account");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: o } = await (supabaseAdmin as any).from("real_orders").select("id,status,reason,filled_size,avg_price,amount_cents,sent_at,created_at,updated_at,requested_by").eq("id", data).maybeSingle();
    if (!o || (!holdsRealAccount(context.userId) && o.requested_by !== context.userId)) return null;
    const { requested_by: _who, ...order } = o;
    return order;
  });


/** This user's account on the Stockholm robot: stored key (sealed), robot state, own switch, robot public key. */
export const getMyServerAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sa = await import("./server-accounts.server");
    const [acc, stored, robot, manual] = await Promise.all([
      sa.serverAccountFor(supabaseAdmin, context.userId), sa.myStoredKey(supabaseAdmin, context.userId),
      sa.robotKey(supabaseAdmin), sa.readManualSwitch(supabaseAdmin, context.userId),
    ]);
    return {
      principal: acc.principal, stored, robot, alive: acc.alive, mode: acc.mode, geo: acc.geo, realManual: manual,
      account: acc.acct ? { keyOk: acc.acct.keyOk, funder: acc.acct.funder, balanceUsd: acc.acct.balanceUsd } : null,
    };
  });

/** Saves the key sealed in the browser with the robot's public key (never the key itself). */
export const saveMyServerKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { sealed: string; keyId: string; funder: string; signatureType: number }) => {
    if (!/^[A-Za-z0-9+/=]{300,2000}$/.test(i?.sealed ?? "")) throw new Error("Chave lacrada inválida.");
    if (!/^[0-9a-f]{16}$/.test(i?.keyId ?? "")) throw new Error("Servidor inválido.");
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.funder ?? "")) throw new Error("Endereço da conta inválido (0x… com 40 caracteres).");
    if (![0, 1, 2, 3].includes(Number(i?.signatureType))) throw new Error("Tipo de conta inválido.");
    return { sealed: i.sealed, keyId: i.keyId, funder: i.funder, signatureType: Number(i.signatureType) };
  })
  .handler(async ({ context, data }) => {
    const { holdsRealAccount } = await import("./real-account");
    if (holdsRealAccount(context.userId)) throw new Error("A sua chave já está no servidor (conta principal).");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveSealedKey } = await import("./server-accounts.server");
    return saveSealedKey(supabaseAdmin, context.userId, data);
  });

export const removeMyServerKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { removeSealedKey } = await import("./server-accounts.server");
    return removeSealedKey(supabaseAdmin, context.userId);
  });
