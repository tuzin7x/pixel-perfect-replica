import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { INITIAL_CENTS, STAKE_CENTS, dollars, openTelegramBank, validClosure, validEntry } from "./sevenx-telegram-bank.ts";
import { dailyChart, renderSevenXPng, settlementChart } from "./sevenx-telegram-chart.ts";

const secrets = process.env.CREDENTIALS_DIRECTORY;
const state = process.env.STATE_DIRECTORY;
if (!secrets || !state) throw new Error("Configuração do Telegram indisponível");
const [token, code, legacy, bankKey, jwtKey] = await Promise.all(["telegram-token", "pair-code", "legacy-url", "bank-key", "jwt"].map(name =>
  readFile(join(secrets, name), "utf8").then(value => value.trim())));
if (!/^\d{5,14}:[A-Za-z0-9_-]{25,75}$/.test(token!) || !/^[a-f0-9]{36}$/.test(code!)) {
  throw new Error("Configuração do Telegram inválida");
}
const allowedLegacy = "https://screenshot-to-story-504.lovable.app/api/public/telegram/webhook";
if (legacy !== allowedLegacy) throw new Error("Rota anterior incompatível");
const digest = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 48);
const secret = digest(`7x-native-telegram-webhook:${token}`);
const secretHeader = "x-telegram-bot-api-secret-token";
const same = (a: string, b: string) => {
  const ai = Buffer.from(a), bi = Buffer.from(b);
  return ai.length === bi.length && timingSafeEqual(ai, bi);
};
const statusPath = join(state, "pairing.json");
const subsPath = join(state, "subscribers.json");
const bank = openTelegramBank(join(state, "bank.sqlite"));
const option = (text: string, callback_data: string) => ({ text, callback_data });
const menu = { inline_keyboard: [
  [option("💰 Saldo", "7x:menu"), option("📂 Apostas abertas", "7x:list:open")],
  [option("🏁 Concluídas", "7x:list:closed"), option("❌ Perdas", "7x:list:losses")],
] };

type UserRec = { id: number; name: string; username?: string; at: number };
type SubStore = { approved: UserRec[]; pending: UserRec[] };

async function loadSubs(): Promise<SubStore> {
  try {
    const raw = JSON.parse(await readFile(subsPath, "utf8"));
    return {
      approved: Array.isArray(raw?.approved) ? raw.approved : [],
      pending: Array.isArray(raw?.pending) ? raw.pending : [],
    };
  } catch {
    return { approved: [], pending: [] };
  }
}

async function saveSubs(store: SubStore) {
  await writeFile(subsPath, JSON.stringify(store, null, 2), { mode: 0o600 });
}

async function ownerChat(): Promise<number | null> {
  try {
    const verified = JSON.parse(await readFile(statusPath, "utf8"));
    return verified.status === "delivered" && Number.isSafeInteger(verified.chatId) && verified.chatId > 0 ? verified.chatId : null;
  } catch { return null; }
}

async function recipients(owner: number): Promise<number[]> {
  const s = await loadSubs();
  return Array.from(new Set([owner, ...s.approved.map(u => u.id)]));
}

async function telegram(method: string, payload: object) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
    body: JSON.stringify(payload),
  });
  return await response.json();
}

async function sendPng(chat: number, png: Uint8Array, caption: string, markup = menu) {
  const body = new FormData();
  body.append("chat_id", String(chat));
  body.append("caption", caption);
  body.append("reply_markup", JSON.stringify(markup));
  body.append("photo", new Blob([new Uint8Array(png)], { type: "image/png" }), "7x-intelligence.png");
  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: "POST", body, signal: AbortSignal.timeout(12_000),
  });
  return await response.json();
}

