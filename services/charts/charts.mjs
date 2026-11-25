#!/usr/bin/env node
// 7x Intelligence · imagens do Telegram (servidor da dona, 2026-11-25).
// A cada 20 s pergunta ao site se há cartões de palpite esperando imagem, converte o SVG em PNG (resvg) e devolve
// o PNG ao site, que envia pelo Telegram. Não guarda chave do Telegram nem do banco; só LIVE_INGEST_TOKEN.
import { Resvg } from "@resvg/resvg-js";

const SITE = (process.env.SITE_URL || "https://screenshot-to-story-504.lovable.app").replace(/\/$/, "");
const TOKEN = process.env.LIVE_INGEST_TOKEN || "";
const EVERY_MS = Number(process.env.CHARTS_EVERY_MS || 20_000);
const ONCE = process.argv.includes("--once");
if (TOKEN.length < 24) { console.error("LIVE_INGEST_TOKEN ausente ou curto demais."); process.exit(1); }

const log = (...a) => console.log(new Date().toISOString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const auth = { authorization: `Bearer ${TOKEN}` };

export function render(svg) {
  const r = new Resvg(svg, { fitTo: { mode: "width", value: 1500 }, font: { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" } });
  return r.render().asPng();
}

async function tick() {
  const res = await fetch(`${SITE}/api/public/charts/next`, { headers: auth, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`next HTTP ${res.status}`);
  const { jobs = [] } = await res.json();
  for (const j of jobs) {
    const png = render(j.svg);
    const done = await fetch(`${SITE}/api/public/charts/done`, {
      method: "POST", headers: { ...auth, "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ key: j.key, png: Buffer.from(png).toString("base64") }),
    });
    const out = await done.json().catch(() => ({}));
    log(j.key, done.ok ? `enviado para ${out.sent ?? 0} chat(s)` : `erro ${done.status} ${out.reason ?? ""}`);
  }
}

log(`7x-charts ligado · ${SITE}`);
for (;;) {
  try { await tick(); } catch (e) { log("falha:", e instanceof Error ? e.message : e); }
  if (ONCE) break;
  await sleep(EVERY_MS);
}
