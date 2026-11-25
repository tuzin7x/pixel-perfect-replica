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

/** Preferences of one chat (the owner's chat keeps the original key; every linked chat has its own). */
const prefsKey = (chat?: string) => { const c = creds(); return !chat || chat === c?.chat ? TG_PREFS_KEY : `${TG_PREFS_KEY}:${chat}`; };
export async function readTgPrefs(db: Db, chat?: string): Promise<TgPrefs> {
  const { data } = await db.from("shared_cache").select("payload").eq("key", prefsKey(chat)).maybeSingle();
  return sanitizePrefs(data?.payload ?? DEFAULT_TG_PREFS);
}
async function saveTgPrefs(db: Db, p: TgPrefs, now: number, chat?: string) {
  await db.from("shared_cache").upsert({ key: prefsKey(chat), payload: p, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
}

/** HMAC-SHA256 with the bot token (hex): signs the link codes, so only this server can make them. */
async function hmac(token: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("7x-telegram-link:" + token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every chat that receives alerts: the owner's chat plus every active linked account. */
export async function telegramChats(db: Db): Promise<string[]> {
  const c = creds();
  if (!c) return [];
  const { data } = await db.from("telegram_subscribers").select("chat_id").eq("active", true);
  return [...new Set([c.chat, ...(data ?? []).map((r: any) => String(r.chat_id))])];
}

let botName: string | null = null;
/** Personal link (owner 2026-11-25): t.me/<bot>?start=<signed code>, valid 30 min, for an approved account. */
export async function telegramLinkFor(userId: string, now = Date.now()): Promise<{ url: string } | { error: string }> {
  const c = creds();
  if (!c) return { error: "O robô do Telegram ainda não foi configurado." };
  if (!botName) { const me = await tg(c.token, "getMe", {}); botName = me?.result?.username ?? null; }
  if (!botName) return { error: "O Telegram não respondeu agora. Tente de novo em instantes." };
  const { makeLinkCode } = await import("./engine/telegram-link");
  return { url: `https://t.me/${botName}?start=${await makeLinkCode(userId, now, (m) => hmac(c.token, m))}` };
}

async function isApproved(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.from("account_approvals").select("status").eq("user_id", userId).maybeSingle();
  return data?.status === "approved";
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
  // Linking (owner 2026-11-25): "/start <code>" from the site's personal link connects this chat to that account.
  const raw = String(msg?.text ?? "").trim();
  const start = /^\/start\s+(\S+)/.exec(raw);
  if (msg && start) {
    const { readLinkCode } = await import("./engine/telegram-link");
    const userId = await readLinkCode(start[1]!, now, (m) => hmac(c.token, m));
    if (!userId || !(await isApproved(db, userId))) {
      await tg(c.token, "sendMessage", { chat_id: chatId, text: "Link inválido ou vencido. Gere um novo no site: Ajustes › Telegram (vale 30 minutos)." });
      return;
    }
    await db.from("telegram_subscribers").upsert({ chat_id: chatId, user_id: userId, active: true, linked_at: new Date(now).toISOString() }, { onConflict: "chat_id" });
    const p = await readTgPrefs(db, chatId);
    await tg(c.token, "sendMessage", { chat_id: chatId, text: "✅ Telegram conectado à sua conta do 7x. Você recebe carteiras elite 👑, suspeitas e candidatas a elite, os resultados e o relatório do dia (meia-noite, horário de Brasília). Use /sair para parar.\n\n" + menuText(p, now), parse_mode: "Markdown", reply_markup: { inline_keyboard: menuKeyboard(p, now) } });
    return;
  }
  if (chatId !== c.chat) {
    const { data: sub } = await db.from("telegram_subscribers").select("active").eq("chat_id", chatId).maybeSingle();
    if (!sub?.active) {
      if (msg) await tg(c.token, "sendMessage", { chat_id: chatId, text: "Este robô é do 7x Intelligence. Para receber os avisos, abra o site em Ajustes › Telegram e toque em \"Conectar meu Telegram\"." });
      return;
    }
    if (msg && /^\/sair/i.test(raw)) {
      await db.from("telegram_subscribers").update({ active: false }).eq("chat_id", chatId);
      await tg(c.token, "sendMessage", { chat_id: chatId, text: "Pronto: você não recebe mais avisos. Para voltar, conecte de novo pelo site." });
      return;
    }
  }
  let prefs = await readTgPrefs(db, chatId);
  if (msg) {
    const text = String(msg.text ?? "").trim().toLowerCase();
    if (text.startsWith("/status")) {
      await tg(c.token, "sendMessage", { chat_id: chatId, text: await statusText(db, now), parse_mode: "Markdown", disable_web_page_preview: true });
      return;
    }
    if (text.startsWith("/pausar")) {
      prefs = { ...prefs, muteUntil: now + 60 * 60_000 };
      await saveTgPrefs(db, prefs, now, chatId);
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
    if (next) { prefs = next; await saveTgPrefs(db, prefs, now, chatId); }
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
    { command: "sair", description: "Parar de receber avisos" },
  ] });
  const prefs = await readTgPrefs(db);
  const sent = await tg(c.token, "sendMessage", { chat_id: c.chat, text: "✅ Robô ativado. Use o menu abaixo (ou /start a qualquer hora).\n\n" + menuText(prefs, now), parse_mode: "Markdown", reply_markup: { inline_keyboard: menuKeyboard(prefs, now) } });
  if (!sent?.ok) {
    const why = String(sent?.description ?? "");
    return { ok: false, reason: /chat not found/i.test(why) ? "Chat id errado, ou você ainda não apertou Iniciar no seu robô." : /blocked/i.test(why) ? "O robô está bloqueado no seu Telegram." : `O Telegram recusou: ${why.slice(0, 120)}` };
  }
  return { ok: true, reason: null };
}
