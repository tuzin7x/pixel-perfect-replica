/**
 * Telegram bot (owner 2026-11-24): /start opens a menu to choose which alerts arrive, how important, and a pause.
 * The webhook (`/api/public/telegram/webhook`) is registered by the staff "Ativar robô" button with a secret derived
 * from the bot token (Telegram sends it back in a header), and the bot answers only the owner's chat
 * (TELEGRAM_CHAT_ID). Preferences live in one shared_cache row; the token is never logged or returned.
 */
import { DEFAULT_TG_PREFS, applyCallback, menuKeyboard, menuText, sanitizePrefs, type TgPrefs } from "./engine/telegram-menu";

type Db = any;
export const TG_PREFS_KEY = "telegram-prefs-v1";
export const TG_WEBHOOK_URL = "https://screenshot-to-story-504.lovable.app/api/public/telegram/webhook";

const creds = () => {
  const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim() ?? "";
  const chat = process.env["TELEGRAM_CHAT_ID"]?.trim() ?? "";
  return token && chat ? { token, chat } : null;
};

/** Secret echoed by Telegram on every webhook call (allowed chars only), derived from the token. */
export async function webhookSecret(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("7x-telegram-webhook:" + token)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

export async function tg(token: string, method: string, body: unknown): Promise<any> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    return await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
  } catch {
    return { ok: false, description: "sem resposta" };
  }
}

export async function readTgPrefs(db: Db): Promise<TgPrefs> {
  const { data } = await db.from("shared_cache").select("payload").eq("key", TG_PREFS_KEY).maybeSingle();
  return sanitizePrefs(data?.payload ?? DEFAULT_TG_PREFS);
}
async function saveTgPrefs(db: Db, p: TgPrefs, now: number) {
  await db.from("shared_cache").upsert({ key: TG_PREFS_KEY, payload: p, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
}

async function statusText(db: Db, now: number): Promise<string> {
  const [live, beat, exec] = await Promise.all([
    db.from("matches").select("id", { count: "exact", head: true }).eq("status", "live"),
    db.from("shared_cache").select("computed_at").eq("key", "collector-heartbeat-v1").maybeSingle(),
    db.from("shared_cache").select("computed_at,payload").eq("key", "exec-heartbeat-v1").maybeSingle(),
  ]);
  const ago = (iso?: string | null) => (iso ? Math.round((now - Date.parse(iso)) / 1000) : null);
  const c = ago(beat.data?.computed_at), e = ago(exec.data?.computed_at);
  const mode = exec.data?.payload?.mode === "real" ? "modo real" : "modo teste";
  return [
    "📊 *Status agora*",
    `• Jogos ao vivo: *${live.count ?? 0}*`,
    `• Coletor (Estocolmo): ${c !== null && c < 300 ? `✅ ativo (${c}s)` : "⚠️ parado"}`,
    `• Robô de ordens: ${e !== null && e < 60 ? `✅ ligado, ${mode}` : "⚠️ desligado"}`,
    "",
    "Abra o site para os detalhes: screenshot-to-story-504.lovable.app",
  ].join("\n");
}

/** One Telegram update (message or button press). Anything from another chat gets a short refusal. */
export async function handleTelegramUpdate(db: Db, update: any, now = Date.now()): Promise<void> {
  const c = creds();
  if (!c) return;
  const msg = update?.message;
  const cb = update?.callback_query;
  const chatId = String(msg?.chat?.id ?? cb?.message?.chat?.id ?? "");
  if (!chatId) return;
  if (chatId !== c.chat) {
    if (msg) await tg(c.token, "sendMessage", { chat_id: chatId, text: "Este robô é privado do 7x Intelligence." });
    return;
  }
  let prefs = await readTgPrefs(db);
  if (msg) {
    const text = String(msg.text ?? "").trim().toLowerCase();
    if (text.startsWith("/status")) {
      await tg(c.token, "sendMessage", { chat_id: chatId, text: await statusText(db, now), parse_mode: "Markdown", disable_web_page_preview: true });
      return;
    }
    if (text.startsWith("/pausar")) {
      prefs = { ...prefs, muteUntil: now + 60 * 60_000 };
      await saveTgPrefs(db, prefs, now);
    }
    await tg(c.token, "sendMessage", { chat_id: chatId, text: menuText(prefs, now), parse_mode: "Markdown", reply_markup: { inline_keyboard: menuKeyboard(prefs, now) } });
    return;
  }
  if (cb) {
    const data = String(cb.data ?? "");
    if (data === "s") {
      await tg(c.token, "answerCallbackQuery", { callback_query_id: cb.id });
      await tg(c.token, "sendMessage", { chat_id: chatId, text: await statusText(db, now), parse_mode: "Markdown", disable_web_page_preview: true });
      return;
    }
    const next = applyCallback(prefs, data, now);
    if (next) { prefs = next; await saveTgPrefs(db, prefs, now); }
    await tg(c.token, "answerCallbackQuery", { callback_query_id: cb.id, text: next ? "Salvo ✅" : "" });
    await tg(c.token, "editMessageText", { chat_id: chatId, message_id: cb.message?.message_id, text: menuText(prefs, now), parse_mode: "Markdown", reply_markup: { inline_keyboard: menuKeyboard(prefs, now) } });
  }
}

/** Staff button: points Telegram at the webhook, sets the command list and sends the menu + a test line. */
export async function activateTelegramBot(db: Db, now = Date.now()): Promise<{ ok: boolean; reason: string | null }> {
  const c = creds();
  if (!c) return { ok: false, reason: "Faltam TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID nos Secrets da Lovable (e publicar de novo)." };
  const hook = await tg(c.token, "setWebhook", { url: TG_WEBHOOK_URL, secret_token: await webhookSecret(c.token), allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
  if (!hook?.ok) {
    const why = String(hook?.description ?? "");
    return { ok: false, reason: /not found|unauthorized/i.test(why) ? "O Telegram recusou o token: confira se está completo (números, dois-pontos e o resto)." : `O Telegram recusou: ${why.slice(0, 120)}` };
  }
  await tg(c.token, "setMyCommands", { commands: [
    { command: "start", description: "Abrir o menu de avisos" },
    { command: "status", description: "Status agora (jogos, coletor, robô)" },
    { command: "pausar", description: "Pausar os avisos por 1 hora" },
  ] });
  const prefs = await readTgPrefs(db);
  const sent = await tg(c.token, "sendMessage", { chat_id: c.chat, text: "✅ Robô ativado. Use o menu abaixo (ou /start a qualquer hora).\n\n" + menuText(prefs, now), parse_mode: "Markdown", reply_markup: { inline_keyboard: menuKeyboard(prefs, now) } });
  if (!sent?.ok) {
    const why = String(sent?.description ?? "");
    return { ok: false, reason: /chat not found/i.test(why) ? "Chat id errado, ou você ainda não apertou Iniciar no seu robô." : /blocked/i.test(why) ? "O robô está bloqueado no seu Telegram." : `O Telegram recusou: ${why.slice(0, 120)}` };
  }
  return { ok: true, reason: null };
}
