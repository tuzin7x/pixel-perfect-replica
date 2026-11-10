// Time until the REAL (client-rendered) signed-in page is on screen on a first load, per build.
// Written for the review of 2026-11-10: a pending component on `/_authenticated` with the router's
// default `pendingMinMs` (500 ms) kept every signed-in page back ~0,5 s on a fast connection.
//
// env: STATE  storageState of a signed-in member (scripts/e2e/login.cjs); required
//      BASES  "name=url,name=url" (default: the published site); builds are interleaved inside
//             each round, so machine drift hits all of them alike
//      PATHS  "/modelos,/meus-palpites" (default /modelos)   REPS=5   ROUNDS=3
//      KIND   nocookie (default) | cookie (also sends the access-token mirror `sb-7x-at`)
//      THROTTLE=1  Lighthouse "Slow 4G" + CPU 4x, cache disabled
// Output per round: median ms of `real` (page on screen), `fcp`, `gap` (DOMContentLoaded -> page),
// `server` (server's first screen on screen, -1 when none), `blankFrames` (frames with nothing
// after something was shown). Reads only; prints no credentials.
const fs = require("fs"); const { chromium, devices } = require("playwright");
const bases = (process.env.BASES || "site=https://screenshot-to-story-504.lovable.app").split(",").map(x => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/\/$/, "")]; });
const paths = (process.env.PATHS || "/modelos").split(","); const reps = Number(process.env.REPS || 5); const rounds = Number(process.env.ROUNDS || 3);
const kind = process.env.KIND || "nocookie";
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
(async () => {
  if (!process.env.STATE) { console.error("STATE ausente (rode scripts/e2e/login.cjs)."); process.exit(2); }
  const st = JSON.parse(fs.readFileSync(process.env.STATE, "utf8"));
  const ls = ((st.origins[0] || {}).localStorage || []).filter(x => /^sb-.*-auth-token$/.test(x.name));
  if (!ls.length) { console.error("STATE sem sessão."); process.exit(2); }
  const tok = JSON.parse(ls[0].value);
  // A session about to expire would be refreshed by every context with the same refresh token.
  if (tok.expires_at - Date.now() / 1000 < 600) { console.error("Sessão perto de vencer; renove o STATE antes de medir."); process.exit(3); }
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
  const all = {};
  for (let round = 0; round < rounds; round++) for (const path of paths) for (const [name, base] of bases) {
    const out = [];
    for (let r = 0; r < reps; r++) {
      const url = new URL(base);
      const cookies = kind === "cookie" ? [{ name: "sb-7x-at", value: tok.access_token, domain: url.hostname, path: "/", expires: Math.floor(Date.now() / 1000) + 3000, httpOnly: false, secure: url.protocol === "https:", sameSite: "Lax" }] : [];
      const ctx = await browser.newContext({ ...devices["Pixel 5"], storageState: { cookies, origins: [{ origin: url.origin, localStorage: ls }] } });
      const page = await ctx.newPage();
      if (process.env.THROTTLE === "1") {
        const cdp = await ctx.newCDPSession(page); await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
        await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      }
      await page.addInitScript(() => {
        window.__real = -1; window.__server = -1; window.__blank = 0; let had = false;
        const tick = () => {
          const shell = document.querySelector(".hud-backdrop");
          if (shell) had = true; else if (had) window.__blank++;
          if (shell && window.__server < 0 && shell.closest("[data-7x-first-paint]")) window.__server = performance.now();
          const real = [...document.querySelectorAll(".hud-backdrop")].find(e => !e.closest("[data-7x-first-paint]") && !e.closest("[hidden]"));
          if (real && window.__real < 0) window.__real = performance.now();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      try {
        await page.goto(base + path, { waitUntil: "load", timeout: 90000 });
        await page.waitForFunction(() => window.__real > 0, null, { timeout: 60000 }).catch(() => {});
        await page.waitForTimeout(800);
        out.push(await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return { at: location.pathname, server: Math.round(window.__server), real: Math.round(window.__real), blank: window.__blank, dcl: Math.round(n.domContentLoadedEventEnd), fcp: Math.round((performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || 0) }; }));
      } catch (e) { out.push({ at: "erro", server: -1, real: -1, blank: 0, dcl: 0, fcp: 0 }); }
      await ctx.close();
    }
    // `bad`: loads that ended elsewhere (e.g. /auth: the session was refused) or never showed the page.
    const row = { round: round + 1, path, build: name, kind, real: med(out.map(x => x.real)), fcp: med(out.map(x => x.fcp)), gap: med(out.map(x => x.real - x.dcl)), server: med(out.map(x => x.server)), bad: out.filter(x => x.at !== path || x.real < 0).length, blankFrames: out.reduce((n, x) => n + x.blank, 0), runs: out.map(x => x.real).join("/") };
    console.log(JSON.stringify(row));
    (all[path + " " + name] ||= []).push(row);
  }
  console.log("--- mediana das medianas das rodadas (ms): página real na tela / FCP / intervalo DCL->página");
  for (const [k, rows] of Object.entries(all)) console.log(k.padEnd(34), String(med(rows.map(r => r.real))).padStart(6), String(med(rows.map(r => r.fcp))).padStart(6), String(med(rows.map(r => r.gap))).padStart(6), " rodadas:", rows.map(r => r.real).join(", "));
  await browser.close();
})();
