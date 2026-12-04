// Local-only: screenshots dev app (with dev-snapshot) vs approved mock, per tab.
import { chromium } from 'playwright-core';
const out = process.argv[2], mock = process.argv[3] || 'http://127.0.0.1:8765/app7x-mock.html';
const tabs = (process.argv[4] || 'live,brain,res,fix,ops,cfg').split(',');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const app = await b.newPage({ viewport: { width: 1600, height: 900 } });
const ref = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errs = []; app.on('pageerror', e => errs.push(e.message)); app.on('console', m => m.type()==='error' && errs.push(m.text()));
await app.goto('http://127.0.0.1:4810/'); await ref.goto(mock);
await app.waitForTimeout(4500); await ref.waitForTimeout(1500);
for (const t of tabs) {
  for (const p of [app, ref]) { await p.locator('[data-v="'+t+'"]').first().click().catch(e=>errs.push(t+': '+e.message.slice(0,80))); }
  await app.waitForTimeout(t==='brain'?6000:1500); await ref.waitForTimeout(t==='brain'?6000:800);
  await app.screenshot({ path: `${out}/${t}-app.png` }); await ref.screenshot({ path: `${out}/${t}-ref.png` });
}
console.log(errs.join('\n') || 'no errors');
await b.close();