async function quoteHistory(condition: string, slot: number, from: number, through: number) {
  const parts = [{ alg: "HS256", typ: "JWT" }, { role: "service_role", iss: "supabase", exp: Math.floor(Date.now() / 1000) + 60 }];
  const coded = parts.map(p => Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
  const jwt = `${coded}.${createHmac("sha256", jwtKey!).update(coded).digest("base64url")}`;
  const response = await fetch("http://127.0.0.1:17300/rpc/sevenx_bot_chart_quotes", {
    method: "POST", headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_condition: condition, p_slot: slot, p_from: new Date(from).toISOString(), p_through: new Date(through).toISOString() }),
    signal: AbortSignal.timeout(5000),
  });
  return response.ok ? await response.json() as { t: number; price: number }[] : [];
}

function dashboard() {
  const b = bank.balance();
  return ["⚡ 7x Intelligence · Banca simulada", "", `💰 Disponível: ${dollars(b.cash)}`,
    `📂 Em aberto: ${dollars(b.tied)} · ${b.open} entrada(s)`, `📊 Resultado realizado: ${dollars(b.profit)}`,
    `🏁 Concluídas: ${b.closed} · Vitórias: ${b.wins} · Perdas: ${b.losses}`,
    `Banca inicial ${dollars(INITIAL_CENTS)} · Stake fixa ${dollars(STAKE_CENTS)}`].join("\n");
}

function viewFor(data: string) {
  const match = /^7x:e:(entry|close):([A-Za-z0-9_-]{1,36})$/.exec(data);
  if (match) return { text: bank.evidence(match[2]!, match[1]!) ?? "Evidências indisponíveis para esta entrada.", reply_markup: menu };
  const list = /^7x:list:(open|closed|losses)$/.exec(data);
  if (!list) return { text: dashboard(), reply_markup: menu };
  const type = list[1]!;
  const title = ({ open: "Apostas abertas", closed: "Concluídas", losses: "Perdas" } as Record<string, string>)[type];
  const rows = bank.list(type);
  const text = [`7x Intelligence · ${title}`, ...(rows.length ? rows.map((r, i) => {
    const cost = r.state === "open" ? dollars(STAKE_CENTS) : dollars(r.returned_cents - STAKE_CENTS);
    return `${i + 1}. ${r.fixture}\n${r.market} → ${r.pick} · ${cost}`;
  }) : ["Nenhuma aposta registrada nesta lista."])].join("\n\n");
  return { text, reply_markup: { inline_keyboard: [
    ...rows.map((r, i) => [option(`${i + 1}. Evidências`, `7x:e:${r.state === "open" ? "entry" : "close"}:${r.id}`)]),
    [option("‹ Voltar à banca", "7x:menu")],
  ] } };
}

async function usersView() {
  const s = await loadSubs();
  const lines = ["👥 Usuários do 7x Bot v3", ""];
  if (!s.approved.length) lines.push("Nenhum usuário extra aprovado ainda.");
  else s.approved.forEach((u, i) => lines.push(`${i + 1}. ${u.name}${u.username ? ` (@${u.username})` : ""} · ID ${u.id}`));
  if (s.pending.length) {
    lines.push("", "⏳ Pendentes de aprovação:");
    s.pending.forEach(u => lines.push(`• ${u.name}${u.username ? ` (@${u.username})` : ""} · ID ${u.id}`));
  }
  const kb = [
    ...s.pending.map(u => [option(`✅ Aprovar ${u.name.slice(0, 16)}`, `7x:adm:ok:${u.id}`), option(`❌ Recusar`, `7x:adm:no:${u.id}`)]),
    ...s.approved.map(u => [option(`🚫 Remover ${u.name.slice(0, 20)}`, `7x:adm:rm:${u.id}`)]),
    [option("‹ Voltar à banca", "7x:menu")],
  ];
  return { text: lines.join("\n"), reply_markup: { inline_keyboard: kb } };
}

async function sendMenu(chat: number) {
  return await telegram("sendMessage", { chat_id: chat, text: dashboard(), reply_markup: menu });
}

