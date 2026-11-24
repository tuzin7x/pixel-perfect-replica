import { createFileRoute } from "@tanstack/react-router";

/**
 * Telegram bot webhook (owner 2026-11-24). Telegram echoes the secret set by `activateTelegramBot` in the
 * X-Telegram-Bot-Api-Secret-Token header; anything else is refused. Always answers 200 to a valid call so Telegram
 * does not retry a button press forever.
 */
export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
        if (!token) return new Response("not configured", { status: 404 });
        const { webhookSecret, handleTelegramUpdate } = await import("@/lib/telegram-bot.server");
        if (request.headers.get("x-telegram-bot-api-secret-token") !== (await webhookSecret(token))) return new Response("forbidden", { status: 403 });
        const update = await request.json().catch(() => null);
        if (update) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          await handleTelegramUpdate(supabaseAdmin, update).catch(() => undefined);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
