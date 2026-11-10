// Caçador de Bugs, critério 5: 0 erros de console e 0 respostas 5xx no passeio logado por
// landing, Painel, partida, Bot WinRate, /modelos, /auditoria e Admin. Só lê o site.
// uso: NODE_PATH=<playwright> STATE=<estado de login de admin> node scripts/rubrica/passeio.cjs
const { chromium } = require("playwright");
const BASE = process.env.BASE || "https://screenshot-to-story-504.lovable.app";
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ storageState: process.env.STATE || "/tmp/7x-e2e-admin-state.json", locale: "pt-BR" });
  await ctx.addInitScript(() => { try { localStorage.setItem("7x-welcome-never-v1", "1"); } catch {} });
  const page = await ctx.newPage();
  let current = "";
  const found = {};
  const note = (kind, text) => { (found[current] = found[current] || []).push(kind + ": " + text.slice(0, 160)); };
  page.on("console", (m) => { if (m.type() === "error") note("console", m.text()); });
  page.on("pageerror", (e) => note("pageerror", String(e)));
  page.on("response", (r) => { if (r.status() >= 500) note("5xx", r.status() + " " + r.url().replace(BASE, "").slice(0, 110)); });
  const visit = async (path) => {
    current = path;
    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(3000);
  };
  await visit("/painel");
  const match = await page.evaluate(() => [...document.querySelectorAll('a[href*="/partidas/"]')].map((a) => a.getAttribute("href"))[0]);
  for (const p of ["/", match, "/bot-winrate", "/modelos", "/auditoria", "/admin"].filter(Boolean)) await visit(p);
  // The visit must wait for an in-flight live refresh, or closing the tab would cancel it.
  await page.waitForTimeout(4000);
  const pages = ["/painel", "/", match, "/bot-winrate", "/modelos", "/auditoria", "/admin"].filter(Boolean);
  let total = 0;
  for (const p of pages) { const f = found[p] || []; total += f.length; console.log(p, "->", f.length ? f.join(" | ") : "limpo"); }
  console.log(total === 0 ? "RESULTADO: passa (0 erros de console, 0 respostas 5xx)" : "RESULTADO: reprova (" + total + " ocorrências)");
  await browser.close();
})().catch((e) => { console.log("ERR", String(e).slice(0, 200)); process.exit(1); });