let sending = false;
let telegramWaitUntil = 0;
setInterval(async () => {
  if (sending || Date.now() < telegramWaitUntil) return;
  sending = true;
  try {
    const owner = await ownerChat();
    if (!owner) return;
    const event = bank.claim();
    if (!event) return;
    try {
      const { text, callback, row, phase } = bank.format(event);
      const reply_markup = { inline_keyboard: [[option("🔎 Evidências", callback)], [option("💰 Banca", "7x:menu")]] };
      const closes = event.event === "win" || event.event === "loss" || event.event === "sell";
      const history = closes && row.condition_id && row.team_slot ? await quoteHistory(row.condition_id, row.team_slot,
        row.opened_at - 2 * 3600_000, row.closed_at!).catch(() => []) : [];
      const png = closes ? await renderSevenXPng(settlementChart(row, phase, event.cash_cents, history, bank.balance())) : null;
      const targets = await recipients(owner);
      let ownerResult: any = null;
      for (const chat of targets) {
        const res = png
          ? await sendPng(chat, png, text, reply_markup).catch(() => ({ ok: false }))
          : await telegram("sendMessage", { chat_id: chat, text, link_preview_options: { is_disabled: true }, reply_markup }).catch(() => ({ ok: false }));
        if (chat === owner) ownerResult = res;
      }
      if (ownerResult?.ok && Number.isSafeInteger(ownerResult.result?.message_id)) bank.acknowledge(event.id, ownerResult.result.message_id);
      else {
        if (ownerResult?.error_code === 429) telegramWaitUntil = Date.now() + Math.max(3, Number(ownerResult.parameters?.retry_after) || 3) * 1000;
        bank.reject(event.id, ownerResult?.error_code === 429);
      }
    } catch {
      bank.reject(event.id, false);
      console.warn("Confirmação de entrega da banca indisponível");
    }
  } finally { sending = false; }
}, 3000);

