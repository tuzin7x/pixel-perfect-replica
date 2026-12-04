// Monta o documento final a partir do HTML aprovado (design/app7x.html, sem editar o arquivo):
// troca os marcadores e as constantes fixas do mock pelos dados reais do adaptador.
import template from '../../design/app7x.html?raw';
import type { Approved } from './approved-adapter';

const js = (v: unknown) => JSON.stringify(v ?? null).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');

function swap(doc: string, pattern: RegExp, value: string, name: string) {
  if (!pattern.test(doc)) throw new Error('design mudou: não achei ' + name);
  return doc.replace(pattern, () => value);
}

/** Script extra, rodado depois do template: contadores reais no menu e API para preservar a aba ao atualizar. */
const BRIDGE = `<script>(function(){
const C=window.__7xCounts||{live:0,upcoming:0};
const bd=document.querySelector('.nav[data-v="live"] .bd');if(bd){bd.textContent=C.live;bd.style.display=C.live?'':'none'}
window.__7x={
 state(){const v=document.querySelector('.nav.on');const lv=document.getElementById('v-live');let fx=null;try{fx=fxSel}catch(e){}
  const q=document.getElementById('lvq');return{tab:v&&v.dataset.v,room:!!(lv&&lv.classList.contains('room')),fx,q:q?q.value:'',
  busy:!!(document.activeElement&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))}},
 restore(s){if(!s)return;try{if(s.tab&&s.tab!=='live')go(s.tab)}catch(e){}
  try{if(s.fx&&FX.some(f=>f.id==s.fx)){fxSel=s.fx;fxList();fxShow()}}catch(e){}
  const q=document.getElementById('lvq');if(q&&s.q){q.value=s.q;q.dispatchEvent(new Event('input'))}}};
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="http"]');if(a){e.preventDefault();parent.postMessage({type:'7x-open',href:a.href},'*')}},true);
document.addEventListener('click',e=>{const f=e.target.closest&&e.target.closest('.fxi');if(f)parent.postMessage({type:'7x-fix',id:f.dataset.id},'*')});
})();</script>`;


