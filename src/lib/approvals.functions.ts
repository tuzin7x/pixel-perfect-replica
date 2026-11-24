import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Closed site (owner 2026-11-24): the owner sees the sign-ups and approves or refuses each one. */
export const listAccountApprovals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertOwner } = await import("./pro-terminal-admin.server");
    await assertOwner(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("account_approvals").select("user_id,email,status,requested_at,decided_at")
      .order("requested_at", { ascending: false }).limit(200);
    return (data ?? []) as { user_id: string; email: string | null; status: "pending" | "approved" | "rejected"; requested_at: string; decided_at: string | null }[];
  });

export const decideAccountApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string; status: "approved" | "rejected" }) => {
    if (!/^[0-9a-f-]{36}$/i.test(i?.userId ?? "") || !["approved", "rejected"].includes(i?.status)) throw new Error("Pedido inválido.");
    return i;
  })
  .handler(async ({ context, data }) => {
    const { assertOwner } = await import("./pro-terminal-admin.server");
    await assertOwner(context);
    if (data.userId === context.userId) throw new Error("Você não pode mudar a sua própria conta.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { error } = await db.from("account_approvals").update({ status: data.status, decided_at: new Date().toISOString(), decided_by: context.userId }).eq("user_id", data.userId);
    if (error) throw new Error("Não foi possível salvar.");
    await db.from("operations_audit_log").insert({ user_id: context.userId, action: "settings_saved", details: { accountApproval: data } }).then(() => null, () => null);
    return { ok: true };
  });
