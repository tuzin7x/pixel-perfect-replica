import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Elite list for the crown (staff only; anyone else gets an empty list, never an error). */
export const listEliteWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    try { await assertTerminalAdmin(context); } catch { return { addresses: [] as string[] }; }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readEliteSet } = await import("./elite-wallets.server");
    return { addresses: [...(await readEliteSet(supabaseAdmin))] };
  });

/** Owner only (2026-11-25): mark or unmark an elite wallet. */
export const markEliteWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { address: string; on: boolean; note?: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.address ?? "") || typeof i.on !== "boolean") throw new Error("Pedido inválido.");
    return { address: i.address.toLowerCase(), on: i.on, note: String(i.note ?? "").slice(0, 300) };
  })
  .handler(async ({ context, data }) => {
    const { assertOwner } = await import("./pro-terminal-admin.server");
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setEliteWallet } = await import("./elite-wallets.server");
    return setEliteWallet(supabaseAdmin, context.userId, data.address, data.on, data.note);
  });