/** Ajustes pedidos: campeonatos num botão de filtro (sem faixa rolando) e alfinete "sempre no topo". */
const EXTRA = `<style>
.lvbar{position:relative}
#lvtours{display:none;position:absolute;z-index:40;right:0;top:100%;margin-top:6px;width:min(560px,90vw);max-height:60vh;overflow:auto;flex-wrap:wrap;gap:8px;padding:12px;border:1px solid var(--line2);border-radius:14px;background:rgba(14,14,20,.97);box-shadow:0 18px 50px rgba(0,0,0,.6)}
#lvtours.open{display:flex}
.lvfb{display:flex;gap:8px;align-items:center;border:1px solid var(--line2);background:rgba(255,255,255,.03);color:#cfd3dd;font:600 12.5px Inter;padding:8px 13px;border-radius:11px;cursor:pointer;max-width:260px;white-space:nowrap}
.lvfb span{overflow:hidden;text-overflow:ellipsis}
.lvfb.on{border-color:rgba(63,216,255,.55);background:rgba(63,216,255,.1);color:#fff}
.lvfb svg{flex:none}
.ib.pin{cursor:pointer}.ib.pin svg{fill:none;stroke:#cfd3dd;stroke-width:1.8;width:18px;height:18px}
.ib.pin.on{border-color:rgba(255,45,85,.6);background:rgba(255,45,85,.14)}.ib.pin.on svg{stroke:#ff4d6d;fill:rgba(255,45,85,.35)}
.stream .sx{position:absolute;left:12px;right:12px;bottom:12px;display:flex;flex-wrap:wrap;gap:6px;z-index:2}.stream .sx a{font:600 11.5px Inter;color:#fff;text-decoration:none;padding:6px 10px;border-radius:9px;background:rgba(0,0,0,.65);border:1px solid rgba(255,255,255,.18)}.stream .sx a:hover{border-color:#a970ff;background:rgba(145,70,255,.35)}.stream .sx a i{font-style:normal;color:#b9a3ff;margin-right:5px;text-transform:uppercase;font-size:10px}.stream.has small{display:none}
*::-webkit-scrollbar{width:6px;height:6px}*::-webkit-scrollbar-track{background:transparent}*::-webkit-scrollbar-thumb{background:#ffffff22;border-radius:3px}*::-webkit-scrollbar-thumb:hover{background:#ffffff40}*::-webkit-scrollbar-button{display:none;height:0;width:0}*::-webkit-scrollbar-corner{background:transparent}
.bftabs{display:flex;gap:6px;padding:0 14px 10px}.bftabs button{flex:1;border:1px solid var(--line2);background:rgba(255,255,255,.03);color:#aeb3c0;font:600 11.5px Inter;padding:6px 4px;border-radius:9px;cursor:pointer;white-space:nowrap}.bftabs button b{font-weight:700;color:#fff;margin-left:4px;opacity:.7}.bftabs button.on{border-color:rgba(255,45,85,.6);background:rgba(255,45,85,.14);color:#fff}
.fd .ini{flex:none!important;border-radius:50%}
#v-fix,#v-fix *{font-family:Inter,system-ui,sans-serif!important}
#v-fix .fxs,#v-fix .ring b,#v-fix .rsn .p{font-variant-numeric:tabular-nums;font-weight:800}
#v-fix .panel{background:linear-gradient(180deg,#15171f,#0f1117);border:1px solid #ffffff12;border-radius:16px;box-shadow:0 10px 30px #0006}
#v-fix .fxi{border-radius:12px;transition:.15s;border:1px solid transparent}
#v-fix .fxi:hover{background:#ffffff08;border-color:#ffffff14}
#v-fix .fxi.on,#v-fix .fxi.sel{background:linear-gradient(90deg,#ff2d5518,transparent);border-color:#ff2d5540}
#v-fix .fxi .t{font-size:13px;font-weight:600;letter-spacing:0}
#v-fix .fxi .m{font-size:11px;color:var(--mut);letter-spacing:0}
#v-fix .fxs{border-radius:8px;font-size:12px}
#v-fix .fxf button{border-radius:999px;font:600 12px Inter}
#v-fix .fxh{background:radial-gradient(600px 200px at 85% 0,#ff2d5526,transparent),linear-gradient(180deg,#1a1c25,#13151c);border:1px solid #ffffff14;border-radius:16px;padding:20px 22px}
#v-fix .fxh .tg{font-size:11px;letter-spacing:.4px;font-weight:600;color:var(--mut)}
#v-fix .fxh .tg b{background:#ff2d551f;color:#ff6b86;border-radius:999px;padding:3px 10px;margin-right:6px;font-weight:700}
#v-fix .fxh .tn{font-size:20px;font-weight:800;letter-spacing:-.2px}
#v-fix .ring{filter:drop-shadow(0 0 14px #ff2d5533)}
#v-fix .ring small{font:700 8px Inter;letter-spacing:.3px;white-space:nowrap}
#v-fix .fxh .tg b{white-space:nowrap;display:inline-block;margin-bottom:4px}
#v-fix .fxsec{background:#ffffff05;border:1px solid #ffffff0f;border-radius:14px;padding:16px 18px;margin-top:14px}
#v-fix .fxsec h3{font-size:14px;font-weight:800;letter-spacing:0;text-transform:none}
#v-fix .sm{font-size:12px;color:var(--mut);letter-spacing:0;line-height:1.5}
#v-fix .rsn{background:#ffffff06;border:1px solid #ffffff10;border-radius:12px;padding:12px;margin-top:8px}
#v-fix .rsn .p{background:linear-gradient(180deg,#ff2d55,#c81e40);color:#fff;border-radius:8px;padding:4px 8px;font-size:12px;box-shadow:0 4px 12px #ff2d5540}
#v-fix .rsn .rk{font-size:10px;font-weight:700;letter-spacing:.6px;color:#ff8aa0}
#v-fix .tl .w,#v-fix .bm .v,#v-fix .bm .h{font-size:12px;letter-spacing:0}
#v-fix .msp{border-radius:999px;overflow:hidden}
#v-fix .stp{border-radius:12px;background:#ffffff05;border:1px solid #ffffff0d;padding:10px 12px;margin-top:8px}
#v-fix .ew{border-radius:10px;background:#ffffff06;margin-top:6px;padding:8px 10px}
#v-fix .ew .r,#v-fix .ew .s{font-size:12px;letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
*{scrollbar-width:thin;scrollbar-color:#ffffff22 transparent}
#v-fix .fxh>div:first-child{flex:1;min-width:0}
#v-fix .fxh .tg{display:flex;flex-wrap:wrap;align-items:center;gap:6px;line-height:1.4}
#v-fix .fxh .tg b{margin:0!important}
#v-fix .ring{position:relative;width:96px!important;height:96px!important}
#v-fix .ring small{bottom:26px}
#v-fix .rkf{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 10px}
#v-fix .rkf button{background:#ffffff08;border:1px solid #ffffff14;color:var(--mut);border-radius:999px;padding:5px 11px;font:600 11.5px Inter;cursor:pointer;white-space:nowrap}
#v-fix .rkf button.on{background:#ff2d55;border-color:#ff2d55;color:#fff;box-shadow:0 4px 12px #ff2d5540}
#v-fix .rkh{display:flex;align-items:center;gap:8px;margin:10px 14px 6px;font:800 12px Inter}
#v-fix .rkh i{width:8px;height:8px;border-radius:50%;background:#5aa2ff}#v-fix .rkh.A i{background:#ff7a45}
#v-fix .rkh small{margin-left:auto;color:var(--mut);font-weight:600}
#v-fix .rki{display:flex;align-items:center;gap:10px;margin:0 14px 5px;padding:8px 10px;border-radius:10px;background:#ffffff06;border:1px solid #ffffff0d;font:12px Inter}
#v-fix .rki b{width:22px;height:22px;flex:none;border-radius:7px;display:grid;place-items:center;background:#ffffff10;font:800 11px Inter}
#v-fix .rki:nth-of-type(1) b{background:linear-gradient(180deg,#ffd76a,#c99a1e);color:#1a1300}
#v-fix .rki .w{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
#v-fix .rki .u{font-weight:800;font-variant-numeric:tabular-nums}
#v-fix .rkn{margin:0 14px 8px;color:var(--mut);font:12px Inter}
.bfempty{padding:22px 16px;color:var(--mut);font:12px Inter;text-align:center}
</style><script>
/* Fixers: rank 1-10 de carteiras por lado e por mercado */
try{(function(){const mk={};const old=fxShow;
 const draw=()=>{const x=FX.find(f=>f.id==fxSel);if(!x||!x.mtop||!x.mtop.length)return;
  const hs=[...fxr.querySelectorAll('.ph')].find(h=>h.textContent.trim().startsWith('Maiores carteiras'));
  if(hs){let n=hs;while(n){const nx=n.nextSibling;n.remove();n=nx}}
  const seen={},labs=x.mtop.map(m=>{seen[m.label]=(seen[m.label]||0)+1;return seen[m.label]>1?m.label+' ('+seen[m.label]+')':m.label});
  let i=mk[x.id]??0;if(i>=x.mtop.length)i=0;const m=x.mtop[i];
  const side=s=>{const nm=s.side=='A'?x.a:s.side=='B'?x.b:s.name,tot=s.top.reduce((a,h)=>a+h.usd,0);
   return \`<div class="rkh \${s.side}"><i></i>\${nm}<small>\${us(tot)}</small></div>\`+(s.top.length?s.top.map((h,k)=>\`<div class="rki"><b>\${k+1}</b><span class="w">\${wl(h.wallet)}</span><span class="u \${s.side=='A'?'ca':'cb'}">\${us(h.usd)}</span></div>\`).join(''):'<div class="rkn">ninguém segura este lado</div>')};
  const box=document.createElement('div');
  box.innerHTML=\`<div class="ph" style="margin-top:8px">Maiores carteiras · top 10</div><div class="sm">\${x.wc} no jogo · posição atual em cada mercado</div><div class="rkf">\${labs.map((l,k)=>\`<button data-k="\${k}" class="\${k==i?'on':''}">\${l}</button>\`).join('')}</div>\`+m.sides.map(side).join('');
  box.querySelectorAll('.rkf button').forEach(b=>b.onclick=()=>{mk[x.id]=+b.dataset.k;draw()});
  fxr.append(...box.childNodes)};
 fxShow=function(){old.apply(this,arguments);draw()};fxShow();})()}catch(e){console.error(e)}
(function(){
/* Janela pequena: a tela inteira encolhe proporcionalmente (mesmo layout, tudo visível). */
const BASE=1440;function fit(){const z=Math.max(.5,Math.min(1,innerWidth/BASE));document.documentElement.style.zoom=z;const ap=document.querySelector('.app');if(ap)ap.style.height=(innerHeight/z)+'px'}
addEventListener('resize',fit);fit();
/* Cérebro: quando houve ENTRADA, os passos refletem a análise da entrada (não a de outro modo da mesma partida). */
try{if(typeof buildST==='function'){const b0=buildST;buildST=function(a,b,ds){const s=b0(a,b,ds);if(s&&s.ent){const e=ds.find(r=>r.category=='entrada_simulada');const s2=b0(a,b,ds.filter(r=>r.mode==e.mode));s2.steps.forEach((st,i)=>{if(st.st=='bad'&&!(st.k=='ev'&&s.ev!=null&&s.ev<=0))st.st='ok'});return s2}return s}}}catch(e){}
/* Cérebro: filtro Ao vivo / Pré-jogo / Fix com dados reais do bot (modo da decisão + quadro do Fix). */
try{if(typeof NAME!=='undefined'){NAME.fora_da_fase='Fora da fase';const fn=document.getElementById('fun');if(fn&&typeof GL!=='undefined'&&GL.length)fn.innerHTML=GL.map(([c,n])=>\`<div class="fr"><div>\${NAME[c]||c}<div class="bar"><i style="width:\${Math.max(3,Math.sqrt(n/GMAX)*100)}%;background:\${COL[c]||'#8b90a0'};box-shadow:0 0 8px \${COL[c]||'#8b90a0'}"></i></div></div><b>\${n.toLocaleString('pt-BR')}</b></div>\`).join('')}}catch(e){}
try{const fd=document.getElementById('feed');if(fd&&typeof GAMES!=='undefined'){
 const FK=new Set((typeof FX!=='undefined'?FX:[]).filter(x=>x.st!=='finished').map(x=>pk2(x.a,x.b)));
 const modeOf=(g,m)=>decsFor(g.a,g.b).filter(r=>r.mode==m);
 const T={all:{l:'Todas',f:()=>true},live:{l:'Ao vivo',m:'live',f:g=>g.s=='live'},pre:{l:'Pré-jogo',m:'pre_match',f:g=>g.s!='live'&&g.s!='ended'},fix:{l:'Fix',m:'fix',f:g=>FK.has(pk2(g.a,g.b))||modeOf(g,'fix').length>0}};
 const ALL=GAMES;let cur='all';
 const tabs=document.createElement('div');tabs.className='bftabs';fd.parentNode.insertBefore(tabs,fd);
 const draw=()=>{tabs.innerHTML=Object.entries(T).map(([k,t])=>\`<button data-k="\${k}" class="\${k==cur?'on':''}">\${t.l}<b>\${(k=='all'?GAMES:ALL).filter(t.f).length}</b></button>\`).join('');
  tabs.querySelectorAll('button').forEach(b=>b.onclick=()=>{cur=b.dataset.k;draw()});
  const t=T[cur];let html;
  if(cur=='all'){const lv=GAMES.filter(g=>g.s=='live'),up=GAMES.filter(g=>g.s!='live');html=\`<div class="fg lv">● AO VIVO</div>\${lv.map(row).join('')}<div class="fg">PRÓXIMAS</div>\${up.map(row).join('')}\`}
  else{const L=(cur=='fix'?ALL:GAMES).filter(t.f);html=L.length?L.map(row).join(''):\`<div class="bfempty">Nenhuma partida \${t.l.toLowerCase()} no bot agora</div>\`}
  fd.innerHTML=html;fd.querySelectorAll('.fd').forEach(f=>{f.classList.toggle('sel',f.dataset.k==selK);f.onclick=()=>{const w=t.m?decsFor(f.dataset.a,f.dataset.b).find(r=>r.mode==t.m):undefined;showMatch(f.dataset.a,f.dataset.b,w)}})};
 draw();}}catch(e){}
const bar=document.querySelector('.lvbar'),tl=document.getElementById('lvtours');
if(bar&&tl){bar.appendChild(tl);
 const b=document.createElement('button');b.className='lvfb';b.type='button';
 b.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg><span>Campeonatos</span>';
 bar.insertBefore(b,tl);
 const sync=()=>{const on=tl.querySelector('button.on');const all=!on||!on.dataset.t;b.classList.toggle('on',!all);b.querySelector('span').textContent=all?'Todos os campeonatos':(on.title||on.textContent)};
 new MutationObserver(sync).observe(tl,{childList:true,subtree:true,attributes:true});sync();
 b.onclick=e=>{e.stopPropagation();tl.classList.toggle('open')};
 tl.addEventListener('click',e=>{if(e.target.closest('button'))setTimeout(()=>tl.classList.remove('open'),0)});
 document.addEventListener('click',e=>{if(!tl.contains(e.target)&&e.target!==b)tl.classList.remove('open')});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')tl.classList.remove('open')});}
const bell=[...document.querySelectorAll('.top .ib')].pop();
if(bell){const p=document.createElement('div');p.className='ib pin';p.title='Fixar no topo (fica por cima de qualquer janela)';
 p.innerHTML='<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/></svg>';
 bell.parentNode.insertBefore(p,bell);
 p.onclick=()=>parent.postMessage({type:'7x-pin',on:!p.classList.contains('on')},'*');
 addEventListener('message',e=>{if(e.data&&e.data.type==='7x-pinned'){p.classList.toggle('on',!!e.data.on);p.title=e.data.on?'Fixado no topo · clique para soltar':'Fixar no topo (fica por cima de qualquer janela)'}});}
const open0=window.openRoom;
if(open0){window.openRoom=(a,b)=>{const ok=open0(a,b);if(ok)setTimeout(()=>fillStream(a,b),0);return ok};
 function fillStream(a,b){const r=ROOM.R.find(x=>(x.a==a&&x.b==b)||(x.a==b&&x.b==a)),el=document.querySelector('#lvroom .stream');if(!r||!el)return;
  const S=(r.streams||[]).slice(0,8);const pl=el.querySelector('.pl');
  if(!S.length){const sm=el.querySelector('small');if(sm)sm.textContent='Nenhuma transmissão encontrada para esta partida ainda';return}
  el.classList.add('has');const box=document.createElement('div');box.className='sx';
  S.forEach(s=>{const x=document.createElement('a');x.href=s.url;x.innerHTML='<i></i>';x.querySelector('i').textContent=s.platform;x.appendChild(document.createTextNode(s.name||s.platform));box.appendChild(x)});
  el.appendChild(box);el.style.cursor='pointer';if(pl)pl.onclick=()=>parent.postMessage({type:'7x-open',href:S[0].url},'*')}
 new MutationObserver(()=>{const lv=document.getElementById('v-live'),h=document.querySelector('#lvroom .rhd');if(lv&&lv.classList.contains('room')&&h&&!document.querySelector('#lvroom .stream .sx')){const t=h.querySelectorAll('.t');if(t.length==2){const a=t[0].textContent.replace(/#[0-9]+/,'').trim(),b=t[1].textContent.replace(/#[0-9]+/,'').trim();const r=ROOM.R.find(x=>(x.a==a&&x.b==b)||(x.a==b&&x.b==a));if(r)fillStream(r.a,r.b)}}}).observe(document.getElementById('lvroom')||document.body,{childList:true});}
})();</script>`;

