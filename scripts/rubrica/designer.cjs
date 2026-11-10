const { chromium } = require('playwright');
const fs=require('fs');
const AXE=fs.readFileSync(process.env.AXE_JS||'node_modules/axe-core/axe.min.js','utf8');
const BASE='https://screenshot-to-story-504.lovable.app';
const W=+process.argv[2]; const OUT=(process.env.OUT_DIR||'.')+'/designer-'+W+'.json';
(async()=>{
  const browser=await chromium.launch();
  const mobile=W<500;
  const ctx=await browser.newContext({viewport:{width:W,height:mobile?780:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,locale:'pt-BR',storageState:process.env.STATE||'/tmp/7x-e2e-state.json'});
  await ctx.addInitScript(()=>{try{localStorage.setItem('7x-welcome-never-v1','1')}catch(e){}});
  const page=await ctx.newPage();
  const errors=[]; page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,140))});
  page.on('response',r=>{if(r.status()>=500)errors.push('5xx '+r.url().slice(0,120))});
  await page.goto(BASE+'/painel',{waitUntil:'domcontentloaded'}); await page.waitForLoadState('networkidle',{timeout:25000}).catch(()=>{}); await page.waitForTimeout(3000);
  const match=await page.evaluate(()=>{const a=[...document.querySelectorAll('a[href*="/partidas/"]')].map(a=>a.getAttribute('href'));return a[0]});
  const paths=['/','/painel',match,'/bot-winrate','/modelos','/auditoria'];
  const res={match};
  for(const p of paths){
    await page.goto(BASE+p,{waitUntil:'domcontentloaded'}); await page.waitForLoadState('networkidle',{timeout:25000}).catch(()=>{}); await page.waitForTimeout(3500);
    await page.addScriptTag({content:AXE});
    const axe=await page.evaluate(async()=>{const r=await axe.run(document,{exclude:[['#lovable-badge']],resultTypes:['violations']});return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,ex:v.nodes.slice(0,3).map(n=>n.target.join(' ')+' | '+(n.any[0]?.message||'').slice(0,110))}))});
    const dom=await page.evaluate((W)=>{
      const vis=el=>{const b=el.getBoundingClientRect();const s=getComputedStyle(el);return b.width>0&&b.height>0&&s.visibility!=='hidden'&&s.display!=='none'};
      const sw=document.documentElement.scrollWidth;
      const small=[];
      for(const el of document.querySelectorAll('a[href],button,[role=tab],[role=button],summary,input,select,[role=switch],[role=checkbox]')){ if(!vis(el)) continue; if(el.closest('#lovable-badge')) continue;
        // skip elements inside a horizontally scrolled container that are offscreen? keep all
        const b=el.getBoundingClientRect(); if(b.height<44||b.width<44) small.push(((el.innerText||el.getAttribute('aria-label')||el.tagName)+'').trim().replace(/\s+/g,' ').slice(0,35)+` [${Math.round(b.width)}x${Math.round(b.height)}]`);}
      const lb=!!document.querySelector('#lovable-badge, a[href*="lovable.dev"]');
      // english strings heuristic
      const txt=document.body.innerText;
      const eng=(txt.match(/\b(Loading|Error|Edit with|Dashboard|Updates|Prediction Arena|Backtest|Skip|Show more|Retry|Sign in|Log ?out|Settings|Coins|Pro Terminal|ROUNDS|Live|Bot)\b/g)||[]);
      const engCount={}; eng.forEach(e=>engCount[e]=(engCount[e]||0)+1);
      // cards
      const cards=[...document.querySelectorAll('div.group.isolate.relative')].filter(c=>c.className.includes('@container')&&vis(c));
      const cardInfo=cards.slice(0,40).map(c=>{
        const chips=[...c.querySelectorAll('span,p,a,div')].filter(e=>{if(!vis(e))return false;const cl=(e.className&&e.className.baseVal===undefined)?e.className:'';if(!/rounded/.test(cl))return false;if(!/(bg-|border)/.test(cl))return false;const fs=parseFloat(getComputedStyle(e).fontSize);if(fs>12.5)return false;const t=(e.innerText||'').trim();if(!t||t.length>70)return false;if([...e.children].some(ch=>/rounded/.test(ch.className||'')&&(ch.innerText||'').trim()))return false;const b=e.getBoundingClientRect();return b.height<40;}).map(e=>e.innerText.trim().replace(/\s+/g,' ').slice(0,30));
        // prominence
        let leaves=[...c.querySelectorAll('*')].filter(e=>vis(e)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
        const sc=leaves.map(e=>{const s=getComputedStyle(e);return {t:[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim().slice(0,25),fs:parseFloat(s.fontSize),fw:+s.fontWeight}}).sort((a,b)=>(b.fs*b.fw)-(a.fs*a.fw));
        return {chips:chips.length,chipList:chips,top:sc.slice(0,4).map(x=>`${x.t}(${x.fs}/${x.fw})`)};
      });
      return {sw,small:small.length,smallEx:small.slice(0,25),lb,engCount,cards:cardInfo};
    },W);
    res[p]={axe,...dom};
    await page.screenshot({path:__dirname+`/s${W}${(p||'').replace(/\//g,'_').slice(0,20)}.png`});
  }
  res.errors=errors.slice(0,30);
  fs.writeFileSync(OUT,JSON.stringify(res,null,1));
  await browser.close();
})();
