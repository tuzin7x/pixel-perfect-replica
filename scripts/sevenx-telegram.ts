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
const legacySecret = digest(`7x-telegram-webhook:${token}`);
const secretHeader = "x-telegram-bot-api-secret-token";
const same = (a: string, b: string) => {
  const ai = Buffer.from(a), bi = Buffer.from(b);
  return ai.length === bi.length && timingSafeEqual(ai, bi);
};
const statusPath = join(state, "pairing.json");
const bank = openTelegramBank(join(state, "bank.sqlite"));
const option = (text: string, callback_data: string) => ({ text, callback_data });
const menu = { inline_keyboard: [
  [option("💰 Saldo", "7x:menu"), option("📂 Apostas abertas", "7x:list:open")],
  [option("🏁 Concluídas", "7x:list:closed"), option("❌ Perdas", "7x:list:losses")],
] };

async function ownerChat(): Promise<number | null> {
  try {
    const verified = JSON.parse(await readFile(statusPath, "utf8"));
    return verified.status === "delivered" && Number.isSafeInteger(verified.chatId) && verified.chatId > 0 ? verified.chatId : null;
  } catch { return null; }
}

async function telegram(method: string, payload: object) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
    body: JSON.stringify(payload),
  });
  return await response.json();
}

async function photo(chat: number, svg: string, caption: string, markup = menu) {
  const png = await renderSevenXPng(svg);
  const body = new FormData();
  body.append("chat_id",String(chat));
  body.append("caption",caption);
  body.append("reply_markup",JSON.stringify(markup));
  body.append("photo",new Blob([new Uint8Array(png)],{type:"image/png"}),"7x-intelligence.png");
  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method:"POST",body,signal:AbortSignal.timeout(12_000),
  });
  return await response.json();
}