export function buildDocument(d: Approved) {
  let doc = template;
  doc = swap(doc, /\/\*LOGOS\*\/\{\}/, js(d.L), 'LOGOS');
  doc = swap(doc, /\/\*MIND\*\/\{\}/, js(d.MIND), 'MIND');
  doc = swap(doc, /\/\*LIVE\*\/\{\}/, js(d.LIVE), 'LIVE');
  doc = swap(doc, /\/\*ROOM\*\/\{\}/, js(d.ROOM), 'ROOM');
  doc = swap(doc, /\/\*FIX\*\/\[\]/, js(d.FIX), 'FIX');
  doc = swap(doc, /^const KEY=\{.*\};$/m, 'const KEY=' + js(d.KEY) + ';', 'KEY');
  doc = swap(doc, /const RES=\[[\s\S]*?\]\.map\(r=>/, 'const RES=' + js(d.RES) + '.map(r=>', 'RES');
  doc = swap(doc, /^const OPEN=\[.*\];$/m, 'const OPEN=' + js(d.OPEN) + ';', 'OPEN');
  doc = swap(doc, /const BOT0=Date\.parse\('[^']*'\)/, 'const BOT0=' + (d.BOT0 ? `Date.parse(${js(d.BOT0)})` : 'Date.now()'), 'BOT0');
  doc = swap(doc, /^const ELITE0=\[.*\];$/m, 'const ELITE0=' + js(d.ELITE) + ';', 'ELITE0');
  doc = swap(doc, /^const SUG0=\[.*\];$/m, 'const SUG0=' + js(d.SUG) + ';', 'SUG0');
  doc = swap(doc, /const WF=\[[^\]]*\]/, 'const WF=' + js(d.WF), 'WF');
  doc = swap(doc, /const GAMES=\[\[[\s\S]*?\]\](?=[.;])/, 'const GAMES=' + js(d.GAMES.length ? d.GAMES : []), 'GAMES');
  // Contadores reais + ponte para o app (antes do primeiro <script> e no fim do body).
  doc = doc.replace('<script>', () => `<script>window.__7xCounts=${js(d.counts)};</script><script>`);
  doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/, () => BRIDGE + EXTRA + '</body>');
  return doc;
}
