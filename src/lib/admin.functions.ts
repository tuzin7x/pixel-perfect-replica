import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PROVIDERS, PROVIDER_ENV } from "@/lib/providers/registry";

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error || !data) throw new Error("Acesso restrito a administradores.");
}

/** Diz apenas se cada credencial existe no servidor — nunca o valor. */
export const getProviderEnvStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return Object.fromEntries(
      Object.entries(PROVIDER_ENV).map(([id, keys]) => [
        id,
        {
          implemented: PROVIDERS[id]?.implemented ?? false,
          credentials: keys.map((k) => ({ name: k, present: Boolean(process.env[k]) })),
        },
      ]),
    );
  });

/**
 * Atualização manual. Registra a tentativa no histórico com o resultado real.
 * Enquanto o provedor não tem integração, o registro mostra o erro em vez de fingir sucesso.
 */
export const runManualSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { sourceId: string }) => {
    if (!input || typeof input.sourceId !== "string" || !(input.sourceId in PROVIDERS)) {
      throw new Error("Fonte inválida.");
    }
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const provider = PROVIDERS[data.sourceId];
    const startedAt = new Date().toISOString();

    const status = "error" as "success" | "error";
    let message: string;
    if (data.sourceId === "hltv") {
      message = "Coleta bloqueada: a HLTV.org só pode ser acessada com autorização ou licença.";
    } else if (!provider?.implemented) {
      message = "Integração ainda não implementada para esta fonte (Etapa 2). Nenhum dado foi coletado.";
    } else {
      message = "Sem rotina de sincronização registrada.";
    }

    const { error } = await supabaseAdmin.from("data_sync_logs").insert({
      source_id: data.sourceId,
      job_type: "manual",
      status,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      error_message: message,
      triggered_by: context.userId,
    });
    if (error) throw new Error(`Falha ao registrar sincronização: ${error.message}`);
    await supabaseAdmin
      .from("data_sources")
      .update({ last_error: message })
      .eq("id", data.sourceId);
    return { status, message };
  });
