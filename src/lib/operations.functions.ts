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
    const { readFlags } = await import("./ops-control.server");
    if (!(await readFlags(supabaseAdmin)).copytrade_sim) throw new Error("A simulação de copytrade está desligada em Ajustes › Terminal e coleta.");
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
    // Audit trail (migration 0186): who changed what, never a secret (the address is public).
    await (supabaseAdmin as any).from("operations_audit_log").insert({
      user_id: context.userId, action: "settings_saved",
      details: { address: data.address === undefined ? "inalterado" : data.address, rules: row.rules ?? "inalteradas" },
    });
    return { ok: true };
  });

/** Public CLOB book of one outcome token, for the simulated order ticket. Read-only, never an order. */
export const getOrderBook = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { tokenId: string }) => {
    if (!/^\d{10,90}$/.test(input?.tokenId ?? "")) throw new Error("Token inválido.");
    return input.tokenId;
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const res = await fetch(`https://clob.polymarket.com/book?token_id=${data}`, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`Livro indisponível (HTTP ${res.status}).`);
    const raw = (await res.json()) as any;
    const { normalizeBook } = await import("./engine/order-ticket");
    const book = normalizeBook(raw);
    return { ...book, minOrderSize: Number(raw.min_order_size ?? 0) || null, tickSize: Number(raw.tick_size ?? 0) || null, readAt: Date.now() };
  });

/** Outcome tokens of a fixture's linked markets, from the stored fills (no guess: unseen tokens are absent). */
export const getMatchTokens = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input?.matchId ?? "")) throw new Error("Partida inválida.");
    return input.matchId.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: links } = await db.from("match_market_links").select("condition_id,market_name").eq("match_id", data).limit(20);
    const out: { conditionId: string; market: string; outcomes: { index: number; name: string; tokenId: string }[] }[] = [];
    for (const l of links ?? []) {
      const { data: rows } = await db.from("wallet_trades").select("outcome,outcome_index,token_id").eq("condition_id", l.condition_id).not("token_id", "is", null).order("received_at", { ascending: false }).limit(50);
      const byIdx = new Map<number, { index: number; name: string; tokenId: string }>();
      for (const r of rows ?? []) if (!byIdx.has(r.outcome_index) && r.token_id) byIdx.set(r.outcome_index, { index: r.outcome_index, name: r.outcome, tokenId: String(r.token_id) });
      if (byIdx.size) out.push({ conditionId: l.condition_id, market: String(l.market_name ?? "").replace(/^Counter-Strike:\s*/i, ""), outcomes: [...byIdx.values()].sort((a, b) => a.index - b.index) });
    }
    return out;
  });

/** Perfil da carteira (seção 7): acerto contra o preço de entrada, com intervalo e correção de Bonferroni. */
export const getWalletEdge = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { address: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(input?.address ?? "")) throw new Error("Endereço inválido.");
    return input.address.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readWalletEdge } = await import("./operations.server");
    return readWalletEdge(supabaseAdmin, data);
  });

/** Rede de carteiras (seção 13): mercados em comum, mesmo lado e operações próximas no tempo. */
export const getWalletNetwork = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { address: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(input?.address ?? "")) throw new Error("Endereço inválido.");
    return input.address.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readWalletNetwork } = await import("./operations.server");
    return readWalletNetwork(supabaseAdmin, data);
  });
