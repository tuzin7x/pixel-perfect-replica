// Rubric v1 Desempenho: mobile (Lighthouse "Slow 4G": 150 ms RTT, 1.6 Mbps down, 750 kbps up) + CPU 4x,
// fresh context per run, median of REPS runs. Prints no credentials.
const { chromium, devices } = require("playwright");
const base = "https://screenshot-to-story-504.lovable.app";
const pages = (process.env.PAGES || "/").split(",");
const reps = Number(process.env.REPS || 3);
const state = process.env.STATE || "";
const PICK = "Palpite Qualificado por 7x";
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  for (const p of pages) {
    const runs = [];
    for (let r = 0; r < reps; r++) {
      const opts = { ...devices["Pixel 5"] };
      if (state) opts.storageState = state;
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const types = new Map(); let js = 0, css = 0, total = 0; const fn = [];
      cdp.on("Network.responseReceived", e => types.set(e.requestId, { t: e.type, u: e.response.url, s: e.response.status }));
      cdp.on("Network.loadingFinished", e => { const i = types.get(e.requestId); total += e.encodedDataLength; if (!i) return; if (i.t === "Script") js += e.encodedDataLength; if (i.t === "Stylesheet") css += e.encodedDataLength; if (i.s >= 500) fn.push(i.s + " " + i.u.slice(0, 90)); });
      await page.addInitScript((PICK) => {
        window.__lcp = 0; window.__cls = 0; window.__lts = []; window.__pick = -1;
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lts.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
        const chk = () => { if (window.__pick >= 0) return; const b = document.body; if (b && b.innerText && b.innerText.includes(PICK)) window.__pick = performance.now(); };
        new MutationObserver(chk).observe(document, { childList: true, subtree: true, characterData: true });
      }, PICK);
      try {
        await page.goto(base + p, { waitUntil: "load", timeout: 120000 });
        try { await page.waitForLoadState("networkidle", { timeout: 30000 }); } catch {}
        await page.waitForTimeout(1500);
        const m = await page.evaluate(() => {
          const n = performance.getEntriesByType("navigation")[0];
          const fcp = (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime || 0;
          let tbtAll = 0, tbtFcp = 0; for (const [s, d] of window.__lts) { tbtAll += Math.max(0, d - 50); if (s >= fcp) tbtFcp += Math.max(0, d - 50); }
          return { path: location.pathname, ttfb: Math.round(n.responseStart), fcp: Math.round(fcp), lcp: Math.round(window.__lcp), cls: +window.__cls.toFixed(3), tbt: Math.round(tbtFcp), tbtAll: Math.round(tbtAll), pick: Math.round(window.__pick) };
        });
        runs.push({ ...m, jsKB: Math.round(js / 1024), cssKB: Math.round(css / 1024), totKB: Math.round(total / 1024), e5xx: fn });
      } catch (e) { runs.push({ err: String(e).slice(0, 120) }); }
      await ctx.close();
    }
    const ok = runs.filter(x => !x.err);
    const summ = {}; for (const k of ["ttfb", "fcp", "lcp", "cls", "tbt", "tbtAll", "pick", "jsKB", "totKB"]) summ[k] = ok.length ? med(ok.map(x => x[k])) : null;
    console.log(JSON.stringify({ p, median: summ, runs }));
  }
  await browser.close();
})();
