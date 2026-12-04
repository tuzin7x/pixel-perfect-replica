import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const base = resolve(import.meta.dirname, '../../..');
const dist = resolve(base, 'desktop/tauri/dist');
const out = resolve(base, 'docs/desktop/tauri-preview');
await mkdir(out, { recursive: true });
const approved = await readFile(resolve(base,'desktop/design/app7x.html'),'utf8');
const reference = approved.replace(/<script>[\s\S]*?<\/script>/g, '');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/reference') { res.setHeader('Content-Type','text/html; charset=utf-8'); res.end(reference); return; }
  if (!/^\/[A-Za-z0-9/_.-]*$/.test(path) || path.includes('..')) { res.writeHead(404).end(); return; }
  const name = path === '/' ? '/index.html' : path;
  try { res.setHeader('Content-Type', (mime[name.split('.').at(-1)] || 'application/octet-stream') + '; charset=utf-8');
    res.end(await readFile(dist+name)); } catch { res.writeHead(404).end(); }
});
await new Promise(resolveListen => server.listen(0,'127.0.0.1',resolveListen));
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, chromiumSandbox: true });
try {
  const page = await browser.newPage({ viewport: { width:1440,height:940 }, deviceScaleFactor:1 });
  const ref = await browser.newPage({ viewport: { width:1440,height:940 }, deviceScaleFactor:1 });
  const sheet = await browser.newPage({ viewport: { width:1260,height:460 }, deviceScaleFactor:1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await Promise.all([page.goto(url), ref.goto(url+'/reference')]);
  for(const [id,label] of Object.entries({live:'Ao vivo',brain:'Cérebro',res:'Resultados',fix:'Fixers',ops:'Insiders',cfg:'Ajustes'})) {
    await page.locator('[data-v="'+id+'"]').count() > 0
      ? await page.locator('[data-v="'+id+'"]').click() : await page.getByRole('button',{name:new RegExp('^'+label)}).click();
    await ref.evaluate(tab => {
      document.querySelectorAll('.view').forEach(el => el.classList.toggle('on', el.id === 'v-'+tab));
      document.querySelectorAll('.nav').forEach(el => el.classList.toggle('on', el.dataset.v === tab));
    }, id);
    await Promise.all([page.evaluate(() => document.fonts.ready),ref.evaluate(() => document.fonts.ready)]);
    const [before,after] = await Promise.all([ref.screenshot({type:'png',animations:'disabled'}),page.screenshot({type:'png',animations:'disabled'})]);
    await sheet.setContent('<body style="margin:0;background:#0c0c11;color:#fff;font:14px sans-serif;display:flex;gap:6px"><div>HTML aprovado · estrutura original<img width="627" src="data:image/png;base64,'+before.toString('base64')+'"></div><div>Prévia React · sem sessão<img width="627" src="data:image/png;base64,'+after.toString('base64')+'"></div></body>');
    await sheet.locator('img').last().evaluate(async image => { await image.decode(); });
    await sheet.screenshot({path:resolve(out,id+'.jpg'),type:'jpeg',quality:65});
  }
  if(errors.length) throw new Error(errors.join('\n'));
  console.log('Seis telas navegadas no Edge e seis comparações estruturais gravadas.');
} finally {
  await browser.close();
  server.close();
}
