/**
 * Logs the test account into the site with Playwright and saves the browser
 * session (storageState) for the site agents (bugs, design, performance).
 * Credentials come only from E2E_EMAIL / E2E_PASSWORD (environment settings);
 * they are never printed, logged or written to the repository.
 *
 * Usage: node scripts/e2e/login.cjs [baseUrl] [outFile]
 *   baseUrl defaults to the published site; outFile to /tmp/7x-e2e-state.json
 * Then: browser.newContext({ storageState: outFile })
 */
const { chromium } = require("playwright");

const base = (process.argv[2] ?? "https://screenshot-to-story-504.lovable.app").replace(/\/$/, "");
const out = process.argv[3] ?? "/tmp/7x-e2e-state.json";
const email = process.env.E2E_EMAIL, password = process.env.E2E_PASSWORD;
if (!email || !password) {
  console.error("E2E_EMAIL/E2E_PASSWORD ausentes nesta sessão (salve no ambiente e reinicie a sessão). Só páginas públicas podem ser testadas.");
  process.exit(2);
}
(async () => {
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/auth`, { waitUntil: "domcontentloaded" });
  await page.locator("#si-email").fill(email);
  await page.locator("#si-pass").fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/auth"), { timeout: 30_000 }),
    page.getByRole("button", { name: "Entrar", exact: true }).click(),
  ]);
  await ctx.storageState({ path: out });
  console.log(`Login ok; sessão salva em ${out} (página atual: ${new URL(page.url()).pathname})`);
} catch (e) {
  console.error("Falha no login:", e instanceof Error ? e.message.split("\n")[0] : "erro");
  process.exitCode = 1;
} finally {
  await browser.close();
}
})();
