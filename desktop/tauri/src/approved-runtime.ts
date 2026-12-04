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
/* Janela pequena: menu só com ícones, cards se ajustam, colunas laterais descem. */
@media (max-width:1280px){
 .app{grid-template-columns:68px 1fr}.side{padding:14px 8px}
 .brand{justify-content:center;padding:4px 0 16px}.brand>:not(.mk){display:none}
 .nav{font-size:0;justify-content:center;padding:12px 0}.nav svg{margin:0}
 .nav .bd{position:absolute;top:3px;right:6px;font-size:9px;padding:1px 5px;min-width:0}.nav .bd.n{font-size:0;width:8px;height:8px;padding:0;top:6px;right:12px}
 .sfoot{padding:8px 4px;text-align:center}.sfoot small{display:none}.sfoot b{font-size:0}
 .top{gap:10px;padding:12px 16px}.ticker{min-width:0;flex:1 1 0}.search{max-width:300px}
 .lvcards{grid-template-columns:repeat(auto-fill,minmax(175px,1fr))}
 .lvg{grid-template-columns:minmax(0,1fr) 270px}.grid{grid-template-columns:minmax(0,1fr) 290px}
 #v-brain.on{grid-template-columns:240px minmax(0,1fr) 300px}.fx{grid-template-columns:240px minmax(0,1fr) 270px}
 .rg{grid-template-columns:minmax(0,1fr) 320px}.trk{grid-template-columns:minmax(0,1fr) 150px minmax(0,1fr)}
 .ag{grid-template-columns:56px minmax(0,1fr) auto minmax(0,1fr) 140px}
}
@media (max-width:1060px){
 .lvg,.grid,.rg,.igrid{grid-template-columns:minmax(0,1fr)}
 #v-brain.on{grid-template-columns:220px minmax(0,1fr);overflow:auto}#v-brain.on>:nth-child(3){grid-column:1/-1}
 .fx{grid-template-columns:220px minmax(0,1fr)}.fx>:nth-child(3){grid-column:1/-1}
 .srcs{grid-template-columns:repeat(2,1fr)}.kp{grid-template-columns:repeat(3,minmax(0,1fr))}
 .ag{grid-template-columns:48px minmax(0,1fr) auto minmax(0,1fr)}.ag>:nth-child(5){display:none}
 .search{display:none}
}
@media (max-width:760px){
 .cards{grid-template-columns:1fr}#v-brain.on,.fx{grid-template-columns:minmax(0,1fr)}.trk{grid-template-columns:1fr}
 .lvcards{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
}
</style><script>(function(){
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
