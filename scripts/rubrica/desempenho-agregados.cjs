// Rubric v1 Desempenho criterion 5: time of the shared-cache aggregate server functions, 3 consecutive visits
// (fresh context per visit, desktop, no throttling). Hash -> name from the TanStack server-fn manifest.
const { chromium } = require("playwright");
const base = "https://screenshot-to-story-504.lovable.app";
const ids = { getModelLab: "f10de5e31300", getMarketReality: "1f949cc6008d", getBotWinrateDashboard: "72de600e5690", getBankrolls: "dd0765349b92", getPregameOpinionHistory: "aa8c47a259ec" };
const pages = (process.env.PAGES || "/modelos,/bot-winrate,/painel,/").split(",");
const visits = Number(process.env.VISITS || 3);
(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  const all = {}; const seenPages = {};
  for (const p of pages) for (let v = 0; v < visits; v++) {
    const c = await b.newContext({ storageState: "/tmp/7x-e2e-admin-state.json" });
    const pg = await c.newPage();
    pg.on("requestfinished", async r => {
      const u = r.url(); if (!u.includes("_serverFn")) return;
      for (const [n, id] of Object.entries(ids)) if (u.includes(id)) {
        const t = r.timing(); let st = 0; try { st = (await r.response()).status(); } catch {}
        (all[n] ||= []).push({ page: p, visit: v + 1, ms: Math.round(t.responseEnd), ttfb: Math.round(t.responseStart - t.requestStart), st });
      }
    });
    await pg.goto(base + p, { waitUntil: "networkidle", timeout: 90000 }).catch(() => {});
    await pg.waitForTimeout(1500);
    await c.close();
  }
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  for (const [n, rows] of Object.entries(all)) console.log(n, "p50 total=" + med(rows.map(r => r.ms)) + "ms", JSON.stringify(rows));
  for (const n of Object.keys(ids)) if (!all[n]) console.log(n, "NOT CALLED on", pages.join(","));
  await b.close();
})();
