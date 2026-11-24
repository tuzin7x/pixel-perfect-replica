import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";
import type { FlagKey } from "./ops-control.server";

const KEYS = ["integrity_recorder", "integrity_paper", "copytrade_sim", "alerts", "real_trading"];

/** Painel de administração (seção 15). Admin only. */
export const getOpsControl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readOpsControl } = await import("./ops-control.server");
    return readOpsControl(supabaseAdmin);
  });

export const setOpsFlag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { key: string; enabled: boolean }) => {
    if (!KEYS.includes(input?.key) || typeof input?.enabled !== "boolean") throw new Error("Módulo inválido.");
    return { key: input.key as FlagKey, enabled: input.enabled };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin, assertRealAccountHolder } = await import("./pro-terminal-admin.server");
    // Switches that move the real account's money stay with its holder (not a role); the rest is staff.
    if (data.key === "real_trading" || data.key === "copytrade_real") await assertRealAccountHolder(context);
    else await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setFlag } = await import("./ops-control.server");
    return setFlag(supabaseAdmin, context.userId, data.key, data.enabled);
  });

export const pressEmergencyStop = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { emergencyStop } = await import("./ops-control.server");
    return emergencyStop(supabaseAdmin, context.userId);
  });

export const runIntegrityNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { reprocessIntegrityNow } = await import("./ops-control.server");
    return reprocessIntegrityNow(supabaseAdmin, context.userId);
  });

/** One test message to the configured Telegram chat (staff), so the owner sees the channel works. */
export const sendTelegramTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
    const chat = process.env["TELEGRAM_CHAT_ID"]?.trim();
    if (!token || !chat) return { ok: false, reason: "Faltam TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID nos Secrets da Lovable (e publicar de novo)." };
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ chat_id: chat, text: "✅ 7x Intelligence: Telegram ligado. Os avisos urgentes chegam aqui.", disable_web_page_preview: true }),
      });
      if (res.ok) return { ok: true, reason: null };
      const j: any = await res.json().catch(() => null);
      const why = String(j?.description ?? `HTTP ${res.status}`);
      // Plain-language hints for the usual mistakes; the token is never echoed.
      const hint = res.status === 404 || res.status === 401 ? "token inválido ou incompleto (precisa dos números, dois-pontos e o resto)"
        : /chat not found/i.test(why) ? "chat id errado, ou você ainda não apertou Iniciar no seu robô"
        : /blocked/i.test(why) ? "o robô foi bloqueado no seu Telegram" : why.slice(0, 120);
      return { ok: false, reason: `O Telegram recusou: ${hint}.` };
    } catch {
      return { ok: false, reason: "O Telegram não respondeu; tente de novo." };
    }
  });
