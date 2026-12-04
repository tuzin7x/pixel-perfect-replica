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
const approvedBrain = await readFile(resolve(base,'desktop/design/brain-demo.html'),'utf8');
const brainReference = approvedBrain.replace(/<script>[\s\S]*?<\/script>/g, '');
const mime = { html:'text/html', js:'text/javascript', css:'text/css', png:'image/png' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/reference') { res.setHeader('Content-Type','text/html; charset=utf-8'); res.end(reference); return; }
  if (path === '/brain-reference') { res.setHeader('Content-Type','text/html; charset=utf-8'); res.end(brainReference); return; }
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
    if (id === 'brain') await ref.goto(url+'/brain-reference');
    else {
      if (!ref.url().endsWith('/reference')) await ref.goto(url+'/reference');
      await ref.evaluate(tab => {
      document.querySelectorAll('.view').forEach(el => el.classList.toggle('on', el.id === 'v-'+tab));
      document.querySelectorAll('.nav').forEach(el => el.classList.toggle('on', el.dataset.v === tab));
      }, id);
    }
    await Promise.all([page.evaluate(() => document.fonts.ready),ref.evaluate(() => document.fonts.ready)]);
    const [before,after] = await Promise.all([ref.screenshot({type:'png',animations:'disabled'}),page.screenshot({type:'png',animations:'disabled'})]);
    await sheet.setContent('<body style="margin:0;background:#0c0c11;color:#fff;font:14px sans-serif;display:flex;gap:6px"><div>HTML aprovado · estrutura original<img width="627" src="data:image/png;base64,'+before.toString('base64')+'"></div><div>Prévia React · sem sessão<img width="627" src="data:image/png;base64,'+after.toString('base64')+'"></div></body>');
    await sheet.locator('img').last().evaluate(async image => { await image.decode(); });
    await sheet.screenshot({path:resolve(out,id+'.jpg'),type:'jpeg',quality:65});
  }
  if(errors.length) throw new Error(errors.join('\n'));
  const simulated = await browser.newPage({ viewport:{width:1440,height:940}, reducedMotion:'reduce' });
  const scenarioErrors = [];
  simulated.on('pageerror', error => scenarioErrors.push(error.message));
  await simulated.addInitScript(() => {
    window.__TAURI_INTERNALS__ = { transformCallback: () => 1, unregisterCallback: () => {}, invoke: async command => {
      if (command === 'saved_account') return 'teste@example.test';
      if (command === 'resume') return 'teste@example.test';
      if (command === 'snapshot') return {error:'',data:{markets:[{id:'pre'},{id:'live'}],mind:[
        {id:'pre',team1:'Equipe A',team2:'Equipe B',mode:'pre_match',category:'sem_valor',
         reason:'Round 12 de controle\nEconomia full buy de controle\nElo 1420\nConfronto direto da série'},
        {id:'live',team1:'Equipe C',team2:'Equipe D',mode:'live',category:'entrada_simulada',
         reason:'Telemetria · round 12\nProbabilidade 55% · compra 51¢ · EV +7.8%',
         bank_position:{mode:'live',pick:'Equipe C',odds:1.96}},
        {id:'no-market',team1:'Sem mercado A',team2:'Sem mercado B',mode:'pre_match',category:'sem_valor'},
      ]}};
      return null;
    } };
  });
  await simulated.goto(url);
  await simulated.getByRole('button',{name:'Continuar como teste@example.test'}).click();
  await simulated.locator('[data-v=brain]').click();
  async function stamp(text) {
    try {
      await simulated.locator('.brain-view .stamp.on').filter({hasText:text}).waitFor({timeout:5000});
    } catch {
      const panel = await simulated.locator('.brain-view').innerText().catch(() => '');
      throw new Error('Selo esperado: ' + text + '\n' + panel + '\n' + scenarioErrors.join('\n'));
    }
  }
  await stamp('PASSOU · Sem valor');
  if (await simulated.locator('.fd').filter({hasText:'Sem mercado A'}).count()) {
    throw new Error('Partida sem mercado apareceu no Cérebro.');
  }
  if (await simulated.getByText('Round 12 de controle').count() || await simulated.getByText('Economia full buy de controle').count()) {
    throw new Error('Telemetria ao vivo apareceu no modo pré-jogo.');
  }
  await simulated.locator('.fd').filter({hasText:'Equipe C × Equipe D'}).click();
  await stamp('PALPITOU · Equipe C @ 1.96');
  if (scenarioErrors.length) throw new Error(scenarioErrors.join('\n'));
  console.log('Seis telas navegadas, seis comparações estruturais gravadas e decisões do Cérebro testadas.');
} finally {
  await browser.close();
  server.close();
}