Bun.serve({
  hostname: "127.0.0.1", port: 17656, maxRequestBodySize: 128 * 1024,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/internal/bank/")) {
      if (request.method !== "POST" || !bankKey || !same(request.headers.get("authorization") ?? "", `Bearer ${bankKey}`)) {
        return new Response(null, { status: 403 });
      }
      if (path === "/internal/bank/menu") {
        const chat = await ownerChat();
        if (!chat) return new Response(null, { status: 409 });
        const result = await sendMenu(chat);
        return Response.json({ delivered: result.ok === true }, { status: result.ok ? 200 : 502 });
      }
      if (path === "/internal/bank/open" || path === "/internal/bank/sales") return Response.json(
        (path === "/internal/bank/open" ? bank.openPositions() : bank.unreviewedSales()).map(r => ({ id: r.id, matchId: r.match_id,
          conditionId: r.condition_id, teamSlot: r.team_slot, odds: r.odds, entryPhase: r.entry_phase, openedAt: r.opened_at,
          contract: r.contract ? JSON.parse(r.contract) : null, tokenId: r.token_id, market: r.market, pick: r.pick,
          soldCents: r.state === "sell" ? r.returned_cents : null })));
      if (path === "/internal/bank/exposure") return Response.json(bank.exposedMatches());
      if (path === "/internal/bank/snapshot") return Response.json(bank.dashboardRows().map(r => ({ id: r.id, match_id: r.match_id,
        fixture: r.fixture, market: r.market, pick: r.pick, mode: r.mode, phase: r.entry_phase, odds: r.odds, stake: STAKE_CENTS / 100,
        state: r.state, opened_at: new Date(r.opened_at).toISOString(), closed_at: r.closed_at ? new Date(r.closed_at).toISOString() : null,
        profit: r.state === "open" ? null : (r.returned_cents - STAKE_CENTS) / 100,
        reason: JSON.parse(r.close_evidence ?? r.entry_evidence).join("\n") })));
      const payload = await request.json().catch(() => null);
      if (path === "/internal/bank/daily") {
        const { day, from, through } = payload ?? {};
        if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isSafeInteger(from) ||
            !Number.isSafeInteger(through) || through > Date.now() || through - from < 82_800_000 || through - from > 90_000_000) {
          return new Response(null, { status: 422 });
        }
        const owner = await ownerChat();
        if (!owner) return new Response(null, { status: 409 });
        if (!bank.claimDaily(day)) return Response.json({ status: "already_claimed" });
        const report = bank.daily(from, through);
        const text = [`📊 7x Intelligence · Fechamento ${day}`, "Banca simulada · horário de Brasília",
          `Caixa ${dollars(report.start)} → ${dollars(report.end)}`,
          `Resultado realizado ${dollars(report.result)}${report.roi === null ? "" : ` · ROI ${(report.roi * 100).toFixed(1)}%`}`,
          `${report.opened} entrada(s) · ${report.won} WIN · ${report.lost} LOSS · ${report.sold} SOLD · ${report.voided} anulada(s)`,
          `${report.open} aberta(s) ao fechamento · Stake ${dollars(STAKE_CENTS)}`].join("\n");
        try {
          const png = await renderSevenXPng(dailyChart(day, report));
          const targets = await recipients(owner);
          let id: number | null = null;
          for (const chat of targets) {
            const outcome = await sendPng(chat, png, text).catch(() => ({ ok: false }));
            if (chat === owner && outcome.ok && Number.isSafeInteger(outcome.result?.message_id)) id = outcome.result.message_id;
          }
          bank.finishDaily(day, id);
          return Response.json({ status: id ? "delivered" : "rejected" }, { status: id ? 200 : 502 });
        } catch {
          bank.finishDaily(day, null);
          return new Response(null, { status: 502 });
        }
      }
      if (path === "/internal/bank/entry" && validEntry(payload)) return Response.json({ status: bank.add.immediate(payload) });
      if (path === "/internal/bank/review-sale" && validClosure(payload)) return Response.json({ reviewed: bank.reviewSale(payload) });
      if (path === "/internal/bank/close" && validClosure(payload)) return Response.json({ status: bank.close.immediate(payload) });
      return new Response(null, { status: 422 });
    }
    if (request.method !== "POST" || path !== "/telegram/7x/webhook") {
      return new Response(null, { status: 404 });
    }
    if (!same(request.headers.get(secretHeader) ?? "", secret)) return new Response(null, { status: 403 });
    const body = await request.text();
    let update: any;
    try { update = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }

    const owner = await ownerChat();
    const click = update?.callback_query;
    if (owner && click?.from?.id && click?.message?.chat?.id && typeof click.data === "string") {
      const fromId = Number(click.from.id);
      const chatId = Number(click.message.chat.id);
      const adm = /^7x:adm:(ok|no|rm):(\d+)$/.exec(click.data);
      if (adm && fromId === owner && chatId === owner) {
        await telegram("answerCallbackQuery", { callback_query_id: click.id });
        const action = adm[1]!;
        const targetId = Number(adm[2]!);
        const store = await loadSubs();
        const pend = store.pending.find(u => u.id === targetId);
        const appr = store.approved.find(u => u.id === targetId);
        const info = pend ?? appr ?? { id: targetId, name: `Usuário ${targetId}`, at: Date.now() };
        if (action === "ok") {
          store.pending = store.pending.filter(u => u.id !== targetId);
          if (!store.approved.some(u => u.id === targetId)) store.approved.push({ ...info, at: Date.now() });
          await saveSubs(store);
          await telegram("editMessageText", { chat_id: owner, message_id: click.message.message_id,
            text: `✅ Acesso APROVADO para ${info.name}${info.username ? ` (@${info.username})` : ""} (ID ${targetId}).` });
          await telegram("sendMessage", { chat_id: targetId, text: "✅ Acesso aprovado! Bem-vindo ao 7x Bot v3 — você já vai receber todas as calls e gráficos por aqui." });
          await sendMenu(targetId);
        } else if (action === "no") {
          store.pending = store.pending.filter(u => u.id !== targetId);
          await saveSubs(store);
          await telegram("editMessageText", { chat_id: owner, message_id: click.message.message_id,
            text: `❌ Solicitação RECUSADA para ${info.name}${info.username ? ` (@${info.username})` : ""} (ID ${targetId}).` });
          await telegram("sendMessage", { chat_id: targetId, text: "❌ Seu pedido de acesso ao 7x Bot v3 não foi aprovado no momento." });
        } else if (action === "rm") {
          store.approved = store.approved.filter(u => u.id !== targetId);
          await saveSubs(store);
          const v = await usersView();
          await telegram("editMessageText", { chat_id: owner, message_id: click.message.message_id, ...v });
          await telegram("sendMessage", { chat_id: targetId, text: "ℹ️ Seu acesso às calls do 7x Bot v3 foi encerrado pelo administrador." }).catch(() => {});
        }
        return Response.json({ ok: true });
      }
      const allowed = (await recipients(owner)).includes(fromId);
      if (allowed && fromId === chatId) {
        try {
          await telegram("answerCallbackQuery", { callback_query_id: click.id });
          const view = viewFor(click.data);
          if (click.data.startsWith("7x:e:") || (click.data === "7x:menu" && click.message?.text?.includes("🎯"))) {
            await telegram("sendMessage", { chat_id: chatId, ...view });
          } else await telegram("editMessageText", { chat_id: chatId, message_id: click.message.message_id, ...view });
        } catch { console.warn("Não foi possível mostrar o painel da banca"); }
      } else {
        await telegram("answerCallbackQuery", { callback_query_id: click.id, text: "Acesso aguardando aprovação.", show_alert: true }).catch(() => {});
      }
      return Response.json({ ok: true });
    }

    const message = update?.message;
    if (owner && message?.chat?.type === "private" && Number.isSafeInteger(message.chat.id) && message.from?.id === message.chat.id) {
      const chatId = Number(message.chat.id);
      const txt = String(message.text ?? "").trim();
      const allowedList = await recipients(owner);

      // Admin-only /usuarios
      if (chatId === owner && /^\/usuarios(?:\s|$)/i.test(txt)) {
        const v = await usersView();
        await telegram("sendMessage", { chat_id: owner, ...v });
        return Response.json({ ok: true });
      }

      // Approved users (owner + approved friends)
      if (allowedList.includes(chatId)) {
        if (/^\/(?:start|saldo|banca|status|painel)(?:\s|$)/i.test(txt)) {
          try { await sendMenu(chatId); } catch { console.warn("Não foi possível mostrar a banca"); }
        }
        return Response.json({ ok: true });
      }

      // Unapproved user tapped /start -> request approval from admin
      if (/^\/start(?:\s|$)/i.test(txt)) {
        const name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ").trim() || `Usuário ${chatId}`;
        const username = typeof message.from?.username === "string" ? message.from.username : undefined;
        const store = await loadSubs();
        if (!store.pending.some(u => u.id === chatId)) {
          store.pending.push({ id: chatId, name, username, at: Date.now() });
          await saveSubs(store);
        }
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "⏳ Solicitação enviada!\n\nSeu pedido de acesso ao 7x Bot v3 foi encaminhado ao administrador. Assim que aprovado, você será avisado aqui.",
        });
        await telegram("sendMessage", {
          chat_id: owner,
          text: `🔔 Novo pedido de acesso ao 7x Bot v3\n\n👤 Nome: ${name}${username ? `\n🔗 @${username}` : ""}\n🆔 ID: ${chatId}`,
          reply_markup: { inline_keyboard: [[option("✅ Aprovar", `7x:adm:ok:${chatId}`), option("❌ Recusar", `7x:adm:no:${chatId}`)]] },
        });
      } else {
        await telegram("sendMessage", { chat_id: chatId, text: "🔒 Acesso restrito. Envie /start para solicitar aprovação ao administrador." });
      }
      return Response.json({ ok: true });
    }

    return Response.json({ ok: true });
  },
});
