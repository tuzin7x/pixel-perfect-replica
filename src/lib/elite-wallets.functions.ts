import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Elite addresses for the crown: the same shared list for every approved account. */
export const listEliteWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readEliteSet } = await import("./elite-wallets.server");
    return { addresses: [...(await readEliteSet(supabaseAdmin))] };
  });

/** The shared list with names, for the "Para seguir" management card. */
export const getEliteList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readEliteList } = await import("./elite-wallets.server");
    return readEliteList(supabaseAdmin);
  });

/**
 * Add or remove an elite wallet (owner 2026-11-25: any approved user; the list is one for everyone). `wallet` may be a
 * 0x address, a Polymarket profile link or a username.
 */
export const markEliteWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { address?: string; wallet?: string; on: boolean; note?: string }) => {
    const raw = String(i?.wallet ?? i?.address ?? "").trim();
    if (!raw || raw.length > 300 || typeof i.on !== "boolean") throw new Error("Pedido inválido.");
    return { raw, on: i.on, note: String(i.note ?? "").slice(0, 300) };
  })
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { resolveWalletInput, setEliteWallet } = await import("./elite-wallets.server");
    const address = await resolveWalletInput(data.raw);
    if (!address) throw new Error("Não achei essa carteira. Cole o endereço 0x… ou o link do perfil da Polymarket.");
    return setEliteWallet(supabaseAdmin, context.userId, address, data.on, data.note);
  });

/** Candidates that bet like the elite (suggestions only, never added automatically). Ranking cached 6 h per elite list. */
export const getEliteCandidates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readEliteSet } = await import("./elite-wallets.server");
    const { readEliteCandidates, candidatesKey, CANDIDATES_CACHE } = await import("./elite-candidates.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(candidatesKey(await readEliteSet(supabaseAdmin)), CANDIDATES_CACHE, () => readEliteCandidates(supabaseAdmin));
  });
