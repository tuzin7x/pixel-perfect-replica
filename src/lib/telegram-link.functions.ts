import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";

/** Is this account's Telegram connected? (owner 2026-11-25) */
export const getMyTelegram = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await (supabaseAdmin as any).from("telegram_subscribers").select("active,linked_at").eq("user_id", context.userId).eq("active", true).limit(1);
    return { linked: !!data?.length, since: data?.[0]?.linked_at ? Date.parse(data[0].linked_at) : null };
  });

/** Personal t.me link (signed, 30 min) for an approved account. */
export const makeMyTelegramLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { telegramLinkFor } = await import("./telegram-bot.server");
    return telegramLinkFor(context.userId);
  });
