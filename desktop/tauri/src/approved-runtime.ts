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
  doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/, () => BRIDGE + '</body>');
  return doc;
}