async function quoteHistory(condition: string, slot: number, from: number, through: number) {
  const parts=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+60}];
  const coded=parts.map(p=>Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
  const jwt=`${coded}.${createHmac("sha256",jwtKey!).update(coded).digest("base64url")}`;
  const response=await fetch("http://127.0.0.1:17300/rpc/sevenx_bot_chart_quotes",{
    method:"POST",headers:{Authorization:`Bearer ${jwt}`,"Content-Type":"application/json"},
    body:JSON.stringify({p_condition:condition,p_slot:slot,p_from:new Date(from).toISOString(),p_through:new Date(through).toISOString()}),
    signal:AbortSignal.timeout(5000),
  });
  return response.ok ? await response.json() as {t:number;price:number}[] : [];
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

async function sendMenu(chat: number) {
  return await telegram("sendMessage", { chat_id: chat, text: dashboard(), reply_markup: menu });
}

let sending = false;
let telegramWaitUntil = 0;
setInterval(async () => {
  if (sending || Date.now() < telegramWaitUntil) return;
  sending = true;
  try {
    const chat = await ownerChat();
    if (!chat) return;
    const event = bank.claim();
    if (!event) return;
    try {
      const { text, callback, row, phase } = bank.format(event);
      const reply_markup = { inline_keyboard: [[option("🔎 Evidências", callback)], [option("💰 Banca", "7x:menu")]] };
      const closes = event.event === "win" || event.event === "loss" || event.event === "sell";
      const history = closes && row.condition_id && row.team_slot ? await quoteHistory(row.condition_id,row.team_slot,
        row.opened_at-2*3600_000,row.closed_at!).catch(()=>[]) : [];
      const result = closes ? await photo(chat,settlementChart(row,phase,event.cash_cents,history),text,reply_markup) :
        await telegram("sendMessage", { chat_id: chat, text, link_preview_options: { is_disabled: true },reply_markup });
      if (result.ok && Number.isSafeInteger(result.result?.message_id)) bank.acknowledge(event.id, result.result.message_id);
      else {
        if (result.error_code === 429) telegramWaitUntil = Date.now() + Math.max(3, Number(result.parameters?.retry_after) || 3) * 1000;
        bank.reject(event.id, result.error_code === 429);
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
      if (path === "/internal/bank/open"||path==="/internal/bank/sales") return Response.json(
        (path==="/internal/bank/open"?bank.openPositions():bank.unreviewedSales()).map(r=>({id:r.id,matchId:r.match_id,
        conditionId:r.condition_id,teamSlot:r.team_slot,odds:r.odds,entryPhase:r.entry_phase,openedAt:r.opened_at,
        contract:r.contract?JSON.parse(r.contract):null,tokenId:r.token_id,market:r.market,pick:r.pick,
        soldCents:r.state==="sell"?r.returned_cents:null})));
      if (path === "/internal/bank/exposure") return Response.json(bank.exposedMatches());
      if (path === "/internal/bank/snapshot") return Response.json(bank.dashboardRows().map(r=>({ id:r.id,match_id:r.match_id,
        fixture:r.fixture,market:r.market,pick:r.pick,mode:r.mode,phase:r.entry_phase,odds:r.odds,stake:STAKE_CENTS/100,
        state:r.state,opened_at:new Date(r.opened_at).toISOString(),closed_at:r.closed_at?new Date(r.closed_at).toISOString():null,
        profit:r.state==="open"?null:(r.returned_cents-STAKE_CENTS)/100,
        reason:JSON.parse(r.close_evidence??r.entry_evidence).join("\n") })));
      const payload = await request.json().catch(() => null);
      if (path === "/internal/bank/daily") {
        const {day,from,through}=payload ?? {};
        if (typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isSafeInteger(from)||
            !Number.isSafeInteger(through)||through>Date.now()||through-from<82_800_000||through-from>90_000_000) {
          return new Response(null,{status:422});
        }
        const chat=await ownerChat();
        if (!chat) return new Response(null,{status:409});
        if (!bank.claimDaily(day)) return Response.json({status:"already_claimed"});
        const report=bank.daily(from,through);
        const text=[`📊 7x Intelligence · Fechamento ${day}`,"Banca simulada · horário de Brasília",
          `Caixa ${dollars(report.start)} → ${dollars(report.end)}`,
          `Resultado realizado ${dollars(report.result)}${report.roi===null?"":` · ROI ${(report.roi*100).toFixed(1)}%`}`,
          `${report.opened} entrada(s) · ${report.won} WIN · ${report.lost} LOSS · ${report.sold} SOLD · ${report.voided} anulada(s)`,
          `${report.open} aberta(s) ao fechamento · Stake ${dollars(STAKE_CENTS)}`].join("\n");
        try {
          const outcome=await photo(chat,dailyChart(day,report),text);
          const id=outcome.ok&&Number.isSafeInteger(outcome.result?.message_id)?outcome.result.message_id:null;
          bank.finishDaily(day,id);
          return Response.json({status:id?"delivered":"rejected"},{status:id?200:502});
        } catch {
          bank.finishDaily(day,null);
          return new Response(null,{status:502});
        }
      }
      if (path === "/internal/bank/entry" && validEntry(payload)) return Response.json({ status: bank.add.immediate(payload) });
      if (path === "/internal/bank/review-sale" && validClosure(payload)) return Response.json({ reviewed:bank.reviewSale(payload) });
      if (path === "/internal/bank/close" && validClosure(payload)) return Response.json({ status: bank.close.immediate(payload) });
      return new Response(null, { status: 422 });
    }
    if (request.method !== "POST" || path !== "/telegram/7x/webhook") {
      return new Response(null, { status: 404 });
    }
    if (!same(request.headers.get(secretHeader) ?? "", secret)) return new Response(null, { status: 403 });
    const body = await request.text();
    let update;
    try { update = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
    const message = update?.message;
    if (message?.chat?.type === "private" && Number.isSafeInteger(message.chat.id) && message.chat.id > 0 &&
        message.from?.id === message.chat.id && typeof message.text === "string" && same(message.text.trim(), `/start ${code}`)) {
      try {
        await writeFile(statusPath, JSON.stringify({ chatId: message.chat.id, status: "pending", at: Date.now() }), { flag: "wx", mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "EEXIST") return Response.json({ ok: true });
        return new Response(null, { status: 503 });
      }
      try {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8_000),
          body: JSON.stringify({ chat_id: message.chat.id, text: "Bot novo 7x Intelligence" }),
        });
        const result = await response.json();
        const delivered = response.ok && result?.ok === true && result.result?.chat?.id === message.chat.id;
        await writeFile(statusPath, JSON.stringify({ chatId: message.chat.id, status: delivered ? "delivered" : "rejected", at: Date.now(),
          messageId: delivered ? result.result.message_id : null }), { mode: 0o600 });
        console.log(delivered ? "Mensagem de confirmação entregue" : "A confirmação foi recusada pelo Telegram");
      } catch {
        console.warn("Não foi possível confirmar a entrega; evite reenviar sem verificar o chat");
      }
      return Response.json({ ok: true });
    }

    const owner = await ownerChat();
    const click = update?.callback_query;
    if (owner && click?.from?.id === owner && click?.message?.chat?.id === owner && typeof click.data === "string") {
      try {
        await telegram("answerCallbackQuery", { callback_query_id: click.id });
        const view = viewFor(click.data);
        if (click.data.startsWith("7x:e:") || (click.data === "7x:menu" && click.message?.text?.includes("🎯"))) {
          await telegram("sendMessage", { chat_id: owner, ...view });
        } else await telegram("editMessageText", { chat_id: owner, message_id: click.message.message_id, ...view });
      } catch { console.warn("Não foi possível mostrar o painel da banca"); }
      return Response.json({ ok: true });
    }
    if (owner && message?.chat?.type === "private" && message.chat.id === owner && message.from?.id === owner &&
        /^\/(?:start|saldo|banca|status)(?:\s|$)/i.test(message.text ?? "")) {
      try { await sendMenu(owner); } catch { console.warn("Não foi possível mostrar a banca"); }
      return Response.json({ ok: true });
    }

    try {
      const forwarded = await fetch(allowedLegacy, { method: "POST", headers: {
        "Content-Type": "application/json", [secretHeader]: legacySecret,
      }, body, redirect: "manual", signal: AbortSignal.timeout(7000) });
      return forwarded.ok ? Response.json({ ok: true }) : new Response(null, { status: 502 });
    } catch {
      return new Response(null, { status: 503 });
    }
  },
});
