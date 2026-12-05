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
if(typeof go==='function'){const _go=go;go=function(v){_go.apply(this,arguments);parent.postMessage({type:'7x-tab',tab:v},'*')}}
addEventListener('message',e=>{
 if(e.data&&e.data.type==='7x-conn'){const b=document.querySelector('.sfoot b');if(b)b.innerHTML='<span class="pulse"></span>'+(e.data.connected?'Tempo real conectado':'Consulta automática à VPS')}
 if(e.data&&e.data.type==='7x-fix-live'&&Array.isArray(e.data.FIX)&&typeof FX!=='undefined'){
  try{const sc=fxc?fxc.scrollTop:0;const sr=fxr?fxr.scrollTop:0;FX.splice(0,FX.length,...e.data.FIX);if(typeof fxList==='function')fxList();if(typeof fxShow==='function')fxShow();if(fxc)fxc.scrollTop=sc;if(fxr)fxr.scrollTop=sr}catch(_){}
 }
 if(e.data&&e.data.type==='7x-hydrate'&&e.data.model){
  const d=e.data.model;
  try{
   if(d.L&&typeof L!=='undefined')Object.assign(L,d.L);
   if(d.KEY&&typeof KEY!=='undefined')Object.assign(KEY,d.KEY);
   if(d.counts){window.__7xCounts=d.counts;const b=document.querySelector('.nav[data-v="live"] .bd');if(b){b.textContent=d.counts.live;b.style.display=d.counts.live?'':'none'}}
   if(d.SUGAT!==undefined)window.__7xSugAt=d.SUGAT;
   if(d.NOTES)window.__7xNotes=d.NOTES;
   if(d.LIVE&&typeof LVD!=='undefined'){
    LVD.M=d.LIVE.M||[];LVD.R=d.LIVE.R||{};LVD.C=d.LIVE.C||[];LVD.L=d.LIVE.L||{};LVD.now=d.LIVE.now||LVD.now;
    const lvEl=document.getElementById('v-live');
    const _lvSig=JSON.stringify([LVD.M,LVD.C]);
    if(_lvSig!==window.__7xLastLvSig&&lvEl&&!lvEl.classList.contains('room')&&typeof window.__7xRenderLive==='function'){
     window.__7xLastLvSig=_lvSig;
     const uEl=document.getElementById('lvup'),fEl=document.getElementById('lvfin');
     const uSc=uEl?uEl.scrollTop:0,fSc=fEl?fEl.scrollTop:0;
     window.__7xRenderLive();
     if(uEl)uEl.scrollTop=uSc;if(fEl)fEl.scrollTop=fSc;
    }
   }
   if(d.ROOM&&Array.isArray(d.ROOM.R)){
    window.dispatchEvent(new MessageEvent('message',{data:{type:'7x-room',R:d.ROOM.R,C:(d.LIVE&&d.LIVE.C)||[]}}));
   }
   if(window.__7xDown) return;
   if(Array.isArray(d.FIX)&&typeof FX!=='undefined'){
    const _fxSig=JSON.stringify(d.FIX);
    if(_fxSig!==window.__7xLastFixSig){
     window.__7xLastFixSig=_fxSig;
     const sc=typeof fxc!=='undefined'&&fxc?fxc.scrollTop:0,sr=typeof fxr!=='undefined'&&fxr?fxr.scrollTop:0;
     FX.splice(0,FX.length,...d.FIX);
     if(typeof fxList==='function'&&document.getElementById('v-fix')?.classList.contains('on'))fxList();
     if(typeof fxShow==='function'&&document.getElementById('v-fix')?.classList.contains('on'))fxShow();
     if(typeof fxc!=='undefined'&&fxc)fxc.scrollTop=sc;if(typeof fxr!=='undefined'&&fxr)fxr.scrollTop=sr;
    }
   }
   if(Array.isArray(d.RES)&&Array.isArray(d.OPEN)&&typeof RES!=='undefined'&&typeof OPEN!=='undefined'){
    const _rSig=JSON.stringify([d.RES,d.OPEN]);
    if(_rSig!==window.__7xLastResSig){
     window.__7xLastResSig=_rSig;
     RES.splice(0,RES.length,...d.RES.map(r=>({...r,T:Date.parse(r.t)})));
     OPEN.splice(0,OPEN.length,...d.OPEN);
     if(typeof window.__7xPaintRes==='function'&&document.getElementById('v-res')?.classList.contains('on'))window.__7xPaintRes();
     if(typeof drawRes==='function'&&document.getElementById('v-res')?.classList.contains('on'))drawRes();
    }
   }
   if(Array.isArray(d.ELITE)&&typeof ELITE0!=='undefined')ELITE0.splice(0,ELITE0.length,...d.ELITE);
   if(Array.isArray(d.SUG)&&typeof SUG0!=='undefined')SUG0.splice(0,SUG0.length,...d.SUG);
   if(Array.isArray(d.WF)&&typeof WF!=='undefined')WF.splice(0,WF.length,...d.WF);
   const _insSig=JSON.stringify([d.ELITE,d.SUG]);
   if(_insSig!==window.__7xLastInsSig&&typeof drawIns==='function'&&document.getElementById('v-ops')?.classList.contains('on')){
    window.__7xLastInsSig=_insSig;drawIns();
   }
   if(d.MIND&&typeof MIND!=='undefined'){
    const _mSig=JSON.stringify([d.MIND,d.GAMES]);
    if(_mSig!==window.__7xLastMindSig){
     window.__7xLastMindSig=_mSig;
     MIND.gates=d.MIND.gates||[];MIND.recent=d.MIND.recent||[];MIND.hist=d.MIND.hist||[];
     if(typeof DEC!=='undefined'){
      const sk=new Set(),nd=[];
      MIND.recent.forEach(r=>{const k=r.category+r.mode+r.t1+r.t2;if(!sk.has(k)){sk.add(k);nd.push(r)}});
      DEC.splice(0,DEC.length,...nd);
     }
     if(typeof GAMES!=='undefined'&&Array.isArray(d.GAMES)){
      GAMES.splice(0,GAMES.length,...d.GAMES.map(g=>({s:g[0],h:g[1],a:g[2],b:g[3],ev:g[4]})));
     }
     if(typeof window.__7xDrawBrain==='function'&&document.getElementById('v-brain')?.classList.contains('on'))window.__7xDrawBrain();
    }
   }
   window.dispatchEvent(new CustomEvent('7x-hydrated'));
  }catch(err){console.error('7x-hydrate',err)}
 }
});
window.__7x={
 state(){const v=document.querySelector('.nav.on');const av=document.querySelector('.view.on');const lv=document.getElementById('v-live');let fx=null;try{fx=fxSel}catch(e){}
  const q=document.getElementById('lvq');const bt=document.querySelector('.bftabs button.on');
  return{tab:v&&v.dataset.v,room:!!(lv&&lv.classList.contains('room')),fx,q:q?q.value:'',scroll:av?av.scrollTop:0,bftab:bt&&bt.dataset.k||'',
  busy:(()=>{const a=document.activeElement;return !!(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&(a.value||'').trim()&&Date.now()-(window.__7xKey||0)<8000)})()}},
 restore(s){if(!s)return;try{if(s.tab&&s.tab!=='live')go(s.tab)}catch(e){}
  try{if(s.fx&&FX.some(f=>f.id==s.fx)){fxSel=s.fx;fxList();fxShow()}}catch(e){}
  const q=document.getElementById('lvq');if(q&&s.q){q.value=s.q;q.dispatchEvent(new Event('input'))}
  if(s.bftab){const b=document.querySelector('.bftabs button[data-k="'+s.bftab+'"]');if(b)b.click()}
  if(s.scroll){const av=document.querySelector('.view.on');if(av)av.scrollTop=s.scroll}}};
document.addEventListener('keydown',()=>{window.__7xKey=Date.now()},true);
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="http"]');if(a){e.preventDefault();parent.postMessage({type:'7x-open',href:a.href},'*')}},true);
document.addEventListener('click',e=>{const f=e.target.closest&&e.target.closest('.fxi');if(f)parent.postMessage({type:'7x-fix',id:f.dataset.id},'*')});
})();</script>`;


/** Ajustes pedidos: campeonatos num botão de filtro (sem faixa rolando) e alfinete "sempre no topo". */
const EXTRA = `<style>
.sfoot small,.top .me{display:none!important}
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

#v-ops .iw .crown{filter:drop-shadow(0 0 6px #ffd76a88)}
#v-ops .ie .av{box-shadow:0 0 0 2px #ffd76a55}
#v-ops .sghd{display:flex;align-items:center;gap:8px;padding:10px 18px;color:var(--mut);font:12px Inter;border-top:1px solid var(--line)}#v-ops .sghd b{color:#ffd76a}
#v-ops .sg.hot{background:linear-gradient(90deg,rgba(255,215,106,.10),rgba(255,45,85,.06) 60%,transparent);box-shadow:inset 3px 0 0 #ffd76a}
#v-ops .sg.hot .sim{color:#ffd76a;text-shadow:0 0 12px #ffd76a66}
#v-ops .hb{font:800 10px Inter;letter-spacing:.06em;color:#1a1300;background:linear-gradient(180deg,#ffd76a,#e0a92a);padding:2px 7px;border-radius:999px;margin-left:4px}
#v-ops .rs{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}#v-ops .rs span{font:11px Inter;color:var(--mut);background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:3px 8px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#v-ops .rs b{color:#fff;margin-right:5px;font-weight:700}
#v-ops .sbar{width:100%;max-width:260px}
#v-fix .ring{border-radius:50%;background:radial-gradient(circle,color-mix(in srgb,var(--rc,#ff2d55) 18%,transparent) 0,transparent 68%)}
#v-fix .ring svg circle+circle{filter:drop-shadow(0 0 6px var(--rc,#ff2d55));transition:stroke-dasharray .9s ease}
#v-fix .ring b{font-family:Inter!important;font-weight:900!important;letter-spacing:-.02em}
#v-fix .ring.lv::after{content:'';position:absolute;inset:-4px;border-radius:50%;border:2px solid var(--rc,#ff2d55);opacity:.5;animation:rpulse 1.8s ease-out infinite}
@keyframes rpulse{0%{transform:scale(.92);opacity:.6}100%{transform:scale(1.12);opacity:0}}
#bhist{margin-top:12px;max-height:320px;overflow:auto;border-top:1px solid var(--line);padding-top:8px}
#bhist .bhh{display:flex;align-items:center;gap:8px;color:var(--mut);font:12px Inter;margin:4px 0 8px}
#bhist .bh{display:flex;gap:12px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04);font:12px Inter}
#bhist .bh .t{flex:none;width:66px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums}#bhist .bh .t small{display:block;color:var(--mut);font-weight:400;font-size:10.5px}
#bhist .bh p{margin:3px 0 0;color:#c9ccd6;line-height:1.4}
#pick .bt{font:700 10.5px Inter;color:var(--mut);margin-right:6px;font-variant-numeric:tabular-nums}
#fxr .fxt{font-variant-numeric:tabular-nums}#fxr .fxt b{color:#fff;font-weight:700}#fxr .fxt em{font-style:normal;color:var(--gr);margin-left:4px}@keyframes fxpop{0%{transform:scale(.92);background:rgba(63,216,255,.25)}60%{transform:scale(1.03)}100%{transform:none}}#fxr .fxpop{animation:fxpop .6s ease-out}#lvroom .pn .ni,#lvroom .pn .ini{display:inline-flex;align-items:center;justify-content:center;font:800 11px Inter;color:#fff;background:linear-gradient(135deg,#2a3142,#171b25);text-transform:uppercase}#lvroom .pn img{object-fit:cover}#lvroom tr.dead .pn img,#lvroom tr.dead .pn .ni{filter:grayscale(1);opacity:.35}#lvroom tr.dead td{opacity:.55}#lvroom .stream iframe.lvp{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:inherit;z-index:5}#ntp{position:fixed;top:70px;right:80px;width:340px;max-height:60vh;overflow:auto;background:#12151c;border:1px solid #262c38;border-radius:12px;box-shadow:0 12px 40px #000a;z-index:99;padding:6px;font:13px Inter}#ntp .n{padding:10px;border-radius:8px}#ntp .n:hover{background:#1a1f29}#ntp .n b{display:block;color:#fff}#ntp .n p{margin:3px 0;color:#aab}#ntp .n small{color:#667}#ntp .e{padding:18px;color:#889;text-align:center}#lvpw{position:fixed;z-index:60;border-radius:14px;overflow:hidden;background:#000;display:none}#lvpw iframe{width:100%;height:100%;border:0;display:block}#lvpw button{position:absolute;top:8px;right:8px;width:28px;height:28px;border-radius:8px;border:0;background:#000b;color:#fff;cursor:pointer;font:700 13px Inter}</style><script>
/* Fixers: rank 1-10 de carteiras por lado e por mercado (seletor de time lado a lado, largura cheia e 100% clicável) */
try{(function(){const mk={},sdSel={};const old=fxShow;
 const draw=()=>{const x=FX.find(f=>f.id==fxSel);if(!x||!x.mtop||!x.mtop.length)return;
  const hs=[...fxr.querySelectorAll('.ph')].find(h=>h.textContent.trim().startsWith('Maiores carteiras'));
  if(hs){let n=hs;while(n){const nx=n.nextSibling;n.remove();n=nx}}
  const seen={},labs=x.mtop.map(m=>{seen[m.label]=(seen[m.label]||0)+1;return seen[m.label]>1?m.label+' ('+seen[m.label]+')':m.label});
  let i=mk[x.id]??0;if(i>=x.mtop.length)i=0;const m=x.mtop[i];
  const sKey=x.id+':'+i;let si=sdSel[sKey]??0;if(si>=m.sides.length)si=0;
  const escF=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tabsHtml=m.sides.map((s,idx)=>{const nm=escF(s.side=='A'?x.a:s.side=='B'?x.b:s.name),tot=s.top.reduce((a,h)=>a+h.usd,0);
   return \`<button type="button" class="rksb \${idx===si?'on':''} \${escF(s.side)}" data-s="\${idx}"><i></i><span class="rksn">\${nm}</span><b>\${us(tot)}</b></button>\`}).join('');
  const curSide=m.sides[si]||m.sides[0];
  const rowsHtml=curSide&&curSide.top.length?curSide.top.slice(0,10).map((h,k)=>\`<div class="rki"><b>\${k+1}</b><a class="w wl" href="https://polymarket.com/profile/\${escF(h.wallet)}" target="_blank" rel="noopener">\${escF(wsh(h.wallet))} ↗</a><span class="u \${curSide.side=='A'?'ca':'cb'}">\${us(h.usd)}</span></div>\`).join(''):'<div class="rkn">ninguém segura este lado</div>';
  const box=document.createElement('div');
  box.innerHTML=\`<div class="ph" style="margin-top:8px">Maiores carteiras · top 10</div><div class="sm">\${x.wc} no jogo · clique no time para alternar sem scroll</div><div class="rkf">\${labs.map((l,k)=>\`<button data-k="\${k}" class="\${k==i?'on':''}">\${escF(l)}</button>\`).join('')}</div><div class="rkside-tabs">\${tabsHtml}</div><div class="rklist">\${rowsHtml}</div>\`;
  box.querySelectorAll('.rkf button').forEach(b=>b.onclick=()=>{mk[x.id]=+b.dataset.k;draw()});
  box.querySelectorAll('.rksb').forEach(b=>b.onclick=()=>{sdSel[sKey]=+b.dataset.s;draw()});
  fxr.append(...box.childNodes)};
 fxShow=function(){old.apply(this,arguments);draw()};fxShow();})()}catch(e){console.error(e)}
/* Insiders: elite com coroa, sugestoes >=65% com motivos, >=80% no topo com destaque, tudo ao vivo */
try{(function(){
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pc=v=>v==null?'—':Math.round(v*100)+'%',ud=v=>'US$ '+Math.round(v||0).toLocaleString('pt-BR');
const ago=t=>{const T=Date.parse(t||'');if(!T)return'—';const m=Math.round((Date.now()-T)/6e4);return m<1?'agora':m<60?'há '+m+' min':m<1440?'há '+Math.floor(m/60)+' h':'há '+Math.floor(m/1440)+' d'};
const nm=n=>/^0x/i.test(n||'')?'Carteira anônima':n;
const why=s=>{const r=[];if(s.vs>=60)r.push(['💰 Volume parecido','aposta média '+ud(s.avg)+' × '+ud(s.eavg)+' da elite',s.vs]);
 if(s.ws!=null&&s.ws>=60)r.push(['🎯 Winrate parecido',pc(s.wr)+' × '+pc(s.ewr)+' da elite',s.ws]);
 if(s.ts>=40)r.push(['🏆 Mesmos campeonatos',s.tours||'',s.ts]);
 if(s.shared>0)r.push(['🔁 '+s.shared+' mercado'+(s.shared>1?'s':'')+' igua'+(s.shared>1?'is':'l'),'apostou nos mesmos mercados que a elite',100]);return r};
const av=(a,l)=>'<div class="av" style="background:linear-gradient(135deg,hsl('+hue(a)+','+l+'%,55%),hsl('+((hue(a)+70)%360)+','+l+'%,32%))"></div>';
drawIns=function(){const sv=new Set(ELITE0.map(w=>w.a));ist.add=ist.add.filter(w=>!sv.has(w.a)||w.fresh);ist.add.forEach(w=>{if(!sv.has(w.a)&&!w.sent){w.sent=1;parent.postMessage({type:'7x-elite',op:'add',a:w.a,n:w.n,src:w.src||'manual'},'*')}});const E=[...ELITE0,...ist.add.filter(w=>!sv.has(w.a))];ecount.textContent=E.length+' monitoradas';
 elist.innerHTML=E.map(w=>'<div class="iw ie'+(w.fresh?' ins-new':'')+'">'+av(w.a,80)+'<div style="min-width:0;flex:1"><b><span class="crown">👑</span> '+esc(/^0x/.test(w.n)?'Carteira anônima':w.n)+'</b><br><code>'+sh(w.a)+'</code><div class="m">'+(w.src&&w.n7===undefined?(w.src=='bot'?'sugerida pelo bot · salvando…':'adicionada manualmente · salvando…'):(w.src?(w.src=='bot'?'sugerida pelo bot · ':'adicionada manualmente · '):'')+'7 dias: <b>'+ud(w.vol7||0)+'</b> em '+(w.n7||0)+' compras'+((w.days7||[]).length?' · dias '+w.days7.join(', '):' · sem apostas na semana')+'<br>CS2: <b style="color:var(--gr)">'+(w.w||0)+'V</b> / <b style="color:var(--red)">'+(w.l||0)+'D</b> · 30 dias: '+(w.tr||0)+' compras'+(w.vol?' · '+ud(w.vol):'')+' · última '+ago(w.last))+'</div></div><div class="acts">'+(w.src?'<button class="ighost" data-rm="'+w.a+'">Remover</button>':'<span class="chip">seguindo</span>')+'</div></div>').join('');
 const S=SUG0.filter(s=>!ist.skip.includes(s.address)&&!E.some(e=>e.a==s.address)).sort((x,y)=>y.score-x.score),hot=S.filter(s=>s.score>=80).length;
 slist.innerHTML='<div class="sghd"><span class="ldot"></span>'+S.length+' carteiras ≥65% parecidas'+(hot?' · <b>'+hot+' acima de 80%</b>':'')+' · atualizado '+ago(window.__7xSugAt)+'</div>'+(S.length?S.map(s=>{const h=s.score>=80;
  return '<div class="iw sg'+(h?' hot':'')+'">'+av(s.address,70)+'<div style="min-width:0;flex:1"><b>'+(s.alias?esc(s.alias):sh(s.address))+'</b>'+(h?' <span class="hb">🔥 MUITO PARECIDA</span>':'')+' <a href="https://polymarket.com/profile/'+s.address+'" target="_blank" style="color:var(--mut);font-size:11px">perfil ↗</a>'
  +'<div class="m">igual a <b style="color:#fff">👑 '+esc(nm(s.elite))+'</b> · '+s.n+' compras · '+ud(s.vol)+' · ativa '+ago(s.last)+'</div>'
  +'<div class="rs">'+why(s).map(r=>'<span title="'+esc(r[1])+'"><b>'+r[0]+'</b>'+esc(r[1].length>70?r[1].slice(0,70)+'…':r[1])+'</span>').join('')+'</div>'
  +'<div class="sbar"><i style="width:'+s.score+'%"></i></div></div><div class="sim">'+s.score+'%</div><div class="acts"><button class="ibtn" data-add="'+s.address+'">Adicionar</button><button class="ighost" data-skip="'+s.address+'">Ignorar</button></div></div>'}).join('')
  :'<div class="iw" style="color:var(--mut)">Nenhuma carteira ≥65% parecida agora — o bot segue analisando.</div>');
 slist.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{const s=SUG0.find(x=>x.address==b.dataset.add);ist.add.push({a:s.address,n:s.alias||sh(s.address),src:'bot',fresh:1});isave();drawIns()});
 slist.querySelectorAll('[data-skip]').forEach(b=>b.onclick=()=>{ist.skip.push(b.dataset.skip);isave();drawIns()});
 elist.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{parent.postMessage({type:'7x-elite',op:'rm',a:b.dataset.rm},'*');ist.add=ist.add.filter(w=>w.a!=b.dataset.rm);{const i=ELITE0.findIndex(w=>w.a==b.dataset.rm);if(i>=0)ELITE0.splice(i,1)}isave();drawIns()});ist.add.forEach(w=>delete w.fresh)};
const rn=slist.parentElement.querySelector('.rnote');if(rn)rn.textContent='Parecida = mesmo tamanho de aposta, winrate perto, mesmos campeonatos e mercados que uma elite (últimos 30 dias). O bot recalcula a cada ~2 min.';
drawIns();
})()}catch(e){console.error(e)}
/* Fixers: anel do indice com brilho e pulso ao vivo */
try{(function(){const o=fxShow;fxShow=function(){o.apply(this,arguments);const x=FX.find(f=>f.id==fxSel),r=fxc.querySelector('.ring');if(r&&x){r.classList.toggle('lv',x.st=='live');const s=+(r.querySelector('b')?.textContent||0);r.style.setProperty('--rc',s>=50?'#ff2d55':s>=20?'#ffb347':'#8b90a0')}};fxShow()})()}catch(e){console.error(e)}
/* Cerebro: horario em cada analise + historico do que o bot falou, ao vivo */
try{(function(){const hx=t=>{const d=new Date(t);return isNaN(d)?'':d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})};
const ago=t=>{const m=Math.round((Date.now()-Date.parse(t))/6e4);return m<1?'agora':m<60?'há '+m+' min':'há '+Math.floor(m/60)+' h'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let box=document.getElementById('bhist');if(!box){box=document.createElement('div');box.id='bhist';stamp.after(box)}
const shortLine=l=>{
 let s=String(l||'').trim();
 if(!s||/^Contexto do evento:/i.test(s))return '';
 s=s.replace(/Amostra abaixo de três mapas para pelo menos um dos times\\.?/gi,'').replace(/O histórico recebe menos peso à medida que avançam os rounds\\.?/gi,'').replace(/Sem telemetria recente de jogadores suficiente para uma entrada ao vivo\\.?/gi,'Sem placar/jogadores ao vivo na CitoAPI.').replace(/\\s+/g,' ').trim();
 return s.length>115?s.slice(0,112)+'…':s;
};
let cur=null;function draw(){if(typeof selK=='undefined'||!selK)return;const k=selK,H=(MIND.hist||[]).filter(r=>pk2(r.t1,r.t2)==k);
 // Agrupa leituras repetidas consecutivas (mesma categoria + modo) e limpa textão
 const grp=[];
 for(const r of H){
  const lines=[...new Set((r.lines||[]).map(shortLine).filter(Boolean))].slice(0,2);
  const sig=r.category+'|'+r.mode+'|'+(lines[0]||'');
  const prev=grp[grp.length-1];
  if(prev&&prev.sig===sig){prev.cnt++;}
  else{grp.push({r,lines,sig,cnt:1});}
 }
 // Deduplica e encurta também a lista de evidências principal (sem repetir frases)
 try{
  const evBox=document.getElementById('ev')||document.querySelector('#v-brain .ev');
  if(evBox){
   const seenEv=new Set();
   evBox.querySelectorAll('.evr, .item, li, div').forEach(el=>{
    if(el.children.length>3)return;
    const t=(el.textContent||'').trim();
    if(/^Contexto do evento:/i.test(t)){el.style.display='none';return}
    if(t.length>25){if(seenEv.has(t))el.style.display='none';else seenEv.add(t)}
   });
  }
 }catch(_){}
 box.innerHTML=grp.length?'<div class="bhh"><span class="ldot"></span>Linha do tempo resumida · '+grp.length+' mudança(s) <small style="color:var(--mut);font-weight:500">('+H.length+' leituras)</small></div>'+grp.slice(0,10).map(g=>{
  const r=g.r,col=(typeof COL!='undefined'&&COL[r.category])||'#fff',nm=(typeof NAME!='undefined'&&NAME[r.category])||r.category,md=MODE[r.mode]||r.mode;
  return '<div class="bh"><span class="t">'+hx(r.at)+'<small>'+ago(r.at)+'</small></span><div><b style="color:'+col+'">'+esc(nm)+' · '+esc(md)+(g.cnt>1?' <span style="background:rgba(255,255,255,.08);color:#cbd5e1;padding:1px 6px;border-radius:999px;font-size:10px;margin-left:4px">×'+g.cnt+'</span>':'')+'</b>'+g.lines.map(l=>'<p style="margin:2px 0;color:#cbd5e1;font-size:12px">'+esc(l)+'</p>').join('')+'</div></div>';
 }).join(''):'<div class="bhh">Sem leituras registradas ainda.</div>';
 const d0=DEC.find(r=>pk2(r.t1,r.t2)==k);const ds=d0?decsFor(d0.t1,d0.t2):[];pick.querySelectorAll('button').forEach((b,i)=>{if(ds[i]&&ds[i].at&&!b.querySelector('.bt')){const s=document.createElement('span');s.className='bt';s.textContent=hx(ds[i].at);b.prepend(s)}})}
if(typeof buildST=='function'){const b1=buildST;buildST=function(a,b,ds){const r=b1(a,b,ds);const T=(ds||[]).map(d=>Date.parse(d.at||'')).filter(Boolean);if(r&&r.steps&&T.length){const t=hx(Math.max(...T)).slice(0,5);r.steps.forEach(st=>{if(st.st!='wait')st.val=(st.val||'')+' · '+t})}return r}}
const o=showMatch;showMatch=function(a,b){cur=[a,b];const r=o.apply(this,arguments);draw();return r};addEventListener('7x-hydrated',()=>{try{if(document.getElementById('v-brain')?.classList.contains('on'))draw()}catch(_){}});
})()}catch(e){console.error(e)}
(function(){
/* Janela pequena: a tela inteira encolhe proporcionalmente (mesmo layout, tudo visível). */
const BASE=1440;function fit(){const z=Math.max(.5,Math.min(1,innerWidth/BASE));document.documentElement.style.zoom=z;const ap=document.querySelector('.app');if(ap)ap.style.height=(innerHeight/z)+'px'}
addEventListener('resize',fit);fit();
/* Cérebro: quando houve ENTRADA, os passos refletem a análise da entrada (não a de outro modo da mesma partida). */
try{if(typeof buildST==='function'){const b0=buildST;buildST=function(a,b,ds){const s=b0(a,b,ds);if(s&&s.ent){const e=ds.find(r=>r.category=='entrada_simulada');const s2=b0(a,b,ds.filter(r=>r.mode==e.mode));s2.steps.forEach((st,i)=>{if(st.st=='bad'&&!(st.k=='ev'&&s.ev!=null&&s.ev<=0))st.st='ok'});return s2}return s}}}catch(e){}
try{if(typeof buildST==='function'){const o0=buildST;buildST=function(a,b,ds){const r=o0(a,b,ds);try{const e=r.steps.find(x=>x.k==='ev');if(e&&r.ev!=null)e.st=r.ev>0?'ok':'bad'}catch(_){}return r}}}catch(e){}
/* Cérebro: filtro Ao vivo / Pré-jogo / Fix com dados reais do bot (modo da decisão + quadro do Fix). */
try{if(typeof NAME!=='undefined'){NAME.fora_da_fase='Fora da fase';const fn=document.getElementById('fun');if(fn&&typeof GL!=='undefined'&&GL.length)fn.innerHTML=GL.map(([c,n])=>\`<div class="fr"><div>\${NAME[c]||c}<div class="bar"><i style="width:\${Math.max(3,Math.sqrt(n/GMAX)*100)}%;background:\${COL[c]||'#8b90a0'};box-shadow:0 0 8px \${COL[c]||'#8b90a0'}"></i></div></div><b>\${n.toLocaleString('pt-BR')}</b></div>\`).join('')}}catch(e){}
try{const fd=document.getElementById('feed');if(fd&&typeof GAMES!=='undefined'){
 const dkB=ms=>new Date(ms-3*3600e3).toISOString().slice(0,10);
 const fmtDH=ms=>{if(!isFinite(ms))return '';const d=new Date(ms-3*3600e3);return d.toISOString().slice(8,10)+'/'+d.toISOString().slice(5,7)+' '+d.toISOString().slice(11,16)};
 const fmtD=k=>k?k.slice(8,10)+'/'+k.slice(5,7):'';
 const lastTs=g=>{const ds=decsFor(g.a,g.b).map(r=>Date.parse(r.at||'')).filter(isFinite);return ds.length?Math.max(...ds):NaN};
 const DKEYS=[['hoje','Hoje'],['ontem','Ontem'],['todas','Todas']];
 let curDay='hoje',pickDay='all';
 const dbar=document.createElement('div');dbar.className='bftabs bfdays';dbar.style.marginBottom='6px';
 const dayBox=document.createElement('div');dayBox.className='bfdaypick';dayBox.style.cssText='display:none;margin-bottom:8px';
 fd.parentNode.insertBefore(dbar,fd);fd.parentNode.insertBefore(dayBox,fd);
 const rowWithDate=g=>{
  const ts=lastTs(g);
  const dtStr=isFinite(ts)?fmtDH(ts):(g.h?fmtD(dkB(Date.now()))+' '+g.h:'');
  let h=row(g);
  if(dtStr){
   h=h.replace(new RegExp('<div class="ft">[\\s\\S]*?<\\/div>'),()=>g.s==='live'?\`<div class="ft" style="line-height:1.15"><b style="color:#ff2d55">● LIVE</b><br><small style="font-size:9.5px;color:var(--mut)">\${dtStr}</small></div>\`:\`<div class="ft" style="line-height:1.15;font-size:10px">\${dtStr.replace(' ','<br>')}</div>\`);
  }
  return h;
 };
 const draw=()=>{
  const now=Date.now(),td=dkB(now),yd=dkB(now-864e5);
  const gk=new Set(GAMES.map(g=>pk2(g.a,g.b)));
  const ended=[],ek=new Set();
  (typeof DEC!=='undefined'?DEC:[]).forEach(r=>{const k=pk2(r.t1,r.t2);if(!gk.has(k)&&!ek.has(k)){ek.add(k);ended.push({s:'ended',h:'',a:r.t1,b:r.t2,ev:(r.details&&r.details.event)||''})}});
  const allItems=[...GAMES,...ended].map(g=>{
   const ts=lastTs(g);
   const dk=isFinite(ts)?dkB(ts):(g.s==='live'?td:'');
   return {...g,_ts:isFinite(ts)?ts:(g.s==='live'?now:0),_dk:dk};
  });
  dbar.innerHTML=DKEYS.map(([k,l])=>\`<button data-d="\${k}" class="\${k==curDay?'on':''}">\${l}</button>\`).join('');
  dbar.querySelectorAll('button').forEach(b=>b.onclick=()=>{curDay=b.dataset.d;if(curDay!=='todas')pickDay='all';draw()});

  let html='',cntTxt='';
  if(curDay==='hoje'){
   dayBox.style.display='none';
   const lv=allItems.filter(g=>g.s==='live').sort((a,b)=>b._ts-a._ts);
   const en=allItems.filter(g=>g.s==='ended'&&g._dk===td).sort((a,b)=>b._ts-a._ts);
   cntTxt=lv.length+' ao vivo · '+en.length+' encerradas hoje';
   html=(lv.length?\`<div class="fg lv">● AO VIVO</div>\${lv.map(rowWithDate).join('')}\`:'')+(en.length?\`<div class="fg">ENCERRADAS HOJE</div>\${en.map(rowWithDate).join('')}\`:'')||'<div class="bfempty">Nenhuma partida ao vivo ou encerrada hoje ainda</div>';
  }else if(curDay==='ontem'){
   dayBox.style.display='none';
   const enY=allItems.filter(g=>g.s!=='live'&&g._dk===yd).sort((a,b)=>b._ts-a._ts);
   cntTxt=enY.length+' encerradas ontem ('+fmtD(yd)+')';
   html=enY.length?\`<div class="fg">ENCERRADAS ONTEM · \${fmtD(yd)}</div>\${enY.map(rowWithDate).join('')}\`:'<div class="bfempty">Nenhuma análise encerrada ontem</div>';
  }else{
   const days=[...new Set(allItems.map(g=>g._dk).filter(Boolean))].sort().reverse();
   dayBox.style.display='block';
   dayBox.innerHTML=\`<select id="bf-day-sel" style="width:100%;background:#111520;color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:6px 10px;font:600 12px Inter;cursor:pointer"><option value="all" \${pickDay==='all'?'selected':''}>Todos os dias (\${allItems.filter(g=>g.s==='live'||g._ts>0).length})</option>\${days.map(k=>\`<option value="\${k}" \${pickDay===k?'selected':''}>\${fmtD(k)}\${k===td?' (Hoje)':k===yd?' (Ontem)':''}</option>\`).join('')}</select>\`;
   const sel=document.getElementById('bf-day-sel');
   if(sel)sel.onchange=()=>{pickDay=sel.value;draw()};
   const vis=allItems.filter(g=>(g.s==='live'||g._ts>0)&&(pickDay==='all'||g._dk===pickDay));
   const lv=vis.filter(g=>g.s==='live').sort((a,b)=>b._ts-a._ts);
   const en=vis.filter(g=>g.s!=='live').sort((a,b)=>b._ts-a._ts);
   cntTxt=vis.length+' análises'+(pickDay==='all'?' · todos os dias':' · '+fmtD(pickDay));
   html=(lv.length?\`<div class="fg lv">● AO VIVO</div>\${lv.map(rowWithDate).join('')}\`:'')+(en.length?\`<div class="fg">HISTÓRICO POR DATA</div>\${en.map(rowWithDate).join('')}\`:'')||'<div class="bfempty">Nenhuma análise neste filtro</div>';
  }
  if(typeof hcount!=='undefined'&&hcount)hcount.textContent=cntTxt;
  const fSc=fd.scrollTop;
  fd.innerHTML=html;fd.querySelectorAll('.fd').forEach(f=>{f.classList.toggle('sel',f.dataset.k==selK);f.onclick=()=>{showMatch(f.dataset.a,f.dataset.b)}});
  fd.scrollTop=fSc;
 };
 window.__7xDrawBrain=draw;
 draw();addEventListener('7x-hydrated',()=>{try{if(document.getElementById('v-brain')?.classList.contains('on'))draw()}catch(_){}});}}catch(e){}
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
if(bell){const N=window.__7xNotes||[];const dot=bell.querySelector('.dot,i,span');if(dot&&!N.some(n=>!n.read))dot.style.display='none';bell.style.cursor='pointer';
 bell.addEventListener('click',e=>{e.stopPropagation();let p=document.getElementById('ntp');if(p){p.remove();return}p=document.createElement('div');p.id='ntp';
  const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
  p.innerHTML=N.length?N.map(n=>'<div class="n"><b>'+esc(n.t)+'</b>'+(n.b?'<p>'+esc(n.b)+'</p>':'')+'<small>'+(n.at?new Date(n.at).toLocaleString('pt-BR'):'')+'</small></div>').join(''):'<div class="e">Sem avisos por enquanto.</div>';
  document.body.appendChild(p)});
 document.addEventListener('click',e=>{const p=document.getElementById('ntp');if(p&&!p.contains(e.target))p.remove()});}
const rf=[...document.querySelectorAll('.top .ib')][0];if(rf&&rf!==bell){rf.style.cursor='pointer';rf.title='Atualizar todos os dados agora';rf.addEventListener('click',e=>{e.stopPropagation();rf.classList.add('spin');window.__7xLastLvSig=window.__7xLastFixSig=window.__7xLastResSig=window.__7xLastMindSig=window.__7xLastInsSig='';parent.postMessage({type:'7x-refresh'},'*');setTimeout(()=>rf.classList.remove('spin'),900)})}
if(bell){const p=document.createElement('div');p.className='ib pin';p.title='Fixar no topo (fica por cima de qualquer janela)';
 p.innerHTML='<svg viewBox="0 0 24 24"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/></svg>';
 bell.parentNode.insertBefore(p,bell);
 p.onclick=()=>parent.postMessage({type:'7x-pin',on:!p.classList.contains('on')},'*');
 addEventListener('message',e=>{if(e.data&&e.data.type==='7x-pinned'){p.classList.toggle('on',!!e.data.on);p.title=e.data.on?'Fixado no topo · clique para soltar':'Fixar no topo (fica por cima de qualquer janela)'}});}
const open0=window.openRoom;
if(open0){window.openRoom=(a,b)=>{const ok=open0(a,b);if(ok)setTimeout(()=>fillStream(a,b),0);return ok};
 function fillStream(a,b){const r=ROOM.R.find(x=>(x.a==a&&x.b==b)||(x.a==b&&x.b==a)),el=document.querySelector('#lvroom .stream');if(!r||!el)return;
  const S=(r.streams||[]).slice(0,8);const pl=el.querySelector('.pl');
  if(!S.length){const sm=el.querySelector('small');if(sm&&sm.textContent!=='Nenhuma transmissão encontrada para esta partida ainda')sm.textContent='Nenhuma transmissão encontrada para esta partida ainda';el.dataset.nf='1';return}delete el.dataset.nf;
  el.classList.add('has');const box=document.createElement('div');box.className='sx';
  S.forEach(s=>{const x=document.createElement('a');x.href=s.url;x.innerHTML='<i></i>';x.querySelector('i').textContent=s.platform;x.appendChild(document.createTextNode(s.name||s.platform));box.appendChild(x)});
  el.appendChild(box);el.style.cursor='pointer';const emb=s=>{if(s.platform==='kick'){const c=s.url.split('kick.com/')[1];return c?'https://player.kick.com/'+c.split(/[/?#]/)[0]:''}if(s.platform==='twitch'){const c=s.url.split('twitch.tv/')[1];return c?'https://player.twitch.tv/?channel='+c.split(/[/?#]/)[0]+'&parent='+(location.hostname||'tauri.localhost')+'&muted=false':''}const y=/(?:v=|youtu[.]be[/]|[/]live[/])([A-Za-z0-9_-]{6,})/.exec(s.url);return y?'https://www.youtube.com/embed/'+y[1]+'?autoplay=1':''};
  const play=s=>{const u=emb(s);if(!u){parent.postMessage({type:'7x-open',href:s.url},'*');return}let w=document.getElementById('lvpw');if(!w){w=document.createElement('div');w.id='lvpw';w.innerHTML='<iframe allow="autoplay; fullscreen" allowfullscreen></iframe><button title="Fechar">✕</button>';document.body.appendChild(w);w.querySelector('button').onclick=()=>{w.remove()};
   const pos=()=>{if(!document.body.contains(w))return;const t=document.querySelector('#lvroom .stream'),lv=document.getElementById('v-live');if(!t||!lv||!lv.classList.contains('room')){w.remove();return}const r=t.getBoundingClientRect();w.style.display='block';w.style.left=r.left+'px';w.style.top=r.top+'px';w.style.width=r.width+'px';w.style.height=r.height+'px';requestAnimationFrame(pos)};requestAnimationFrame(pos)}
   const f=w.querySelector('iframe');if(f.dataset.u!==u){f.dataset.u=u;f.src=u}};
  box.querySelectorAll('a').forEach((x,i)=>x.onclick=ev=>{ev.preventDefault();ev.stopPropagation();play(S[i])});
  if(pl)pl.onclick=()=>play(S.find(s=>s.platform==='kick')||S[0])}
 window.__7xFillStream=fillStream;}
try{(function(){const seen=new Set();let first=true;const o=fxShow;const p2=n=>String(n).padStart(2,'0');
fxShow=function(){o.apply(this,arguments);try{const x=FX.find(f=>f.id==fxSel);if(!x||!x.ev)return;const L=[...fxr.querySelectorAll('*')].filter(n=>!n.children.length);
x.ev.forEach(e=>{const want=e.kind+' · '+e.market+' · '+dd(e.ts),n=L.find(q=>q.textContent===want&&!q.dataset.ts);if(!n)return;const T=Date.parse(e.ts);if(!isFinite(T))return;const d=new Date(T);
const escE=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
n.dataset.ts=T;n.classList.add('fxt');n.innerHTML=escE(String(e.kind).replace(/_/g,' '))+' · '+escE(e.market)+' · <b>'+p2(d.getHours())+':'+p2(d.getMinutes())+':'+p2(d.getSeconds())+'</b><em></em>';
const k=x.id+'|'+e.wallet+'|'+e.ts+'|'+e.kind;if(!seen.has(k)){seen.add(k);if(!first){const c=n.closest('div[class]')?.parentElement?.closest('div')||n.parentElement;c&&c.classList.add('fxpop')}}});first=false}catch(_){}};
setInterval(()=>{const now=Date.now();fxr&&fxr.querySelectorAll('.fxt[data-ts]').forEach(n=>{const s=Math.max(0,(now-+n.dataset.ts)/1000),em=n.querySelector('em');if(!em)return;em.textContent=s<60?'há '+s.toFixed(3).replace('.',',')+' s':s<3600?'há '+Math.floor(s/60)+' min '+p2(Math.floor(s%60))+','+String(Math.floor(s*1000%1000)).padStart(3,'0')+' s':'há '+Math.floor(s/3600)+' h '+p2(Math.floor(s/60%60))+' min'})},47);
fxShow();})()}catch(e){console.error(e)}
try{(function(){const curR=()=>{const lv=document.getElementById('v-live'),h=document.querySelector('#lvroom .rhd');if(!lv||!lv.classList.contains('room')||!h)return null;const t=h.querySelectorAll('.t');if(t.length!=2)return null;const a=t[0].textContent,b=t[1].textContent;return ROOM.R.filter(x=>x.a&&x.b&&a.includes(x.a)&&b.includes(x.b)).sort((p,q)=>(q.a+q.b).length-(p.a+p.b).length)[0]||null};
const patch=()=>{try{const r=curR(),S=r&&r.st&&r.st.map_scores;if(!S)return;const R=r.st.retired_maps||[];document.querySelectorAll('#lvroom .ms:not(.now)').forEach(el=>{const m=el.querySelector('b')?.textContent,x=S[m],sp=el.children[1];if(!x||!sp||sp.dataset.p)return;const d=r.done&&r.done['map_h2h_'+(1+R.indexOf(m))],w=d||(Math.max(x.s1,x.s2)>=13?(x.s1>x.s2?1:2):0);sp.dataset.p=1;const escM=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));sp.innerHTML='<b style="color:#fff">'+x.s1+' : '+x.s2+'</b>'+(Math.max(x.s1,x.s2)<13?' <small style="color:var(--mut)">(último round captado)</small>':'')+(w?'<br>venceu <b style="color:'+(w==1?'var(--cy)':'#ff9f43')+'">'+escM(w==1?r.a:r.b)+'</b>':'')})}catch(_){}};
const _badPh=new Set();const pics=()=>{document.querySelectorAll('#lvroom .pn').forEach(pn=>{const tr=pn.closest('tr'),dead=!!pn.querySelector('small');if(tr)tr.classList.toggle('dead',dead);const nm=(pn.querySelector('div')?.firstChild?.textContent||'?').trim(),ini=nm.replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'?';const sp=pn.querySelector('.ni');if(sp&&!sp.textContent)sp.textContent=ini;const im=pn.querySelector('img');if(!im)return;const toIni=()=>{const x=document.createElement('span');x.className='ni';x.textContent=ini;im.replaceWith(x)};if(_badPh.has(im.src)||(im.complete&&im.naturalWidth===0)){_badPh.add(im.src);toIni();return}if(!im.dataset.f){im.dataset.f=1;im.onerror=()=>{_badPh.add(im.src);toIni()}}})};
let _pBusy=0;const _runPics=()=>{if(_pBusy)return;_pBusy=1;try{pics()}finally{_pBusy=0}};const lr0=document.getElementById('lvroom');if(lr0)new MutationObserver(_runPics).observe(lr0,{childList:true,subtree:true});
const lr=document.getElementById('lvroom');if(lr)new MutationObserver(patch).observe(lr,{childList:true,subtree:true});
const _esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const _hmR=t=>{try{return new Date(new Date(t).getTime()-3*3600e3).toISOString().slice(11,19)}catch(_){return ''}};const _tblHtml=(r,isA,tab)=>{ const P=(r.pl||[]).filter(p=>p.A==isA).sort((x,y)=>(y.kills||0)-(x.kills||0)); const pn=p=>{const ini=String(p.nickname||'?').replace(/[^A-Za-z0-9]/g,'').slice(0,2).toUpperCase()||'?';const img=p.ph&&!_badPh.has(p.ph)?'<img src="'+p.ph+'" alt="">':'<span class="ni">'+ini+'</span>';return '<div class="pn">'+img+'<div>'+_esc(p.nickname)+(p.alive?'':'<small>Eliminado</small>')+'</div></div>'}; const hp=p=>'<span class="hp '+(!p.hp?'z':p.hp<40?'lo':'')+'">'+(p.hp||0)+'</span>'; let head,rowFn; if(tab==='eco'){head='<th>Jogador</th><th>$</th><th>HP</th><th>Arma</th>';rowFn=p=>'<td>'+pn(p)+'</td><td>$'+(p.money||0).toLocaleString('pt-BR')+'</td><td>'+hp(p)+'</td><td>'+_esc(p.weapon||'—')+'</td>'} else if(tab==='st'){head='<th>Jogador</th><th>K/D</th><th>ADR</th><th>Rating</th>';rowFn=p=>'<td>'+pn(p)+'</td><td>'+(p.kills/Math.max(1,p.deaths)).toFixed(2)+'</td><td>'+(p.adr?p.adr.toFixed(0):'—')+'</td><td style="color:'+(p.rating>=1.1?'var(--gr)':p.rating<0.9?'#ff7d95':'#fff')+'">'+(p.rating!=null?Number(p.rating).toFixed(2):'—')+'</td>'} else{head='<th>Jogador</th><th>K</th><th>D</th><th>A</th><th>HP</th><th>Arma</th>';rowFn=p=>'<td>'+pn(p)+'</td><td class="k">'+(p.kills||0)+'</td><td>'+(p.deaths||0)+'</td><td>'+(p.assists||0)+'</td><td>'+hp(p)+'</td><td style="color:var(--mut);font-size:11px">'+_esc(p.weapon||'—')+'</td>'} return '<tr>'+head+'</tr>'+P.map(p=>'<tr class="'+(p.alive?'':'dead')+'">'+rowFn(p)+'</tr>').join('');};const _logHtml=r=>(r.log||[]).slice(0,16).map(e=>{ let ic,tx; if(e.kind==='kill'){ic='<span class="x">✕</span>';tx='<b>'+_esc(e.subject)+'</b> eliminado'+(e.actor?' por <b>'+_esc(e.actor)+'</b>':'')} else if(e.kind==='round'){ic='<span class="v">✓</span>';tx='<b>'+_esc(e.actor)+'</b> venceu o round'+(e.extra?' · '+_esc(e.extra):'')} else if(e.kind==='defuse'){ic='<span class="v" style="color:var(--cy)">✓</span>';tx='<b>'+_esc(e.actor||'CT')+'</b> desarmou a bomba'} else{ic='<span class="p">◉</span>';tx='<b>'+_esc(e.actor||'TR')+'</b> plantou a bomba'+(e.extra?' no '+_esc(e.extra):'')} return '<div><time>'+_hmR(e.occurred_at)+'</time>'+ic+'<span>'+tx+' <small>· R'+(e.round_number??'—')+'</small></span></div>';}).join('');let _curMap='';addEventListener('message',e=>{ const m=e.data;if(!m||m.type!=='7x-room'||!Array.isArray(m.R))return; try{  const old=curR();  ROOM.R.splice(0,ROOM.R.length,...m.R);  if(Array.isArray(m.C)&&typeof LVD!=='undefined'&&Array.isArray(LVD.C))LVD.C.splice(0,LVD.C.length,...m.C);  if(!old)return;  const nxt=ROOM.R.find(x=>(x.a==old.a&&x.b==old.b)||(x.a==old.b&&x.b==old.a));if(!nxt)return;  const newMap=String((nxt.st&&nxt.st.map_name)||'');  if(_curMap&&newMap&&_curMap!==newMap&&window.openRoom){_curMap=newMap;window.openRoom(nxt.a,nxt.b);return}  if(newMap)_curMap=newMap;  const sb=document.querySelector('#lvroom .rhd .c b');const sTxt=(nxt.s1??0)+' : '+(nxt.s2??0);if(sb&&sb.textContent!==sTxt)sb.textContent=sTxt;  const mb=document.querySelector('#lvroom .mapc b');const mTxt=(nxt.st.round1??0)+' : '+(nxt.st.round2??0);if(mb&&mb.textContent!==mTxt)mb.textContent=mTxt;  const rs=document.querySelector('#lvroom .mapc > span:not(.bomb)');const rTxt='Round '+(nxt.st.current_round??'');if(rs&&rs.textContent!==rTxt)rs.textContent=rTxt;  const mn=document.querySelector('#lvroom .ms.now b[style]');if(mn&&mn.textContent!==mTxt)mn.textContent=mTxt;  const activeTabBtn=document.querySelector('#rpt button.on');const curTab=activeTabBtn?activeTabBtn.dataset.t:'pl';  const tA=document.querySelector('#lvroom .tt.A table'),tB=document.querySelector('#lvroom .tt.B table');  if(tA){const hA=_tblHtml(nxt,true,curTab);if(tA.dataset.h!==hA){tA.innerHTML=hA;tA.dataset.h=hA;pics()}}  if(tB){const hB=_tblHtml(nxt,false,curTab);if(tB.dataset.h!==hB){tB.innerHTML=hB;tB.dataset.h=hB;pics()}}  const sdA=document.querySelector('#lvroom .tt.A .sd'),sdB=document.querySelector('#lvroom .tt.B .sd');  const pA=(nxt.pl||[]).find(p=>p.A),pB=(nxt.pl||[]).find(p=>!p.A);  if(sdA&&pA){const s=pA.side==='CT'?'CT':'T';sdA.className='sd '+s;sdA.textContent=s==='CT'?'CT':'TR'}  if(sdB&&pB){const s=pB.side==='CT'?'CT':'T';sdB.className='sd '+s;sdB.textContent=s==='CT'?'CT':'TR'}  const lgEl=document.querySelector('#lvroom .lg');if(lgEl){const lH=_logHtml(nxt);if(lgEl.dataset.h!==lH){lgEl.innerHTML=lH;lgEl.dataset.h=lH}}  const od=document.querySelector('#lvroom .od');if(od&&nxt.odds){   const rsO=[['Série','h2h']];for(let i=1;i<=3;i++)if(nxt.odds['map_h2h_'+i]||(nxt.done&&nxt.done['map_h2h_'+i]))rsO.push(['Mapa '+i,'map_h2h_'+i]);   const oH='<div class="hd2"><b></b><span>'+_esc(nxt.a)+'</span><span>'+_esc(nxt.b)+'</span></div>'+rsO.map(([l,k])=>{const o=nxt.odds[k],d=nxt.done&&nxt.done[k];if(d)return'<div><b>'+l+'</b><span class="'+(d==1?'w':'l')+'">'+(d==1?'✓ venceu':'—')+'</span><span class="'+(d==2?'w':'l')+'">'+(d==2?'✓ venceu':'—')+'</span></div>';if(!o)return'';return'<div><b>'+l+'</b><span class="'+(o[0]<o[1]?'f':'')+'">'+o[0].toFixed(2)+'</span><span class="'+(o[1]<o[0]?'f':'')+'">'+o[1].toFixed(2)+'</span></div>'}).join('');   if(od.dataset.h!==oH){od.innerHTML=oH;od.dataset.h=oH}  }  if(nxt.streams&&nxt.streams.length&&!document.querySelector('#lvroom .stream .sx')&&typeof window.__7xFillStream==='function'){window.__7xFillStream(nxt.a,nxt.b)} }catch(_){}});const _IB='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="14" r="6"/><path d="M15.5 9.5 18 7"/><path d="M19 4v2m2 1h-2m1-2.5-1.5 1.5"/></svg>',_ID='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M7.5 15.8 16 5"/><path d="M16.5 15.8 8 5"/></svg>',_IC='<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',_IW='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4m0 4h.01"/></svg>';let CK={end:0,k:'',lastShown:-1,lastSrvVal:null};let BM={k:'',planted:false,bombEnd:0,bombMax:40,defusing:false,defEnd:0,defMax:5,defuser:'',cancelUntil:0,cancelWho:''};const tick=()=>{try{ const r=curR();if(!r)return;const st=r.st||{};const now=Date.now(); const mapc=document.querySelector('#lvroom .mapc');if(!mapc)return; const rk=(r.a||'')+'|'+(st.map_name||'')+'|'+(st.current_round??''); const at=Date.parse(st.round_clock_at||st.captured_at||''); const lag=isFinite(at)?Math.max(0,(now-at)/1000):0; const bd=st.bomb_detail&&typeof st.bomb_detail==='object'?st.bomb_detail:{}; if(BM.k!==rk){BM={k:rk,planted:false,bombEnd:0,bombMax:40,defusing:false,defEnd:0,defMax:5,defuser:'',cancelUntil:0,cancelWho:''}} if(st.round_clock!=null){  const rawSrv=Number(st.round_clock);  const srv=Math.max(0,rawSrv-lag);  if(CK.k!==rk){CK={end:now+srv*1000,k:rk,lastShown:Math.round(srv),lastSrvVal:rawSrv}}  else if(rawSrv!==CK.lastSrvVal){   CK.lastSrvVal=rawSrv;   const loc=(CK.end-now)/1000;   if(srv>loc+15){CK.end=now+srv*1000;CK.lastShown=Math.round(srv)}   else if(srv<loc-1.5){CK.end=now+srv*1000}  } } let ci=mapc.querySelector('i');if(!ci){ci=document.createElement('i');mapc.appendChild(ci)} if(st.bomb_planted){  const bSrv=bd.time!=null?Math.max(0,Number(bd.time)-lag):null;  if(!BM.planted){   BM.planted=true;BM.bombMax=bSrv!=null&&bSrv>40?bSrv:40;   let startLeft=bSrv;   if(startLeft==null){const pe=(r.log||[]).find(e=>e.kind==='plant'&&Number(e.round_number)===Number(st.current_round));if(pe&&pe.occurred_at){const el=(now-Date.parse(pe.occurred_at))/1000;if(isFinite(el)&&el>=0&&el<=45)startLeft=Math.max(0,40-el)}}   BM.bombEnd=now+(startLeft!=null?startLeft:40)*1000;  }else if(bSrv!=null&&bSrv<(BM.bombEnd-now)/1000-2){BM.bombEnd=now+bSrv*1000}  const isDef=bd.defusing===true;  if(isDef){   const dSrv=bd.defuse_time!=null?Math.max(0,Number(bd.defuse_time)-lag):5;   if(!BM.defusing){BM.defusing=true;BM.defuser=bd.defuser||'CT';BM.defMax=dSrv>6?10:5;BM.defEnd=now+dSrv*1000;BM.cancelUntil=0}   else{if(bd.defuser)BM.defuser=bd.defuser;if(bd.defuse_time!=null&&Math.abs((BM.defEnd-now)/1000-dSrv)>1.2)BM.defEnd=now+dSrv*1000}  }else if(BM.defusing){BM.defusing=false;BM.cancelWho=BM.defuser||'CT';BM.cancelUntil=now+6000}  const bSec=Math.max(0,Math.ceil((BM.bombEnd-now)/1000));  const bPct=Math.max(0,Math.min(100,((BM.bombEnd-now)/1000/BM.bombMax)*100));  const site=bd.site?' · SITE '+bd.site:'';  let bEl=mapc.querySelector('.bomb');if(!bEl){bEl=document.createElement('span');bEl.className='bomb';mapc.prepend(bEl)}  const bHtml=_IB+'<span>BOMBA PLANTADA'+site+'</span>';  if(bEl.dataset.h!==bHtml){bEl.innerHTML=bHtml;bEl.dataset.h=bHtml}  const cHtml='<span>'+_IB+'0:'+String(bSec).padStart(2,'0')+'</span><em class="bbar"><u style="width:'+bPct.toFixed(1)+'%"></u></em>';  ci.className='clk-bomb';if(ci.dataset.h!==cHtml){ci.innerHTML=cHtml;ci.dataset.h=cHtml}  let hud=mapc.querySelector('.def-hud');if(!hud){hud=document.createElement('div');hud.className='def-hud';mapc.appendChild(hud)}  if(BM.defusing){   const dSec=Math.max(0,(BM.defEnd-now)/1000);const dPct=Math.max(0,Math.min(100,(1-dSec/BM.defMax)*100));   const dHtml='<span>'+_ID+'DESARMANDO · '+_esc(BM.defuser)+' · '+dSec.toFixed(1)+'s</span><em class="dbar"><u style="width:'+dPct.toFixed(1)+'%"></u></em>';   hud.className='def-hud on';if(hud.dataset.h!==dHtml){hud.innerHTML=dHtml;hud.dataset.h=dHtml}  }else if(now<BM.cancelUntil){   const dHtml=_IW+'<span>SAIU DO DEFUSE · '+_esc(BM.cancelWho)+'</span>';   hud.className='def-hud cancel';if(hud.dataset.h!==dHtml){hud.innerHTML=dHtml;hud.dataset.h=dHtml}  }else{hud.className='def-hud';if(hud.dataset.h!==''){hud.innerHTML='';hud.dataset.h=''}} }else{  if(BM.planted){BM.planted=false;BM.defusing=false;BM.cancelUntil=0}  const bEl=mapc.querySelector('.bomb');if(bEl)bEl.remove();  const hud=mapc.querySelector('.def-hud');if(hud&&hud.dataset.h!==''){hud.className='def-hud';hud.innerHTML='';hud.dataset.h=''}  const tot=(Number(st.round1)||0)+(Number(st.round2)||0),curRno=Number(st.current_round)||0;  const pl=Array.isArray(r.pl)?r.pl:[];  const alA=pl.filter(p=>p.A&&p.alive).length,alB=pl.filter(p=>!p.A&&p.alive).length;  const roundOver=(curRno>0&&tot>=curRno)||(pl.length>=6&&(alA===0||alB===0));  if(roundOver){   const lbl=tot===12?'Intervalo':'Fim do round';   const cHtml=_IC+'<span>'+lbl+'</span>';   ci.className='clk-rnd over';if(ci.dataset.h!==cHtml){ci.innerHTML=cHtml;ci.dataset.h=cHtml}  }else if(CK.k===rk&&CK.end>0){   const v=Math.max(0,Math.floor((CK.end-now+150)/1000));   let shown=v;   if(CK.lastShown>=0){if(shown>CK.lastShown)shown=CK.lastShown;else if(shown<CK.lastShown-1&&CK.lastShown-shown<=2)shown=CK.lastShown-1;}   CK.lastShown=shown;   const t=Math.floor(shown/60)+':'+String(shown%60).padStart(2,'0');   const cHtml=_IC+'<span>Round · '+t+'</span>';   ci.className='clk-rnd';if(ci.dataset.h!==cHtml){ci.innerHTML=cHtml;ci.dataset.h=cHtml}  } }}catch(_){}};setInterval(tick,150);if(typeof window.openRoom==='function'){const _orT=window.openRoom;window.openRoom=function(){const res=_orT.apply(this,arguments);if(res){const r=curR();_curMap=String((r&&r.st&&r.st.map_name)||'');setTimeout(tick,16)}return res}}})()}catch(e){}
})();</script><style>#lvroom .tt{overflow-x:auto}#lvroom .tt table{width:100%;table-layout:auto}#lvroom .tt th,#lvroom .tt td{padding:5px 4px;white-space:nowrap;font-size:11.5px}#lvroom .tt th:first-child,#lvroom .tt td:first-child{max-width:130px;overflow:hidden;text-overflow:ellipsis}@keyframes bpulse{0%,100%{box-shadow:0 0 0 0 rgba(255,45,85,.45)}50%{box-shadow:0 0 14px 2px rgba(255,45,85,.65)}}#lvroom .mapc .bomb{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(255,45,85,.22);border:1px solid rgba(255,45,85,.7);color:#ffd6de;font:700 10.5px JetBrains Mono,monospace;letter-spacing:.5px;backdrop-filter:blur(6px);animation:bpulse 1.4s infinite}#lvroom .mapc i:empty{display:none}#lvroom .mapc i.clk-rnd.over{color:#94a3b8;border-color:rgba(255,255,255,.08)}#lvroom .mapc i.clk-rnd{display:inline-flex;align-items:center;gap:5px;margin-top:8px;padding:4px 10px;border-radius:999px;background:rgba(10,14,22,.68);border:1px solid rgba(255,255,255,.14);color:#e2e8f0;font:600 11.5px JetBrains Mono,monospace;font-style:normal}#lvroom .mapc i.clk-bomb{display:inline-flex;flex-direction:column;align-items:center;gap:4px;margin-top:8px;padding:5px 12px;border-radius:10px;background:rgba(255,45,85,.24);border:1px solid rgba(255,45,85,.75);color:#fff;font:800 13px JetBrains Mono,monospace;font-style:normal;min-width:96px;backdrop-filter:blur(6px)}#lvroom .mapc i.clk-bomb>span{display:inline-flex;align-items:center;gap:5px}#lvroom .mapc .bbar,#lvroom .mapc .dbar{display:block;width:100%;height:3px;border-radius:999px;background:rgba(255,255,255,.18);overflow:hidden}#lvroom .mapc .bbar u{display:block;height:100%;background:#ff2d55;transition:width .1s linear}#lvroom .mapc .dbar u{display:block;height:100%;background:#3fd8ff;transition:width .1s linear}#lvroom .def-hud{display:none;margin-top:7px;padding:5px 11px;border-radius:10px;font:700 11px JetBrains Mono,monospace;letter-spacing:.3px;backdrop-filter:blur(6px)}#lvroom .def-hud.on{display:inline-flex;flex-direction:column;align-items:center;gap:4px;background:rgba(63,216,255,.22);border:1px solid #3fd8ff;color:#e0faff}#lvroom .def-hud.on>span{display:inline-flex;align-items:center;gap:5px}#lvroom .def-hud.cancel{display:inline-flex;align-items:center;gap:5px;background:rgba(255,159,67,.22);border:1px solid #ff9f43;color:#ffe6c7}#lvroom .chn{padding:8px 12px;gap:12px}#lvroom .chn .ring{width:58px;height:58px}#lvroom .chn p{font-size:12px;margin:0 0 2px}#lvroom .chn small{font-size:10.5px}#botch .ph{color:#b9f6ca}#botch ul{margin:4px 0 0;padding-left:14px;font-size:11px;color:var(--mut)}#botch li{margin:1px 0}#botch li b{color:#ddd;font-weight:600}</style>
<script>try{(function(){
const curR=()=>{const lv=document.getElementById('v-live'),h=document.querySelector('#lvroom .rhd');if(!lv||!lv.classList.contains('room')||!h)return null;const t=h.querySelectorAll('.t');if(t.length!=2)return null;const a=t[0].textContent,b=t[1].textContent;return ROOM.R.filter(x=>x.a&&x.b&&a.includes(x.a)&&b.includes(x.b)).sort((p,q)=>(q.a+q.b).length-(p.a+p.b).length)[0]||null};
const L=x=>1/(1+Math.exp(-x)),cl=(v,m)=>Math.max(-m,Math.min(m,v)),sm=(a,k)=>a.reduce((s,p)=>s+(Number(p[k])||0),0);
const WP={ak47:2700,m4a1:2900,m4a1_silencer:2900,m4a4:3100,awp:4750,aug:3300,sg556:3000,famas:2050,galilar:1800,ssg08:1700,scar20:5000,g3sg1:5000,mp9:1250,mac10:1050,mp7:1500,mp5sd:1500,ump45:1200,p90:2350,bizon:1400,xm1014:2000,mag7:1300,nova:1050,sawedoff:1100,m249:5200,negev:1700,deagle:700,fiveseven:500,tec9:500,cz75a:500,p250:300,revolver:600};
const equip=T=>T.filter(p=>p.alive).reduce((s,p)=>s+(WP[String(p.weapon||'').replace('weapon_','')]||200)+(p.armor>0?(p.helmet?1000:650):0)+(p.kit?400:0),0);
const HIST=(function(){try{const v=JSON.parse(localStorage.getItem('7x-bot-hist')||'{}');return v&&typeof v==='object'&&Date.now()-(v._t||0)<43200000?v:{};}catch(e){return {};}})();
function saveHist(){try{HIST._t=Date.now();localStorage.setItem('7x-bot-hist',JSON.stringify(HIST));}catch(e){}}
const half=k=>k<12?0:k<24?1:2+Math.floor((k-24)/3);
function model(r){const st=r.st||{},a=Number(st.round1)||0,b=Number(st.round2)||0,n=a+b;const A=r.pl.filter(p=>p.A),B=r.pl.filter(p=>!p.A);if(!A.length||!B.length)return null;
 const sA=(A.find(p=>p.side)||{}).side=='CT'?1:-1,CT=0.18,why=[];
 const rl=(r.log||[]).filter(e=>e.kind=='round'),last=rl.slice(0,6),wA=last.filter(e=>e.actor==r.a).length;
 const mom=last.length?(wA/last.length-0.5)*0.8*Math.min(1,last.length/4):0;
 const kA=sm(A,'kills'),dA=sm(A,'deaths'),kB=sm(B,'kills'),dB=sm(B,'deaths');const kdA=kA/Math.max(1,dA),kdB=kB/Math.max(1,dB);const fire=cl((kdA-kdB)*0.35,0.4);
 const sc=n?cl((a-b)/Math.max(6,n)*0.6,0.3):0;
 const fz=(()=>{const k=n>=13?14:2,e=rl.find(x=>Number(x.round_number)===k);return e&&n<(k==2?12:24)?(e.actor==r.a?0.25:-0.25):0})();const base=mom+fire+sc+fz;
 const eqA=equip(A),eqB=equip(B),mA=sm(A,'money'),mB=sm(B,'money'),eco=cl((eqA-eqB)/14000+(mA-mB)/40000,0.6);
 const pr=k=>L((k==n?base:base*0.3)+(half(k)==half(n)?sA:-sA)*CT+(k==n?eco:k==n+1?eco*0.35:0));
 const memo={};const W=(x,y)=>{if(x>=13&&x+y<=24)return 1;if(y>=13&&x+y<=24)return 0;if(x+y>=24){const p=pr(x+y);return L(2*Math.log(p/(1-p))+(x-y)*1.1)}const k=x+'_'+y;if(k in memo)return memo[k];const p=pr(x+y);return memo[k]=p*W(x+1,y)+(1-p)*W(x,y+1)};
 const alA=A.filter(p=>p.alive).length,alB=B.filter(p=>p.alive).length,hA=A.filter(p=>p.alive).reduce((s,p)=>s+(p.hp||0),0),hB=B.filter(p=>p.alive).reduce((s,p)=>s+(p.hp||0),0);
 const lg=(r.log||[])[0],plant=lg&&lg.kind=='plant'&&Number(lg.round_number)===n+1;
 let q=pr(n);const mid=alA+alB<A.length+B.length||hA+hB<(A.length+B.length)*100;
 if(mid){q=L(Math.log(q/(1-q))+(alA-alB)*0.85+(hA-hB)/250+(plant?(sA<0?0.9:-0.9):0));if(!alA)q=0.02;if(!alB)q=0.98}
 let P=q*W(a+1,b)+(1-q)*W(a,b+1);P=Math.min(0.97,Math.max(0.03,P));
 const nm=(v,t)=>v?t:'';
 why.push('Lados: <b>'+r.a+' '+(sA>0?'CT':'TR')+'</b> × <b>'+r.b+' '+(sA>0?'TR':'CT')+'</b>'+(n<12?' · vira p/ <b>'+(sA>0?'TR':'CT')+'</b> no R13'+(sA<0&&a>b?' (liderando de TR, melhor ainda)':''):''));
 const H=HIST[r.a+'|'+r.b]=HIST[r.a+'|'+r.b]||{};if(!H[n+1]&&!mid){H[n+1]=[eqA,eqB];saveHist();}
 why.push('Equipamento: <b>$'+(eqA/1000).toFixed(1)+'k × $'+(eqB/1000).toFixed(1)+'k</b>'+(Math.abs(eqA-eqB)>5000?' · '+(eqA>eqB?r.a:r.b)+' mais armado':'')+' · caixa $'+(mA/1000).toFixed(1)+'k × $'+(mB/1000).toFixed(1)+'k');
 const wpn=T=>T.filter(p=>p.alive&&p.weapon).map(p=>String(p.weapon).replace('weapon_','').replace('m4a1_silencer','m4a1-s')).join(', ');if(wpn(A)||wpn(B))why.push('Armas: <b>'+(wpn(A)||'—')+'</b> × <b>'+(wpn(B)||'—')+'</b>');
 const pis=rl.filter(e=>Number(e.round_number)===1||Number(e.round_number)===13);if(pis.length)why.push('Pistol: '+pis.map(e=>'<b>'+e.actor+'</b> (R'+e.round_number+')').join(', '));
 if(rl[0]){let k=0;while(rl[k]&&rl[k].actor==rl[0].actor)k++;why.push('Último round: <b>'+rl[0].actor+'</b>'+(k>1?' · <b>'+k+' seguidos</b>':'')+(rl[0].extra?' ('+rl[0].extra+')':''))}
 const buy=v=>v<4000?'eco':v<15000?'força':'full';const lines=[];for(const e of rl.slice(0,3)){const h=H[Number(e.round_number)];if(h)lines.push('R'+e.round_number+': '+r.a+' '+buy(h[0])+' × '+r.b+' '+buy(h[1])+' → <b>'+e.actor+'</b>')}if(lines.length)why.push('Compras: '+lines.join(' · '));
 const p1=rl.find(e=>Number(e.round_number)===1),r2=rl.find(e=>Number(e.round_number)===2),p13=rl.find(e=>Number(e.round_number)===13),r14=rl.find(e=>Number(e.round_number)===14);
 for(const [pp,nx] of [[p1,r2],[p13,r14]])if(pp&&nx)why.push('<b>'+nx.actor+'</b> ganhou o forçado (R'+nx.round_number+')'+(pp.actor==nx.actor?' · pistol + forçado':' · virou depois de perder o pistol')+' · vantagem');
 for(const e of rl.slice(0,3)){const h=H[Number(e.round_number)];if(!h)continue;const wA2=e.actor==r.a,we=wA2?h[0]:h[1],le=wA2?h[1]:h[0];if(le>0&&we<le*0.5){why.push('<b>'+e.actor+'</b> ganhou round de eco (R'+e.round_number+') · vantagem virou');break}}
 if(last.length)why.push('Momento: <b>'+r.a+' '+wA+'×'+(last.length-wA)+' '+r.b+'</b> nos últimos '+last.length+' rounds');
 why.push('Abates: <b>K/D '+kdA.toFixed(2)+' × '+kdB.toFixed(2)+'</b>');
 if(mid)why.push('Round atual: <b>'+alA+'×'+alB+' vivos</b>, HP '+hA+'×'+hB+(plant?' · bomba plantada':''));
 return {P,why,a,b,sA}}
function recolor(pm){const ps=pm.querySelectorAll('.chn p');if(ps.length<2)return;const ct=ps[0].textContent.indexOf('· CT')>=0;ps[0].style.color=ct?'#3fd8ff':'#ff9f43';ps[1].style.color=ct?'#ff9f43':'#3fd8ff';const c=pm.querySelectorAll('.ring circle');if(c.length==2){c[1].setAttribute('stroke',ct?'#3fd8ff':'#ff9f43');c[0].setAttribute('stroke',ct?'#ff9f43':'#3fd8ff')}}
function draw(){try{const pm=[...document.querySelectorAll('#lvroom .panel')].find(p=>{const h=p.querySelector('.ph');return h&&h.textContent.indexOf('Chance pelo mercado')===0});const old=document.getElementById('botch');if(!pm){if(old)old.remove();return}
 recolor(pm);const r=curR();const m=r&&model(r);if(!m){if(old)old.remove();return}
 let el=old;if(!el||el.previousElementSibling!==pm){if(el)el.remove();el=document.createElement('div');el.className='panel';el.id='botch';pm.after(el)}
 const BL='#3fd8ff',OR='#ff9f43',cA=m.sA>0?BL:OR,cB=m.sA>0?OR:BL;const pa=m.P,P=Math.round(pa*100),C=2*Math.PI*36,h=new Date(Date.now()-3*3600e3).toISOString().slice(11,19);
 const escB=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const html='<div class="ph">Estimativa ao vivo · telemetria local<small>'+h+'</small></div><div class="chn"><svg class="ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="36" fill="none" stroke="'+cB+'" stroke-width="7"/><circle cx="42" cy="42" r="36" fill="none" stroke="'+cA+'" stroke-width="7" stroke-dasharray="'+(C*pa)+' '+C+'" transform="rotate(-90 42 42)" stroke-linecap="round"/><text x="42" y="47" text-anchor="middle" fill="#fff" style="font:800 17px JetBrains Mono">'+(P>=50?P:100-P)+'%</text></svg><div><p style="color:'+cA+'">'+escB(r.a)+' · '+(m.sA>0?'CT':'TR')+' · '+P+'%</p><p style="color:'+cB+'">'+escB(r.b)+' · '+(m.sA>0?'TR':'CT')+' · '+(100-P)+'%</p><ul><li>'+m.why.join('</li><li>')+'</li></ul></div></div>';
 if(el.dataset.h!==html){el.innerHTML=html;el.dataset.h=html}}catch(e){}}
setInterval(()=>{const lv=document.getElementById('v-live');if(lv&&lv.classList.contains('room'))draw()},1000);const _lvr=document.getElementById('lvroom');if(_lvr)new MutationObserver(()=>{if(!document.getElementById('botch'))draw()}).observe(_lvr,{childList:true,subtree:true});

})()}catch(e){}</script>
<script>try{(function(){
/* === v2.0.37/41: Resultados filters + Full-screen Encerradas + Top 30 detail modal === */
  const st = document.createElement('style');
  st.textContent = \`
    .res-fbar{display:flex;flex-wrap:wrap;gap:8px;padding:12px 16px 0;align-items:center}
    .res-fbar button{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:var(--mut);border-radius:999px;padding:5px 13px;font-size:12px;font-weight:600;cursor:pointer;transition:.15s}
    .res-fbar button:hover{color:#fff;border-color:rgba(255,255,255,.25)}
    .res-fbar button.on{background:#ff2d55;border-color:#ff2d55;color:#fff}
    .fin-day-sel{background:#12151f;border:1px solid rgba(255,255,255,.12);color:#e2e8f0;border-radius:10px;padding:6px 10px;font-size:12px;cursor:pointer;outline:none}
    #v-live.fin-full .lvg{display:block!important}
    #v-live.fin-full .lvg > div:first-child{display:none!important}
    #v-live.fin-full .lvg > div:last-child{width:100%!important;max-width:none!important}
    #v-live.fin-full #mini, #v-live.fin-full #bnow{display:none!important}
    #v-live.fin-full .lvg > div:last-child > .panel:nth-child(2){display:none!important}
    #v-live.fin-full #lvfin{max-height:none!important;display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:10px;padding:12px}
    #v-live.fin-full #lvfin .fn{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 14px;cursor:pointer;transition:.15s}
    #v-live.fin-full #lvfin .fn:hover{border-color:#ff2d55;background:rgba(255,45,85,.06)}
    #fin-detail{display:none;margin-top:14px}
    #fin-detail.on{display:block}
    #v-live.fin-detail-open .lvg, #v-live.fin-detail-open .lvbar, #v-live.fin-detail-open .lvtours{display:none!important}
    .fd-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
    .fd-back{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:#fff;border-radius:10px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer}
    .fd-back:hover{border-color:#ff2d55}
    .fd-grid{display:grid;grid-template-columns:1.15fr .85fr;gap:14px}
    @media(max-width:980px){.fd-grid{grid-template-columns:1fr}}
    .fd-hero{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 20px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.09);border-radius:14px;margin-bottom:14px;flex-wrap:wrap}
    .fd-score{font:800 28px 'JetBrains Mono',monospace;letter-spacing:2px}
    .fd-maps{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;margin-top:10px}
    .fd-map{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:10px 12px}
    .fd-mkts{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
    .fd-mkts button{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:var(--mut);border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:600;cursor:pointer}
    .fd-mkts button.on{background:#ff2d55;border-color:#ff2d55;color:#fff}
    .fd-sides{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    @media(max-width:680px){.fd-sides{grid-template-columns:1fr}}
    .fd-wrow{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-radius:7px;font-size:12px;background:rgba(255,255,255,.025);margin-bottom:4px}
    .fd-wrow a{color:#cbd5e1;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .fd-wrow a:hover{color:#3fd8ff;text-decoration:underline}
    .fd-dec{padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);margin-bottom:8px;font-size:12px;line-height:1.45}
    .fd-tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;margin-right:6px}
    .fd-ok{background:rgba(46,229,157,.16);color:#2ee59d}
    .fd-err{background:rgba(255,45,85,.16);color:#ff4d6d}
    .fd-neu{background:rgba(63,216,255,.14);color:#3fd8ff}
  \`;
  document.head.appendChild(st);

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const usdFmt = n => 'US$ ' + Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const shortW = a => a && a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : (a || '—');
  const BR = -3 * 3600e3;
  const dkL = t => new Date(t + BR).toISOString().slice(0, 10);
  const hmL = t => { const d = new Date(t + BR); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
  const lgL = (n, s) => {
    const src = (typeof LVD !== 'undefined' && LVD && LVD.L && LVD.L[n]) || '';
    return src ? \`<img class="lvlogo" style="width:\${s}px;height:\${s}px" src="\${src}" alt="">\`
      : \`<span class="lvini" style="width:\${s}px;height:\${s}px">\${String(n || '?').split(/\\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase()}</span>\`;
  };
  const shortT = t => String(t || '').replace('ESL Challenger League Season 52', 'ESL CL S52').replace(' 2026', '');
  const dnameL = k => {
    const today = dkL(Date.now());
    const d = new Date(k + 'T12:00:00Z');
    const diff = Math.round((d - new Date(today + 'T12:00:00Z')) / 864e5);
    const w = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][d.getUTCDay()];
    const dd = k.slice(8) + '/' + k.slice(5, 7);
    return [diff === 0 ? 'Hoje' : diff === -1 ? 'Ontem' : dd, dd + ' · ' + w];
  };
  const allFin = () => ((typeof LVD !== 'undefined' && LVD && Array.isArray(LVD.M)) ? LVD.M : [])
    .filter(m => m.status === 'finished')
    .map(m => ({ ...m, t: new Date(m.at).getTime() }));

  /* --- 1. ABA RESULTADOS: filtros Todas / Abertas / Win / Loss / Sold --- */
  let resFilter = 'closed';
  try {
    const tblPanel = document.querySelector('#v-res #bets')?.closest('.panel');
    if (tblPanel && !document.getElementById('res-fbar') && typeof OPEN !== 'undefined' && typeof RES !== 'undefined') {
      const bar = document.createElement('div');
      bar.id = 'res-fbar';
      bar.className = 'res-fbar';
      tblPanel.prepend(bar);
      function paintResTable() {
        const allRows = [
          ...OPEN.map(r => ({ ...r, p: null, T: Date.parse(r.t), kind: 'open' })),
          ...RES.slice().reverse().map(r => ({ ...r, kind: r.k === 'venda' ? 'sold' : (r.p > 0 ? 'win' : 'loss') }))
        ];
        const cnt = {
          closed: allRows.filter(r => r.kind !== 'open').length,
          open: allRows.filter(r => r.kind === 'open').length,
          win: allRows.filter(r => r.kind === 'win').length,
          loss: allRows.filter(r => r.kind === 'loss').length,
          sold: allRows.filter(r => r.kind === 'sold').length,
        };
        const defs = [
          ['closed', \`Fechadas (\${cnt.closed})\`],
          ['open', \`Abertas (\${cnt.open})\`],
          ['win', \`Win (\${cnt.win})\`],
          ['loss', \`Loss (\${cnt.loss})\`],
          ['sold', \`Sold (\${cnt.sold})\`],
        ];
        bar.innerHTML = defs.map(([k, lb]) => \`<button data-rf="\${k}" class="\${resFilter === k ? 'on' : ''}">\${lb}</button>\`).join('');
        bar.querySelectorAll('button').forEach(b => b.onclick = () => { resFilter = b.dataset.rf; paintResTable(); });
        const list = resFilter === 'closed' ? allRows.filter(r => r.kind !== 'open') : allRows.filter(r => r.kind === resFilter);
        const tbody = document.getElementById('bets');
        if (!tbody) return;
        tbody.innerHTML = list.length ? list.map(r => {
          const badge = r.p == null
            ? '<span class="chip live">aberta</span>'
            : \`<span class="\${r.p > 0 ? 'pos' : 'neg'}">\${money(r.p)}</span> <span style="color:var(--mut);font-size:11px">\${r.k === 'venda' ? 'sold' : (r.p > 0 ? 'win' : 'loss')}</span>\`;
          return \`<tr><td><div class="tc">\${logo(r.s.replace(/ [+-][\\d.]+$/, ''), 28)}<b>\${esc(r.s)}</b></div><div style="color:var(--mut);font-size:11.5px;margin-top:2px">\${esc(r.a)} × \${esc(r.b)}</div></td><td style="color:var(--mut)">\${esc(r.mk)}</td><td><code>\${r.o ? r.o.toFixed(2) : '—'}</code></td><td style="color:var(--mut);font-size:12px">\${hm(r.T)}</td><td>\${badge}</td></tr>\`;
        }).join('') : \`<tr><td colspan="5" style="text-align:center;color:var(--mut);padding:20px">Nenhuma aposta neste filtro.</td></tr>\`;
      }
      window.__7xPaintRes = paintResTable;
      paintResTable();
    }
  } catch (e) { console.error('res-filters', e); }

  /* --- 2. ABA AO VIVO -> ENCERRADAS EM TELA CHEIA + FILTRO POR DIA + DETALHE TOP 30 --- */
  let finDay = 'all';
  let activeFinMatch = null;
  let activeFinData = { detail: null, room: null, loaded: false };
  let activeFinMkt = 0;

  function ensureFinUi() {
    const vlive = document.getElementById('v-live');
    if (!vlive) return;
    const lvb = vlive.querySelector('.lvbar');
    if (lvb && !document.getElementById('fin-day-sel')) {
      const sel = document.createElement('select');
      sel.id = 'fin-day-sel';
      sel.className = 'fin-day-sel';
      sel.style.display = 'none';
      const days = [...new Set(allFin().map(m => dkL(m.t)))].sort().reverse();
      sel.innerHTML = \`<option value="all">Todos os dias</option>\` + days.map(d => {
        const [a, b] = dnameL(d);
        return \`<option value="\${d}">\${esc(a)} (\${esc(b)})</option>\`;
      }).join('');
      sel.value = finDay;
      sel.onchange = () => { finDay = sel.value; syncFinishedView(); };
      lvb.appendChild(sel);
    }
    if (!document.getElementById('fin-detail')) {
      const box = document.createElement('div');
      box.id = 'fin-detail';
      vlive.appendChild(box);
    }
  }

  function closeFinDetail() {
    activeFinMatch = null;
    const vlive = document.getElementById('v-live');
    const box = document.getElementById('fin-detail');
    if (vlive) vlive.classList.remove('fin-detail-open');
    if (box) { box.classList.remove('on'); box.innerHTML = ''; }
  }

  function renderFinDetail() {
    const m = activeFinMatch;
    const box = document.getElementById('fin-detail');
    const vlive = document.getElementById('v-live');
    if (!m || !box || !vlive) return;
    vlive.classList.add('fin-detail-open');
    box.classList.add('on');

    const wA = (m.s1 ?? 0) > (m.s2 ?? 0);
    const winnerName = wA ? m.a : m.b;
    const det = activeFinData.detail || {};
    const rm = activeFinData.room || {};

    const mapsRaw = Array.isArray(rm.maps) ? rm.maps : (Array.isArray(rm.map_scores) ? rm.map_scores : []);
    const mapsHtml = mapsRaw.length ? \`<div class="fd-maps">\` + mapsRaw.map((mp, idx) => {
      const mn = esc(String(mp.map_name || mp.map || \`Mapa \${idx + 1}\`).replace(/^de_/, ''));
      const s1 = mp.score1 ?? mp.team1_score ?? mp.s1 ?? '—';
      const s2 = mp.score2 ?? mp.team2_score ?? mp.s2 ?? '—';
      const winM = Number(s1) > Number(s2) ? m.a : (Number(s2) > Number(s1) ? m.b : (mp.winner || ''));
      return \`<div class="fd-map"><div style="font-size:11px;color:var(--mut)">Mapa \${idx + 1} · <b style="color:#fff">\${mn}</b></div><div style="font:700 18px 'JetBrains Mono',monospace;margin:4px 0">\${esc(s1)} – \${esc(s2)}</div>\${winM ? \`<div style="font-size:11px;color:#2ee59d">Venceu: \${esc(winM)}</div>\` : ''}</div>\`;
    }).join('') + \`</div>\`
      : \`<div class="note" style="margin-top:8px">Placar final da série: <b>\${esc(m.a)} \${m.s1 ?? 0}–\${m.s2 ?? 0} \${esc(m.b)}</b>.</div>\`;

    const fxMatch = (typeof FX !== 'undefined' && Array.isArray(FX))
      ? FX.find(x => (m.id && x.id === m.id) || (norm(x.a) === norm(m.a) && norm(x.b) === norm(m.b)))
      : null;
    const hasSides = arr => Array.isArray(arr) && arr.some(x => Array.isArray(x.sides) && x.sides.some(sd => Array.isArray(sd.top) && sd.top.length));
    const rawBy = hasSides(det.byMarket) ? det.byMarket : (hasSides(det.marketTop) ? det.marketTop : (fxMatch?.by || []));
    let mkts = rawBy.map(bm => ({
      label: bm.label || bm.market || 'Série (ML)',
      sides: (Array.isArray(bm.sides) ? bm.sides : []).map(sd => ({
        name: sd.name || sd.side || '?',
        usd: Number(sd.usd || 0),
        top: (Array.isArray(sd.top) ? sd.top : []).slice(0, 30)
      }))
    })).filter(x => x.sides.length);
    if (!mkts.length) {
      const flat = Array.isArray(det.topWallets) ? det.topWallets : (fxMatch && Array.isArray(fxMatch.top) ? fxMatch.top : []);
      if (flat.length) {
        const byM = new Map();
        const addW = (lbl, sideIdx, w) => {
          const cur = byM.get(lbl) || { label: lbl, sides: [{ name: m.a, usd: 0, top: [] }, { name: m.b, usd: 0, top: [] }] };
          const sd = cur.sides[sideIdx];
          sd.usd += Number(w.usd || 0);
          sd.top.push({ wallet: w.wallet, alias: w.alias || null, usd: Number(w.usd || 0) });
          byM.set(lbl, cur);
        };
        flat.forEach(w => {
          const sIdx = w.holding === 'B' || Number(w.toB || 0) > Number(w.toA || 0) ? 1 : 0;
          const mlist = Array.isArray(w.markets) && w.markets.length ? w.markets : ['Série (ML)'];
          mlist.forEach(ml => addW(String(ml), sIdx, w));
        });
        mkts = Array.from(byM.values()).map(x => ({
          ...x,
          sides: x.sides.map(sd => ({ ...sd, top: sd.top.sort((p, q) => q.usd - p.usd).slice(0, 30) }))
        }));
      }
    }

    let walletsHtml = '<div class="note">Carregando Top 10 carteiras por mercado…</div>';
    if (activeFinData.loaded) {
      if (!mkts.length) {
        const flat = Array.isArray(det.topWallets) ? det.topWallets.slice(0, 10) : (fxMatch && Array.isArray(fxMatch.top) ? fxMatch.top.slice(0, 10) : []);
        if (flat.length) {
          walletsHtml = flat.map((w, idx) => \`<div class="fd-wrow"><span style="color:var(--mut);width:22px">\${idx + 1}.</span><a href="https://polymarket.com/profile/\${esc(w.wallet)}" target="_blank">\${esc(w.alias || shortW(w.wallet))}</a><b style="color:#3fd8ff">\${usdFmt(w.usd)}</b></div>\`).join('');
        } else {
          walletsHtml = '<div class="note">Sem fluxo de carteiras registrado na Polymarket para esta partida.</div>';
        }
      }
      else {
        if (activeFinMkt >= mkts.length) activeFinMkt = 0;
        const curM = mkts[activeFinMkt];
        walletsHtml = \`<div class="fd-mkts">\${mkts.map((x, k) => \`<button data-fm="\${k}" class="\${k === activeFinMkt ? 'on' : ''}">\${esc(x.label)}</button>\`).join('')}</div>\` +
          \`<div class="fd-sides">\${curM.sides.map((sd, si) => \`<div><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:6px;color:\${si === 0 ? '#ff9f43' : '#3fd8ff'}"><span>\${esc(sd.name)}</span><span>\${usdFmt(sd.usd)}</span></div>\` +
          (sd.top.length ? sd.top.slice(0, 10).map((w, idx) => \`<div class="fd-wrow"><span style="color:var(--mut);width:20px">\${idx + 1}.</span><a href="https://polymarket.com/profile/\${esc(w.wallet)}" target="_blank">\${esc(w.alias || shortW(w.wallet))}</a><b style="color:\${si === 0 ? '#ff9f43' : '#3fd8ff'}">\${usdFmt(w.usd)}</b></div>\`).join('') : '<div class="note">Sem carteiras</div>') +
          \`</div>\`).join('')}</div>\`;
      }
    }

    const decs = typeof decsFor === 'function' ? decsFor(m.a, m.b) : [];
    const histAll = (typeof MIND !== 'undefined' && MIND && Array.isArray(MIND.hist)) ? MIND.hist.filter(r => {
      const x = norm(r.t1), y = norm(r.t2), A = norm(m.a), B = norm(m.b);
      return (x === A && y === B) || (x === B && y === A);
    }) : [];
    const brainItems = decs.length ? decs : histAll;
    let brainHtml = \`<div class="fd-dec"><span class="fd-tag fd-ok">RESULTADO REAL</span><b>\${esc(winnerName)} venceu (\${m.s1 ?? 0}–\${m.s2 ?? 0})</b></div>\`;
    if (!brainItems.length) brainHtml += '<div class="note">Nenhuma leitura do Cérebro registrada antes/durante esta partida.</div>';
    else {
      brainHtml += brainItems.slice(0, 12).map(d => {
        const evLines = Array.isArray(d.details?.evidence) ? d.details.evidence.map(e => e.description) : (Array.isArray(d.lines) ? d.lines : []);
        const leanedWinner = norm(evLines.join(' ')).includes(norm(winnerName));
        const modeLb = (typeof MODE !== 'undefined' && MODE[d.mode]) ? MODE[d.mode] : (d.mode || 'modelo');
        const catLb = (typeof NAME !== 'undefined' && NAME[d.category]) ? NAME[d.category] : (d.category || 'análise');
        const tagCls = d.category === 'entrada_simulada' ? (leanedWinner ? 'fd-ok' : 'fd-err') : 'fd-neu';
        const corrTxt = d.category === 'entrada_simulada' ? (leanedWinner ? '· Pós-jogo: confirmado' : '· Pós-jogo: divergiu do placar') : '';
        return \`<div class="fd-dec"><div><span class="fd-tag \${tagCls}">\${esc(catLb)} · \${esc(modeLb)}</span><small style="color:var(--mut)">\${d.at ? hm(Date.parse(d.at)) : ''} \${esc(corrTxt)}</small></div><div style="margin-top:6px;color:#cbd5e1">\${evLines.slice(0, 6).map(l => \`<div>• \${esc(l)}</div>\`).join('')}</div></div>\`;
      }).join('');
    }

    box.innerHTML = \`
      <div class="fd-top">
        <button class="fd-back" id="fd-back-btn">← Voltar às encerradas</button>
        <span style="color:var(--mut);font-size:12px">\${esc(m.tour)} · \${esc(m.format)} · \${hmL(m.t)}</span>
      </div>
      <div class="fd-hero">
        <div style="display:flex;align-items:center;gap:10px">\${lgL(m.a, 34)}<b style="font-size:18px;color:\${wA ? '#2ee59d' : '#fff'}">\${esc(m.a)}</b></div>
        <div class="fd-score"><span style="color:\${wA ? '#2ee59d' : 'var(--mut)'}">\${m.s1 ?? 0}</span> : <span style="color:\${!wA ? '#2ee59d' : 'var(--mut)'}">\${m.s2 ?? 0}</span></div>
        <div style="display:flex;align-items:center;gap:10px"><b style="font-size:18px;color:\${!wA ? '#2ee59d' : '#fff'}">\${esc(m.b)}</b>\${lgL(m.b, 34)}</div>
      </div>
      <div class="panel" style="padding:14px 16px;margin-bottom:14px"><div class="ph" style="padding:0 0 8px">Mapas da partida</div>\${mapsHtml}</div>
      <div class="fd-grid">
        <div class="panel" style="padding:14px 16px"><div class="ph" style="padding:0 0 6px">Maiores carteiras por mercado · Top 10</div>\${walletsHtml}</div>
        <div class="panel" style="padding:14px 16px"><div class="ph" style="padding:0 0 6px">Análise do Cérebro · Antes & Depois</div>\${brainHtml}</div>
      </div>
    \`;
    document.getElementById('fd-back-btn').onclick = closeFinDetail;
    box.querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { activeFinMkt = Number(b.dataset.fm); renderFinDetail(); });
  }

  function openFinMatch(a, b) {
    const m = allFin().find(x => norm(x.a) === norm(a) && norm(x.b) === norm(b));
    if (!m) return false;
    const fxHit = (typeof FX !== 'undefined' && Array.isArray(FX))
      ? FX.find(x => (m.id && x.id === m.id) || (norm(x.a) === norm(m.a) && norm(x.b) === norm(m.b)) || (norm(x.a) === norm(m.b) && norm(x.b) === norm(m.a)))
      : null;
    const mid = m.id || (fxHit && fxHit.id) || '';
    activeFinMatch = { ...m, id: mid };
    activeFinMkt = 0;
    activeFinData = { detail: null, room: null, loaded: !mid };
    renderFinDetail();
    if (mid) parent.postMessage({ type: '7x-fin-open', id: mid, a: m.a, b: m.b }, '*');
    return true;
  }

  function syncFinishedView() {
    ensureFinUi();
    const vlive = document.getElementById('v-live');
    if (!vlive) return;
    const isFin = !!document.querySelector('#lvst button[data-s="finished"]')?.classList.contains('on');
    vlive.classList.toggle('fin-full', isFin);
    const sel = document.getElementById('fin-day-sel');
    if (sel) sel.style.display = isFin ? '' : 'none';
    if (!isFin && activeFinMatch) closeFinDetail();

    if (isFin) {
      const qStr = (document.getElementById('lvq')?.value || '').trim().toLowerCase();
      const tourOn = document.querySelector('#lvtours button.on')?.dataset.t || '';
      const D = allFin()
        .filter(m => (!tourOn || m.tour === tourOn) && (finDay === 'all' || dkL(m.t) === finDay) && (!qStr || [m.a, m.b, m.tour].some(x => String(x || '').toLowerCase().includes(qStr))))
        .sort((x, y) => y.t - x.t);
      const lvfinEl = document.getElementById('lvfin');
      const lvfnEl = document.getElementById('lvfn');
      if (lvfinEl) {
        lvfinEl.innerHTML = D.length ? D.map(m => {
          const w = (m.s1 ?? 0) > (m.s2 ?? 0);
          return \`<div class="fn" data-a="\${esc(m.a)}" data-b="\${esc(m.b)}"><div class="t r \${w ? '' : 'l'}"><span>\${esc(m.a)}</span>\${lgL(m.a, 24)}</div><b><span style="color:\${w ? 'var(--gr)' : 'var(--mut)'}">\${m.s1 ?? 0}</span>–<span style="color:\${w ? 'var(--mut)' : 'var(--gr)'}">\${m.s2 ?? 0}</span></b><div class="t \${w ? 'l' : ''}">\${lgL(m.b, 24)}<span>\${esc(m.b)}</span></div><small>\${hmL(m.t)} · \${esc(shortT(m.tour))}</small></div>\`;
        }).join('') : '<div class="note" style="padding:16px">Nenhuma encerrada com esses filtros.</div>';
      }
      if (lvfnEl) lvfnEl.textContent = D.length + ' séries';
    }
    document.querySelectorAll('#lvfin .fn[data-a]').forEach(el => {
      el.onclick = () => openFinMatch(el.dataset.a, el.dataset.b);
    });
  }

  addEventListener('7x-hydrated', () => { try { syncFinishedView(); } catch (_) {} });
  addEventListener('message', e => {
    const d = e.data;
    if (d && d.type === '7x-fin-data' && activeFinMatch && d.id === activeFinMatch.id) {
      activeFinData = { detail: d.detail || {}, room: d.room || {}, loaded: true };
      renderFinDetail();
    }
  });

  document.addEventListener('click', e => {
    const fn = e.target && e.target.closest ? e.target.closest('#lvfin .fn[data-a]') : null;
    if (fn) { e.preventDefault(); e.stopImmediatePropagation(); openFinMatch(fn.dataset.a, fn.dataset.b); }
  }, true);
  document.getElementById('lvst')?.addEventListener('click', () => setTimeout(syncFinishedView, 25));
  document.getElementById('lvtours')?.addEventListener('click', () => setTimeout(syncFinishedView, 20));
  document.getElementById('lvq')?.addEventListener('input', () => setTimeout(syncFinishedView, 20));
  syncFinishedView();
})()}catch(e){console.error('v37',e)}</script>

<script>try{(function(){
/* === v2.0.38/41: Nomes simples e padronizados em todo o app === */
  const SIMPLE = {
    entrada_simulada: 'Apostou',
    venda_simulada: 'Vendeu antes',
    revisao_venda: 'Revisão da venda',
    sinal_simulado: 'Boa odd (não entrou)',
    sem_valor: 'Odd sem lucro',
    divergencia_mercado: 'Odd longe do modelo',
    sinais_divergentes: 'Sinais contra',
    fix_sem_gatilho: 'Sem suspeita de fix',
    telemetria_indisponivel: 'Sem placar ao vivo',
    cotacao_indisponivel: 'Sem odd aberta',
    modelo_indisponivel: 'Sem dados dos times',
    fora_da_fase: 'Jogo fora de hora',
    evidencia_insuficiente: 'Poucos motivos',
    evidencia_indisponivel: 'Poucos motivos',
  };
  const TEXT_MAP = [
    ['Sem telemetria', 'Sem placar ao vivo'],
    ['Telemetria indisponível', 'Sem placar ao vivo'],
    ['Telemetria indisponivel', 'Sem placar ao vivo'],
    ['Fix sem gatilho', 'Sem suspeita de fix'],
    ['revisao_venda', 'Revisão da venda'],
    ['sinais_divergentes', 'Sinais contra'],
    ['evidencia_insuficiente', 'Poucos motivos'],
    ['evidencia_indisponivel', 'Poucos motivos'],
    ['fora_da_fase', 'Jogo fora de hora'],
    ['Fora da fase', 'Jogo fora de hora'],
    ['Sem cotação', 'Sem odd aberta'],
    ['Sem cotacao', 'Sem odd aberta'],
    ['Sem modelo', 'Sem dados dos times'],
    ['Modelo sem dados', 'Sem dados dos times'],
    ['EV positivo', 'Boa odd (não entrou)'],
    ['Sinal simulado', 'Boa odd (não entrou)'],
    ['Entrada simulada', 'Apostou'],
    ['Sem valor na odd', 'Odd sem lucro'],
    ['Sem valor', 'Odd sem lucro'],
    ['Divergência', 'Odd longe do modelo'],
  ];
  if (typeof NAME === 'object' && NAME) Object.assign(NAME, SIMPLE);
  if (typeof fun !== 'undefined' && typeof GL !== 'undefined' && typeof GMAX !== 'undefined' && typeof COL !== 'undefined') {
    fun.innerHTML = GL.map(([c, n]) => {
      const col = COL[c] || '#8b90a0';
      const lbl = SIMPLE[c] || c.replace(/_/g, ' ');
      return \`<div class="fr"><div>\${lbl}<div class="bar"><i style="width:\${Math.max(3, Math.sqrt(n / GMAX) * 100)}%;background:\${col};box-shadow:0 0 8px \${col}"></i></div></div><b>\${n.toLocaleString('pt-BR')}</b></div>\`;
    }).join('');
  }
  function simplifyDom(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      let t = node.nodeValue;
      if (!t || !t.trim()) continue;
      let changed = false;
      for (const [from, to] of TEXT_MAP) {
        if (t.includes(from)) { t = t.split(from).join(to); changed = true; }
      }
      if (t.trim() === 'Entrada') { t = t.replace('Entrada', 'Apostou'); changed = true; }
      if (t.trim() === 'Venda') { t = t.replace('Venda', 'Vendeu antes'); changed = true; }
      if (changed) node.nodeValue = t;
    }
  }
  simplifyDom(document.body);
  const _sq = new Set(); let _st = 0;
  new MutationObserver(muts => {
    for (const m of muts) if (m.addedNodes && m.addedNodes.length) m.addedNodes.forEach(n => { if (n.nodeType === 1) _sq.add(n); });
    if (_sq.size && !_st) _st = setTimeout(() => { _st = 0; _sq.forEach(n => { if (n.isConnected) simplifyDom(n); }); _sq.clear(); }, 120);
  }).observe(document.body, { childList: true, subtree: true });
})()}catch(e){console.error('v38',e)}</script>

<script>try{(function(){
/* === v2.0.39/41: Nova aba Times (Ranking Valve + Dossiê com Simulação de Lucro por Faixa) === */
  const st = document.createElement('style');
  st.textContent = \`
    .tm-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:14px}
    .tm-search{background:#12151f;border:1px solid rgba(255,255,255,.12);color:#fff;border-radius:10px;padding:8px 13px;font-size:13px;min-width:240px;outline:none}
    .tm-search:focus{border-color:#ff2d55}
    .tm-sorts{display:flex;flex-wrap:wrap;gap:6px}
    .tm-sorts button{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:var(--mut);border-radius:999px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:.15s}
    .tm-sorts button.on{background:#ff2d55;border-color:#ff2d55;color:#fff}
    .tm-wrap{overflow-x:auto;border-radius:14px;border:1px solid rgba(255,255,255,.09);background:#0c0f17}
    .tm-tbl{width:100%;border-collapse:collapse;font-size:13px}
    .tm-tbl th[data-col]{cursor:pointer;user-select:none;transition:.15s}.tm-tbl th[data-col]:hover{background:rgba(255,45,85,.12);color:#fff}.tm-tbl th[data-col].on{background:rgba(255,45,85,.2);color:#fff;box-shadow:inset 0 -2px 0 #ff2d55}.tm-tbl th{padding:11px 10px;text-align:center;border-bottom:1px solid rgba(255,255,255,.08);border-right:1px solid rgba(255,255,255,.05);background:rgba(255,255,255,.025);font-weight:700;color:#e2e8f0}
    .tm-tbl th:first-child{text-align:left;padding-left:16px;min-width:210px}
    .tm-tbl th small{display:block;font-size:11px;font-weight:500;color:var(--mut);margin-top:2px}
    .tm-tbl tr.subh th{padding:6px 10px;font-size:11px;color:var(--mut);font-weight:600;letter-spacing:.6px;background:rgba(255,255,255,.015)}
    .tm-tbl td{padding:11px 10px;text-align:center;border-bottom:1px solid rgba(255,255,255,.06);border-right:1px solid rgba(255,255,255,.04);font-variant-numeric:tabular-nums}
    .tm-tbl td:first-child{text-align:left;padding-left:16px;vertical-align:middle}.tm-tbl .tc{display:flex;align-items:center;gap:10px}
    .tm-tbl tbody tr{cursor:pointer;transition:.12s}
    .tm-tbl tbody tr:hover{background:rgba(255,45,85,.07)}
    .tm-wl{font:700 15px 'JetBrains Mono',monospace;color:#f1f5f9}
    .tm-wr{display:block;font-size:11px;color:var(--mut);margin-top:2px}
    .tm-empty{color:rgba(255,255,255,.22);font-family:'JetBrains Mono',monospace}
    .tm-rk{display:inline-block;width:36px;text-align:right;flex-shrink:0;font:700 12px 'JetBrains Mono',monospace;color:#94a3b8}
    .tm-rk.vrs-top{color:#facc15}
    .tm-badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;margin-left:6px;vertical-align:middle}
    .tm-choker{background:rgba(255,45,85,.18);color:#ff5c7c}
    .tm-sharp{background:rgba(46,229,157,.16);color:#2ee59d}
    .tm-det-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:14px;margin-bottom:14px}
    @media(max-width:960px){.tm-det-grid{grid-template-columns:1fr}}
    .tm-stks{display:flex;gap:6px;align-items:center}
    .tm-stks button{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);color:var(--mut);border-radius:8px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer}
    .tm-stks button.on{background:#3fd8ff;border-color:#3fd8ff;color:#071326}
    .tm-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
    @media(max-width:760px){.tm-kpis{grid-template-columns:repeat(2,1fr)}}
    .tm-kpi{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 14px}
    .tm-kpi small{display:block;font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.5px}
    .tm-kpi b{display:block;font:800 20px 'JetBrains Mono',monospace;margin-top:4px}
  \`;
  document.head.appendChild(st);

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const usdS = v => (v >= 0 ? '+US$ ' : '−US$ ') + Math.abs(v).toFixed(2).replace('.', ',');
  const BUCKETS = [
    ['sf', 'Super Favorito', '1.00 – 1.20'],
    ['fav', 'Favorito', '1.21 – 1.69'],
    ['cf', 'Coinflip', '1.70 – 1.99'],
    ['ud', 'Underdog', '2.00 – 2.99'],
    ['sud', 'Super Underdog', '3.00+'],
  ];

  function seedTeamsFromApp() {
    const map = new Map();
    const put = (name, rk) => {
      const n = String(name || '').trim();
      if (!n) return;
      const k = n.toLowerCase();
      const prev = map.get(k);
      if (!prev) {
        map.set(k, { team_name: n, vrs_rank: rk || null, total_games: 0, sf_w: 0, sf_l: 0, fav_w: 0, fav_l: 0, cf_w: 0, cf_l: 0, ud_w: 0, ud_l: 0, sud_w: 0, sud_l: 0, perf_vs_odd: 0, fav_bo3_n: 0, fav_drop_pct: null, matches: [] });
      } else if (rk && (!prev.vrs_rank || rk < prev.vrs_rank)) {
        prev.vrs_rank = rk;
      }
    };
    const R = (typeof LVD !== 'undefined' && LVD && LVD.R) ? LVD.R : {};
    const L = (typeof LVD !== 'undefined' && LVD && LVD.L) ? LVD.L : {};
    const prettyByLow = {};
    Object.keys(L).forEach(k => { prettyByLow[k.toLowerCase()] = k; });
    ((typeof LVD !== 'undefined' && LVD && Array.isArray(LVD.M)) ? LVD.M : []).forEach(m => {
      if (m.a) prettyByLow[String(m.a).toLowerCase()] = m.a;
      if (m.b) prettyByLow[String(m.b).toLowerCase()] = m.b;
      put(m.a, R[String(m.a || '').toLowerCase()] || null);
      put(m.b, R[String(m.b || '').toLowerCase()] || null);
    });
    Object.entries(R).forEach(([k, rk]) => {
      const nice = prettyByLow[k] || k.replace(/\b\w/g, c => c.toUpperCase());
      put(nice, Number(rk) || null);
    });
    return Array.from(map.values());
  }
  function mergeTeams(dbRows) {
    const base = seedTeamsFromApp();
    const byLow = new Map(base.map(r => [String(r.team_name).toLowerCase(), r]));
    (Array.isArray(dbRows) ? dbRows : []).forEach(r => {
      const k = String(r.team_name || '').toLowerCase();
      if (!k) return;
      const ex = byLow.get(k);
      byLow.set(k, ex ? { ...ex, ...r, vrs_rank: r.vrs_rank || ex.vrs_rank } : r);
    });
    return Array.from(byLow.values());
  }
  let rows = seedTeamsFromApp();
  let loaded = true;
  let q = '';
  let sortBy = 'vrs', sortDir = -1;
  let selTeam = null;
  let simStake = 20;

  function vrsOf(r) {
    if (r.vrs_rank != null && Number(r.vrs_rank) > 0) return Number(r.vrs_rank);
    const map = (typeof LVD !== 'undefined' && LVD && LVD.R) ? LVD.R : {};
    const v = map[String(r.team_name || '').toLowerCase()];
    return v ? Number(v) : 9999;
  }

  const logoIndex = (function(){
    const exact = {}, normMap = {}, niceMap = {};
    const add = (k, url) => {
      if (!k || !url) return;
      const low = String(k).toLowerCase().trim();
      const nk = low.replace(/[^a-z0-9]/g, '');
      if (!exact[low]) exact[low] = url;
      if (nk && !normMap[nk]) normMap[nk] = url;
      if (!niceMap[low]) niceMap[low] = k;
      if (nk && !niceMap[nk]) niceMap[nk] = k;
    };
    const srcs = [
      (typeof LVD !== 'undefined' && LVD && LVD.L) ? LVD.L : {},
      (typeof LOGOS !== 'undefined' && LOGOS) ? LOGOS : {},
      (typeof L !== 'undefined' && L) ? L : {}
    ];
    srcs.forEach(obj => Object.entries(obj).forEach(([k, v]) => add(k, v)));
    return { exact, normMap, niceMap };
  })();
  function prettyName(name) {
    const low = String(name || '').toLowerCase().trim();
    const nk = low.replace(/[^a-z0-9]/g, '');
    return logoIndex.niceMap[low] || logoIndex.niceMap[nk] || String(name || '').replace(/\b\w/g, c => c.toUpperCase());
  }
  function teamIcon(name, size, logoFile) {
    const low = String(name || '').toLowerCase().trim();
    const nk = low.replace(/[^a-z0-9]/g, '');
    let src = (logoFile && /^[a-z0-9._-]+$/i.test(String(logoFile)) ? 'https://7x.70-34-199-35.sslip.io/windows/logo/' + logoFile : '')
      || logoIndex.exact[low] || logoIndex.normMap[nk] || '';
    if (!src && nk.length >= 4) {
      const hit = Object.keys(logoIndex.normMap).find(k => k.includes(nk) || nk.includes(k));
      if (hit) src = logoIndex.normMap[hit];
    }
    return src
      ? \`<div style="width:\${size}px;height:\${size}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0"><img class="lvlogo" style="width:\${size}px;height:\${size}px;object-fit:contain;display:block" src="\${src}" alt=""></div>\`
      : \`<span class="lvini" style="width:\${size}px;height:\${size}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">\${String(name || '?').replace(/[^a-zA-Z0-9]/g,'').slice(0, 2).toUpperCase()}</span>\`;
  }

  const opsNav = document.querySelector('.nav[data-v="ops"]');
  if (opsNav && !document.querySelector('.nav[data-v="teams"]')) {
    const nav = document.createElement('div');
    nav.className = 'nav';
    nav.dataset.v = 'teams';
    nav.innerHTML = \`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><span>Times</span><span class="bdg" style="margin-left:auto;background:#ff2d55;color:#fff;font-size:9px;padding:1px 6px;border-radius:999px;font-weight:700">NOVO</span>\`;
    nav.onclick = () => { selTeam = null; paintTeams(); if (typeof go === 'function') go('teams'); };
    opsNav.after(nav);
  }

  const opsView = document.getElementById('v-ops');
  if (opsView && !document.getElementById('v-teams')) {
    const sec = document.createElement('section');
    sec.className = 'view';
    sec.id = 'v-teams';
    sec.innerHTML = \`
      <div id="tm-list-view">
        <div class="hd">
          <div>
            <h1>Times · Ranking Valve & Odds</h1>
            <div class="sub">Clique em qualquer time para ver histórico contra quem jogou, odd exata e simulação de lucro por faixa (ML pré-match)</div>
          </div>
          <button class="ibtn" id="tm-reload">Atualizar</button>
        </div>
        <div class="tm-bar">
          <input id="tm-q" class="tm-search" placeholder="Buscar nome do time..." spellcheck="false">
          <div class="tm-sorts" id="tm-sorts">
            <button data-s="vrs" class="on">Ranking Valve</button>
            <button data-s="az">A – Z</button>
            <button data-s="games">Mais jogos</button>
            <button data-s="perf">Melhor vs. Odd</button>
            
          </div>
        </div>
        <div class="tm-wrap">
          <table class="tm-tbl">
            <thead>
              <tr>
                <th rowspan="2">Team · VRS</th>
                <th data-col="sf" title="Ordenar por Super Favorito">Super Favorito<small>1.00 – 1.20</small></th>
                <th data-col="fav" title="Ordenar por Favorito">Favorito<small>1.21 – 1.69</small></th>
                <th data-col="cf" title="Ordenar por Coinflip">Coinflip<small>1.70 – 1.99</small></th>
                <th data-col="ud" title="Ordenar por Underdog">Underdog<small>2.00 – 2.99</small></th>
                <th data-col="sud" title="Ordenar por Super Underdog">Super Underdog<small>3.00+</small></th>
                <th data-col="perf" title="Ordenar por Perf vs. Odd">Perf vs. Odd<small>Cede mapa (+1.5)</small></th>
              </tr>
              <tr class="subh">
                <th>W - L</th><th>W - L</th><th>W - L</th><th>W - L</th><th>W - L</th><th>Saldo / +1.5</th>
              </tr>
            </thead>
            <tbody id="tm-body"></tbody>
          </table>
        </div>
      </div>
      <div id="tm-detail-view" style="display:none"></div>
    \`;
    opsView.after(sec);

    document.getElementById('tm-q').oninput = e => { q = e.target.value.trim().toLowerCase(); paintTeams(); };
    document.getElementById('tm-reload').onclick = () => { loaded = false; paintTeams(); parent.postMessage({ type: '7x-teams-req' }, '*'); };
    const syncTh = () => document.querySelectorAll('#v-teams th[data-col]').forEach(th => th.classList.toggle('on', th.dataset.col === sortBy));
    document.querySelectorAll('#tm-sorts button').forEach(b => b.onclick = () => {
      sortBy = b.dataset.s; sortDir = -1;
      document.querySelectorAll('#tm-sorts button').forEach(x => x.classList.toggle('on', x === b));
      syncTh(); paintTeams();
    });
    document.querySelectorAll('#v-teams th[data-col]').forEach(th => th.onclick = () => {
      const c = th.dataset.col;
      if (sortBy === c) sortDir = -sortDir; else { sortBy = c; sortDir = -1; }
      document.querySelectorAll('#tm-sorts button').forEach(x => x.classList.toggle('on', x.dataset.s === sortBy));
      syncTh(); paintTeams();
    });
  }

  function cellWL(w, l) {
    const n = (Number(w) || 0) + (Number(l) || 0);
    if (!n) return \`<span class="tm-empty">—</span>\`;
    const wr = Math.round((Number(w) / n) * 100);
    const col = wr >= 60 ? '#2ee59d' : (wr <= 40 ? '#ff5c7c' : '#f1f5f9');
    return \`<span class="tm-wl" style="color:\${col}">\${w} - \${l}</span><span class="tm-wr">\${wr}% (\${n})</span>\`;
  }

  function miniChartSvg(vals) {
    const W = 440, H = 195, pl = 52, pr = 16, pt = 18, pb = 34;
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    const pad = Math.max(10, (hi - lo) * 0.22);
    const y0 = lo - pad, y1 = hi + pad;
    const X = i => pl + (i / (vals.length - 1)) * (W - pl - pr);
    const Y = v => pt + ((y1 - v) / (y1 - y0 || 1)) * (H - pt - pb);
    const zeroY = Y(0);
    const d = vals.map((v, i) => \`\${i === 0 ? 'M' : 'L'} \${X(i).toFixed(1)} \${Y(v).toFixed(1)}\`).join(' ');
    const labs = ['Super Fav', 'Favorito', 'Coinflip', 'Underdog', 'Super Und'];
    return \`<svg viewBox="0 0 \${W} \${H}" style="width:100%;height:auto;display:block">
      <line x1="\${pl}" x2="\${W - pr}" y1="\${zeroY.toFixed(1)}" y2="\${zeroY.toFixed(1)}" stroke="rgba(255,255,255,.22)" stroke-dasharray="4 4"/>
      <text x="\${pl - 8}" y="\${(zeroY + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="'JetBrains Mono'">$0</text>
      <text x="\${pl - 8}" y="\${pt + 8}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="'JetBrains Mono'">+$\${Math.round(y1)}</text>
      <text x="\${pl - 8}" y="\${H - pb}" text-anchor="end" fill="#64748b" font-size="10.5" font-family="'JetBrains Mono'">-$\${Math.round(Math.abs(y0))}</text>
      <path d="\${d}" fill="none" stroke="#3fd8ff" stroke-width="2.6" stroke-linejoin="round"/>
      \${vals.map((v, i) => {
        const c = v >= 0 ? '#2ee59d' : '#ff4d6d';
        return \`<circle cx="\${X(i).toFixed(1)}" cy="\${Y(v).toFixed(1)}" r="5.5" fill="\${c}" stroke="#0c0f17" stroke-width="2"/>
          <text x="\${X(i).toFixed(1)}" y="\${(Y(v) - 10).toFixed(1)}" text-anchor="middle" fill="\${c}" font-size="10.5" font-weight="700" font-family="'JetBrains Mono'">\${v >= 0 ? '+' : '-'}$\${Math.abs(v).toFixed(0)}</text>
          <text x="\${X(i).toFixed(1)}" y="\${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="10">\${labs[i]}</text>\`;
      }).join('')}
    </svg>\`;
  }

  function paintDetail() {
    const lv = document.getElementById('tm-list-view');
    const dv = document.getElementById('tm-detail-view');
    if (!lv || !dv || !selTeam) return;
    lv.style.display = 'none';
    dv.style.display = 'block';

    const r = selTeam;
    const name = prettyName(r.team_name || '?');
    const rk = vrsOf(r);
    const ms = Array.isArray(r.matches) ? r.matches : [];
    const bStats = BUCKETS.map(([key, label, range]) => {
      const bm = ms.filter(x => x.bucket === key);
      const w = Number(r[key + '_w'] || 0), l = Number(r[key + '_l'] || 0), n = w + l;
      const avgOdd = bm.length ? (bm.reduce((s, x) => s + Number(x.odd || 0), 0) / bm.length) : null;
      const pnl = bm.reduce((s, x) => s + (x.won ? (Number(x.odd || 1) - 1) * simStake : -simStake), 0);
      const roi = n > 0 ? (pnl / (n * simStake)) * 100 : 0;
      return { key, label, range, w, l, n, avgOdd, pnl, roi };
    });

    const totalPnl = bStats.reduce((s, b) => s + b.pnl, 0);
    const totalN = bStats.reduce((s, b) => s + b.n, 0);
    const totalRoi = totalN > 0 ? (totalPnl / (totalN * simStake)) * 100 : 0;
    const best = bStats.filter(b => b.n > 0).sort((a, b) => b.pnl - a.pnl)[0];
    const worst = bStats.filter(b => b.n > 0).sort((a, b) => a.pnl - b.pnl)[0];
    const dropPct = r.fav_drop_pct != null && Number(r.fav_bo3_n || 0) > 0 ? \`\${Math.round(Number(r.fav_drop_pct) * 100)}% (\${r.fav_bo3_n} BO3)\` : '—';

    dv.innerHTML = \`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <button class="fd-back" id="tm-back">← Voltar ao Ranking de Times</button>
        <div class="tm-stks">
          <span style="font-size:12px;color:var(--mut)">Simular stake fixa:</span>
          \${[20, 50, 100].map(v => \`<button data-stk="\${v}" class="\${simStake === v ? 'on' : ''}">US$ \${v}</button>\`).join('')}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:14px;padding:14px 18px;border-radius:14px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.09);margin-bottom:14px;flex-wrap:wrap">
        \${teamIcon(name, 36, r.logo_file)}
        <div>
          <div style="font-size:20px;font-weight:800;color:#fff">\${esc(name)} \${rk < 9999 ? \`<span style="color:#facc15;font-size:13px;font-family:'JetBrains Mono'">#\${rk} Valve VRS</span>\` : ''}</div>
          <div style="font-size:12px;color:var(--mut)">\${totalN} série(s) com odd ML pré-match registrada · Cede mapa como favorito: <b style="color:#fff">\${dropPct}</b></div>
        </div>
      </div>
      <div class="tm-kpis">
        <div class="tm-kpi"><small>Lucro total (\${totalN} jogos)</small><b style="color:\${totalPnl >= 0 ? '#2ee59d' : '#ff4d6d'}">\${usdS(totalPnl)}</b><small>ROI \${totalRoi >= 0 ? '+' : ''}\${totalRoi.toFixed(1)}%</small></div>
        <div class="tm-kpi"><small>Melhor cenário</small><b style="color:#2ee59d">\${best ? usdS(best.pnl) : '—'}</b><small>\${best ? best.label : 'sem jogos'}</small></div>
        <div class="tm-kpi"><small>Pior cenário</small><b style="color:#ff4d6d">\${worst ? usdS(worst.pnl) : '—'}</b><small>\${worst ? worst.label : 'sem jogos'}</small></div>
        <div class="tm-kpi"><small>Perf vs. Odd esperada</small><b style="color:\${Number(r.perf_vs_odd || 0) >= 0 ? '#2ee59d' : '#ff4d6d'}">\${Number(r.perf_vs_odd || 0) >= 0 ? '+' : ''}\${Number(r.perf_vs_odd || 0).toFixed(1)}</b><small>vitórias acima/abaixo</small></div>
      </div>
      <div class="tm-det-grid">
        <div class="tm-wrap">
          <table class="tm-tbl">
            <thead><tr><th>Faixa de Odd</th><th>W - L</th><th>Odd Média</th><th>Lucro (US$ \${simStake})</th><th>ROI</th></tr></thead>
            <tbody>
              \${bStats.map(b => \`<tr>
                <td><b>\${b.label}</b><span class="tm-wr">\${b.range}</span></td>
                <td>\${cellWL(b.w, b.l)}</td>
                <td><code>\${b.avgOdd ? b.avgOdd.toFixed(2) : '—'}</code></td>
                <td style="font:700 14px 'JetBrains Mono',monospace;color:\${b.n ? (b.pnl >= 0 ? '#2ee59d' : '#ff4d6d') : 'var(--mut)'}">\${b.n ? usdS(b.pnl) : '—'}</td>
                <td style="color:\${b.n ? (b.roi >= 0 ? '#2ee59d' : '#ff4d6d') : 'var(--mut)'}">\${b.n ? (b.roi >= 0 ? '+' : '') + b.roi.toFixed(1) + '%' : '—'}</td>
              </tr>\`).join('')}
            </tbody>
          </table>
        </div>
        <div class="panel" style="padding:14px 16px">
          <div class="ph" style="padding:0 0 8px">Lucro simulado por faixa · Stake US$ \${simStake}</div>
          \${miniChartSvg(bStats.map(b => b.pnl))}
        </div>
      </div>
      <div class="panel" style="padding:14px 16px">
        <div class="ph" style="padding:0 0 10px">Histórico de partidas (\${ms.length})</div>
        <div class="tm-wrap">
          <table class="tm-tbl">
            <thead><tr><th>Contra quem</th><th>Campeonato</th><th>Faixa · Odd</th><th>Placar</th><th>Lucro (US$ \${simStake})</th></tr></thead>
            <tbody>
              \${ms.length ? ms.map(x => {
                const bObj = BUCKETS.find(k => k[0] === x.bucket);
                const p = x.won ? (Number(x.odd || 1) - 1) * simStake : -simStake;
                return \`<tr>
                  <td><b>vs \${esc(x.opp)}</b><span class="tm-wr">\${x.at ? hm(Date.parse(x.at)) : ''}</span></td>
                  <td style="color:var(--mut)">\${esc(x.tour || '—')}</td>
                  <td><span class="tm-wr" style="margin:0">\${bObj ? bObj[1] : x.bucket}</span><code>odd \${Number(x.odd || 0).toFixed(2)}</code></td>
                  <td><b style="color:\${x.won ? '#2ee59d' : '#ff4d6d'}">\${esc(x.score)} · \${x.won ? 'WIN' : 'LOSS'}</b></td>
                  <td style="font:700 13px 'JetBrains Mono',monospace;color:\${p >= 0 ? '#2ee59d' : '#ff4d6d'}">\${usdS(p)}</td>
                </tr>\`;
              }).join('') : \`<tr><td colspan="5" style="text-align:center;padding:18px;color:var(--mut)">Sem partidas encerradas ainda.</td></tr>\`}
            </tbody>
          </table>
        </div>
      </div>
    \`;
    document.getElementById('tm-back').onclick = () => { selTeam = null; dv.style.display = 'none'; lv.style.display = 'block'; };
    dv.querySelectorAll('[data-stk]').forEach(b => b.onclick = () => { simStake = Number(b.dataset.stk); paintDetail(); });
  }

  function paintTeams() {
    if (selTeam) { paintDetail(); return; }
    const lv = document.getElementById('tm-list-view');
    const dv = document.getElementById('tm-detail-view');
    if (lv) lv.style.display = 'block';
    if (dv) dv.style.display = 'none';
    const tbody = document.getElementById('tm-body');
    if (!tbody) return;
    if (!loaded) {
      tbody.innerHTML = \`<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--mut)">Carregando perfil de odds dos times…</td></tr>\`;
      return;
    }
    let list = rows.slice();
    if (q) list = list.filter(r => String(r.team_name || '').toLowerCase().includes(q));
    if (sortBy === 'vrs') list.sort((a, b) => vrsOf(a) - vrsOf(b) || Number(b.total_games || 0) - Number(a.total_games || 0));
    else if (sortBy === 'az') list.sort((a, b) => String(a.team_name || '').localeCompare(String(b.team_name || ''), 'pt-BR'));
    else if (sortBy === 'games') list.sort((a, b) => Number(b.total_games || 0) - Number(a.total_games || 0));
    else if (sortBy === 'perf') list.sort((a, b) => sortDir * (Number(a.perf_vs_odd || 0) - Number(b.perf_vs_odd || 0)));
    else if (['sf', 'fav', 'cf', 'ud', 'sud'].includes(sortBy)) {
      const wk = sortBy + '_w', lk = sortBy + '_l';
      list.sort((a, b) => {
        const aw = Number(a[wk] || 0), al = Number(a[lk] || 0), an = aw + al;
        const bw = Number(b[wk] || 0), bl = Number(b[lk] || 0), bn = bw + bl;
        if ((an > 0) !== (bn > 0)) return bn > 0 ? 1 : -1;
        const ar = an ? aw / an : -1, br = bn ? bw / bn : -1;
        return sortDir * ((ar - br) || ((aw - al) - (bw - bl)) || (an - bn));
      });
    }
    else if (sortBy === 'choker') list.sort((a, b) => Number(b.fav_drop_pct || 0) - Number(a.fav_drop_pct || 0) || Number(a.perf_vs_odd || 0) - Number(b.perf_vs_odd || 0));

    if (!list.length) {
      tbody.innerHTML = \`<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--mut)">Nenhum time registrado ainda — os dados entram automaticamente conforme as partidas de CS2 na Polymarket encerram a partir de hoje.</td></tr>\`;
      return;
    }

    tbody.innerHTML = list.map((r, idx) => {
      const name = prettyName(r.team_name || '?');
      const rk = vrsOf(r);
      const n = Number(r.total_games || 0);
      const perf = Number(r.perf_vs_odd || 0);
      const dropPct = r.fav_drop_pct != null ? Math.round(Number(r.fav_drop_pct) * 100) : null;
      const favN = Number(r.fav_bo3_n || 0);
      const badge = n >= 5 && perf <= -1.2 ? \`<span class="tm-badge tm-choker">CHOKER</span>\`
        : (n >= 5 && perf >= 1.2 ? \`<span class="tm-badge tm-sharp">SHARP</span>\` : '');
      const perfStr = (perf >= 0 ? '+' : '') + perf.toFixed(1);
      const perfCol = perf > 0.2 ? '#2ee59d' : (perf < -0.2 ? '#ff5c7c' : '#94a3b8');
      const dropStr = dropPct != null && favN > 0 ? \`\${dropPct}% cede mapa (\${favN})\` : '—';
      return \`<tr data-ti="\${idx}">
        <td><div class="tc"><span class="tm-rk \${rk <= 30 ? 'top' : ''}">\${rk < 9999 ? '#' + rk : '—'}</span>\${teamIcon(name, 26, r.logo_file)}<div><b>\${esc(name)}</b>\${badge}<div style="font-size:11px;color:var(--mut)">\${n} série\${n === 1 ? '' : 's'}</div></div></div></td>
        <td>\${cellWL(r.sf_w, r.sf_l)}</td>
        <td>\${cellWL(r.fav_w, r.fav_l)}</td>
        <td>\${cellWL(r.cf_w, r.cf_l)}</td>
        <td>\${cellWL(r.ud_w, r.ud_l)}</td>
        <td>\${cellWL(r.sud_w, r.sud_l)}</td>
        <td><span class="tm-wl" style="color:\${perfCol}">\${perfStr}</span><span class="tm-wr">\${dropStr}</span></td>
      </tr>\`;
    }).join('');
    tbody.querySelectorAll('tr[data-ti]').forEach(tr => { tr.onclick = () => { selTeam = list[Number(tr.dataset.ti)]; paintDetail(); }; });
  }

  paintTeams();
  addEventListener('message', e => {
    if (e.data && e.data.type === '7x-teams-data') {
      rows = mergeTeams(e.data.rows);
      loaded = true;
      paintTeams();
    }
  });
})()}catch(e){console.error('v39',e)}</script>
<script>try{(function(){
/* === v2.0.56: Aba DeepWeb + Cards vermelhos DeepWeb Suspeito no Ao Vivo === */
  const st = document.createElement('style');
  st.textContent = \`
    .dw-nav-bd{background:#ff1e4d;color:#fff;font:800 9.5px JetBrains Mono,monospace;padding:2px 6px;border-radius:999px;margin-left:auto;box-shadow:0 0 10px rgba(255,30,77,.6)}
    .dw-card-live{background:linear-gradient(135deg,rgba(255,20,60,.22),rgba(40,6,14,.92))!important;border:1px solid rgba(255,35,75,.78)!important;box-shadow:0 0 18px rgba(255,30,70,.22)!important;position:relative;cursor:pointer;transition:.15s}
    .dw-card-live:hover{border-color:#ff4d70!important;box-shadow:0 0 24px rgba(255,30,70,.4)!important;transform:translateY(-1px)}
    .dw-ribbon{display:inline-flex;align-items:center;gap:6px;background:rgba(255,25,65,.28);border:1px solid #ff2d55;color:#ffd2dc;font:800 10px JetBrains Mono,monospace;padding:2px 8px;border-radius:999px;letter-spacing:.5px}
    .dw-ag-row{background:linear-gradient(90deg,rgba(255,25,65,.18),rgba(20,8,12,.75))!important;border:1px solid rgba(255,35,75,.65)!important;border-radius:10px;margin-top:6px;cursor:pointer}
    .dw-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
    .dw-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:14px}
    @media(max-width:960px){.dw-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
    .dw-kpi{background:#0d1018;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:12px 14px}
    .dw-kpi small{display:block;color:var(--mut);font-size:11px;margin-bottom:4px;text-transform:uppercase;letter-spacing:.5px}
    .dw-kpi b{font:800 20px JetBrains Mono,monospace;color:#fff}
    .dw-pills{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
    .dw-pills button{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:var(--mut);border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer;transition:.15s}
    .dw-pills button:hover{color:#fff;border-color:rgba(255,255,255,.25)}
    .dw-pills button.on{background:#ff1e4d;border-color:#ff1e4d;color:#fff;box-shadow:0 0 12px rgba(255,30,77,.35)}
    .dw-grid{display:grid;grid-template-columns:360px 1fr;gap:14px;align-items:start}
    @media(max-width:1020px){.dw-grid{grid-template-columns:1fr}}
    .dw-list{display:flex;flex-direction:column;gap:8px;max-height:72vh;overflow-y:auto;padding-right:4px}
    .dw-item{background:#0d1018;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:11px 12px;cursor:pointer;transition:.15s}
    .dw-item.susp{background:linear-gradient(135deg,rgba(255,25,65,.18),#11090d);border-color:rgba(255,45,85,.6)}
    .dw-item.sel{border-color:#ff2d55;box-shadow:0 0 0 1px #ff2d55}
    .dw-score{display:inline-flex;align-items:center;justify-content:center;min-width:40px;padding:2px 8px;border-radius:999px;font:800 12px JetBrains Mono,monospace}
    .dw-score.hi{background:rgba(255,30,77,.25);color:#ff5c7c;border:1px solid rgba(255,45,85,.7)}
    .dw-score.md{background:rgba(255,159,67,.2);color:#ffb366;border:1px solid rgba(255,159,67,.5)}
    .dw-score.lo{background:rgba(255,255,255,.07);color:#94a3b8;border:1px solid rgba(255,255,255,.12)}
    .dw-panel{background:#0c0f17;border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:16px}
    .dw-wcard{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;padding:9px 11px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);margin-bottom:6px}
    .dw-wcard a{color:#7dd3fc;font:700 12.5px JetBrains Mono,monospace;text-decoration:none}
    .dw-wcard a:hover{text-decoration:underline;color:#38bdf8}
    .dw-tag{display:inline-block;padding:2px 7px;border-radius:999px;font:700 10.5px JetBrains Mono,monospace;margin-right:4px}
    .dw-tag.red{background:rgba(255,45,85,.2);color:#ff6b8a;border:1px solid rgba(255,45,85,.45)}
    .dw-tag.grn{background:rgba(46,229,157,.18);color:#2ee59d;border:1px solid rgba(46,229,157,.4)}
    .dw-tag.cyn{background:rgba(56,189,248,.18);color:#38bdf8;border:1px solid rgba(56,189,248,.4)}
    .dw-tag.amb{background:rgba(255,159,67,.18);color:#ffb366;border:1px solid rgba(255,159,67,.4)}
    .dw-tag.mut{background:rgba(148,163,184,.12);color:#94a3b8;border:1px solid rgba(148,163,184,.25)}
    .dw-chart{width:100%;height:230px;display:block;border-radius:12px;background:radial-gradient(circle at 50% 0%,rgba(255,30,77,.09),#090c14 70%);border:1px solid rgba(255,255,255,.08)}
    .dw-tbl{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:10px}
    .dw-tbl th{text-align:left;padding:8px 10px;color:var(--mut);font-size:11px;text-transform:uppercase;border-bottom:1px solid rgba(255,255,255,.08)}
    .dw-tbl td{padding:9px 10px;border-bottom:1px solid rgba(255,255,255,.05);vertical-align:middle}
  \`;
  document.head.appendChild(st);

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const usd = n => 'US$ ' + Math.round(Number(n) || 0).toLocaleString('pt-BR');
  const pnlFmt = n => (Number(n) >= 0 ? '+' : '−') + 'US$ ' + Math.abs(Number(n) || 0).toFixed(2).replace('.', ',');
  const hmBr = iso => { try { return new Date(Date.parse(iso) - 3*3600e3).toISOString().slice(11, 19); } catch (_) { return '—'; } };
  const dtBr = iso => { try { const d = new Date(Date.parse(iso) - 3*3600e3); return d.toISOString().slice(8,10)+'/'+d.toISOString().slice(5,7)+' '+d.toISOString().slice(11,16); } catch (_) { return '—'; } };
  const dayBr = ms => new Date(ms - 3*3600e3).toISOString().slice(0, 10);

  let dwData = { matches: [], bets: [], updated_at: null };
  let dwTab = 'live'; // 'live' | 'bets'
  let dwListFilter = 'all'; // 'all' | 'susp' | 'called'
  let dwMktFilter = 'all'; // 'all' | 'series' | 'map1' | 'map2' | 'handicap'
  let dwBetStatus = 'closed'; // 'closed' | 'open' | 'win' | 'loss'
  let dwBetPeriod = '30d'; // 'hoje' | 'ontem' | '7d' | '30d'
  let dwSelSlug = '';

  // 1. Injeta botão "DeepWeb" na sidebar logo abaixo de Times (ou antes de Ajustes)
  const navTeams = document.querySelector('.nav[data-v="teams"]') || document.querySelector('.nav[data-v="ins"]');
  if (navTeams && !document.querySelector('.nav[data-v="deepweb"]')) {
    const btn = document.createElement('div');
    btn.className = 'nav';
    btn.dataset.v = 'deepweb';
    btn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18M3 12h18"/></svg><span>DeepWeb</span><b class="dw-nav-bd" id="dw-bd" style="display:none">0</b>';
    navTeams.after(btn);
    btn.onclick = () => { if (typeof go === 'function') go('deepweb'); };
  }

  // 2. Injeta container #v-deepweb
  const host = document.getElementById('v-teams')?.parentNode || document.getElementById('v-live')?.parentNode;
  if (host && !document.getElementById('v-deepweb')) {
    const sec = document.createElement('section');
    sec.id = 'v-deepweb';
    sec.className = 'view';
    sec.innerHTML = '<div style="padding:20px 24px 48px;max-width:1420px;margin:0 auto" id="dw-root"></div>';
    host.appendChild(sec);
  }

  // 3. Injeta cards vermelhos "DEEPWEB SUSPEITO" na aba Ao Vivo e Próximas
  function injectLiveDeepweb() {
    const matches = Array.isArray(dwData.matches) ? dwData.matches : [];
    const suspCount = matches.filter(m => Number(m.score) >= 55).length;
    const bd = document.getElementById('dw-bd');
    if (bd) { bd.textContent = String(suspCount || matches.length); bd.style.display = (suspCount || matches.length) ? '' : 'none'; }

    const lvlive = document.getElementById('lvlive');
    const lvup = document.getElementById('lvup');
    document.querySelectorAll('.dw-injected').forEach(el => el.remove());
    if (!matches.length) return;

    const liveDw = matches.filter(m => m.status === 'live');
    const upDw = matches.filter(m => m.status !== 'live');

    if (lvlive && liveDw.length) {
      if (lvlive.style.display === 'none') lvlive.style.display = '';
      const h1 = document.getElementById('lvh1');
      if (h1 && h1.style.display === 'none') h1.style.display = '';
      liveDw.forEach(m => {
        const isSusp = Number(m.score) >= 55;
        const card = document.createElement('div');
        card.className = 'panel lc dw-injected' + (isSusp ? ' dw-card-live' : '');
        card.innerHTML = \`
          <div class="tp">
            \${isSusp ? \`<span class="dw-ribbon">☠ DEEPWEB SUSPEITO · \${Math.round(m.score)}%</span>\` : '<span class="chip" style="padding:2px 8px;background:rgba(255,45,85,.15);color:#ff7d95">DEEPWEB · SEM CITO</span>'}
            <span>\${esc(m.tournament || 'Polymarket CS2')}</span>
          </div>
          <div class="mt">
            <div class="tm"><span class="lvini" style="width:24px;height:24px">\${esc((m.team_a||'?').slice(0,2).toUpperCase())}</span><span>\${esc(m.team_a)}</span></div>
            <div class="sr" style="font-size:13px;color:#ff5c7c">\${m.odd_a ? Number(m.odd_a).toFixed(2) : '—'}<span style="color:var(--mut)"> × </span>\${m.odd_b ? Number(m.odd_b).toFixed(2) : '—'}<small>POLYMARKET</small></div>
            <div class="tm"><span class="lvini" style="width:24px;height:24px">\${esc((m.team_b||'?').slice(0,2).toUpperCase())}</span><span>\${esc(m.team_b)}</span></div>
          </div>
          <div class="mp" style="justify-content:space-between;font-size:11.5px">
            <span>Vol: <b style="color:#fff">\${usd(m.total_usd)}</b> · \${m.wallet_count||0} carteiras</span>
            <span style="color:\${isSusp?'#ff6b8a':'var(--mut)'}">\${m.lead_side ? 'Pressão: ' + esc(m.lead_side === 'A' ? m.team_a : m.team_b) : 'Monitorando'}</span>
          </div>\`;
        card.onclick = () => { dwSelSlug = m.event_slug; dwTab = 'live'; if (typeof go === 'function') go('deepweb'); paintDeepweb(); };
        lvlive.prepend(card);
      });
    }

    if (lvup && upDw.length) {
      const box = document.createElement('div');
      box.className = 'day dw-injected';
      box.innerHTML = \`<h4 style="color:#ff5c7c">☠ DeepWeb · Jogos só na Polymarket<small>\${upDw.length} jogo(s) fora da CitoAPI</small></h4>\` + upDw.map(m => {
        const isSusp = Number(m.score) >= 55;
        return \`<div class="ag \${isSusp?'dw-ag-row':''}" data-dw="\${esc(m.event_slug)}">
          <div class="h">\${m.game_start ? dtBr(m.game_start).slice(6) : '—'}<small style="color:#ff5c7c">\${isSusp ? 'DEEPWEB ' + Math.round(m.score) + '%' : 'sem Cito'}</small></div>
          <div class="t r"><span>\${esc(m.team_a)}</span></div><span class="vs">\${m.odd_a?Number(m.odd_a).toFixed(2):'—'}×\${m.odd_b?Number(m.odd_b).toFixed(2):'—'}</span><div class="t"><span>\${esc(m.team_b)}</span></div>
          <div class="tr"><b>\${isSusp ? '☠ DEEPWEB SUSPEITO ' + Math.round(m.score) + '%' : 'Polymarket'}</b> \${usd(m.total_usd)}</div>
        </div>\`;
      }).join('');
      box.querySelectorAll('[data-dw]').forEach(el => {
        el.onclick = () => { dwSelSlug = el.dataset.dw; dwTab = 'live'; if (typeof go === 'function') go('deepweb'); paintDeepweb(); };
      });
      lvup.prepend(box);
    }
  }

  function renderChart(bets) {
    const closed = bets.filter(b => b.state !== 'open' && b.profit != null).slice().sort((a, b) => Date.parse(a.settled_at || a.opened_at) - Date.parse(b.settled_at || b.opened_at));
    const W = 900, H = 220, pl = 64, pr = 20, pt = 20, pb = 30;
    let cum = 0;
    const pts = [{ x: 0, y: 0, lbl: 'Início', pnl: 0 }];
    closed.forEach((b, i) => { cum += Number(b.profit || 0); pts.push({ x: i + 1, y: cum, lbl: (b.pick || b.fixture || '') + ' (' + pnlFmt(b.profit) + ')', pnl: cum }); });
    const ys = pts.map(p => p.y), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys), pad = Math.max(5, (hi - lo) * 0.18);
    const y0 = lo - pad, y1 = hi + pad;
    const X = i => pl + (pts.length > 1 ? (i / (pts.length - 1)) * (W - pl - pr) : (W - pl - pr) / 2);
    const Y = v => pt + ((y1 - v) / (y1 - y0 || 1)) * (H - pt - pb);
    const col = cum >= 0 ? '#2ee59d' : '#ff2d55';
    const pathD = pts.map((p, i) => (i === 0 ? 'M' : 'L') + X(i).toFixed(1) + ',' + Y(p.y).toFixed(1)).join(' ');
    const areaD = pathD + \` L\${X(pts.length - 1).toFixed(1)},\${Y(0).toFixed(1)} L\${X(0).toFixed(1)},\${Y(0).toFixed(1)} Z\`;
    const grid = [y0, (y0 + y1) / 2, 0, y1].map(v => \`<line x1="\${pl}" x2="\${W - pr}" y1="\${Y(v).toFixed(1)}" y2="\${Y(v).toFixed(1)}" stroke="\${v === 0 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.06)'}" stroke-dasharray="\${v === 0 ? '' : '4 4'}"/><text x="\${pl - 8}" y="\${(Y(v) + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" style="font:600 10px JetBrains Mono">\${(v >= 0 ? '+' : '-') + '$' + Math.abs(v).toFixed(0)}</text>\`).join('');
    const dots = pts.slice(1).map((p, i) => \`<circle cx="\${X(i + 1).toFixed(1)}" cy="\${Y(p.y).toFixed(1)}" r="3.8" fill="\${col}" stroke="#090c14" stroke-width="1.5"><title>\${esc(p.lbl)}</title></circle>\`).join('');
    return \`<svg class="dw-chart" viewBox="0 0 \${W} \${H}" preserveAspectRatio="none">
      <defs><linearGradient id="dwg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="\${col}" stop-opacity=".32"/><stop offset="100%" stop-color="\${col}" stop-opacity="0"/></linearGradient></defs>
      \${grid}
      <path d="\${areaD}" fill="url(#dwg)"/>
      <path d="\${pathD}" fill="none" stroke="\${col}" stroke-width="2.6" stroke-linejoin="round"/>
      \${dots}
    </svg>\`;
  }

  function paintDeepweb() {
    const root = document.getElementById('dw-root');
    if (!root) return;
    const matches = Array.isArray(dwData.matches) ? dwData.matches : [];
    const bets = Array.isArray(dwData.bets) ? dwData.bets : [];
    const openBets = bets.filter(b => b.state === 'open');
    const closedBets = bets.filter(b => b.state !== 'open');
    const wins = closedBets.filter(b => b.state === 'win').length;
    const totalPnl = closedBets.reduce((s, b) => s + Number(b.profit || 0), 0);
    const roi = closedBets.length ? (totalPnl / (closedBets.length * 20) * 100) : 0;

    let body = '';
    if (dwTab === 'live') {
      const filt = matches.filter(m => {
        if (dwListFilter === 'susp') return Number(m.score) >= 55;
        if (dwListFilter === 'called') return !!m.bot_called;
        return true;
      });
      if (!dwSelSlug || !filt.some(m => m.event_slug === dwSelSlug)) dwSelSlug = filt[0]?.event_slug || '';
      const sel = filt.find(m => m.event_slug === dwSelSlug) || null;

      let detailHtml = '<div class="dw-panel" style="color:var(--mut);text-align:center;padding:40px">Nenhum jogo DeepWeb monitorado neste momento. Clique em Atualizar para buscar na Polymarket.</div>';
      if (sel) {
        const mkts = Array.isArray(sel.markets) ? sel.markets : [];
        const mktFilterMatch = mk => {
          const lb = String(mk.label || '').toLowerCase();
          if (dwMktFilter === 'all') return true;
          if (dwMktFilter === 'series') return mk.kind === 'series' || /série|moneyline|vencedor/i.test(lb) && !/mapa/i.test(lb);
          if (dwMktFilter === 'map1') return /mapa 1|map 1/i.test(lb);
          if (dwMktFilter === 'map2') return /mapa 2|map 2/i.test(lb);
          if (dwMktFilter === 'handicap') return /handicap|spread|\\+1\\.5|-1\\.5/i.test(lb);
          return true;
        };
        const visMkts = mkts.filter(mktFilterMatch);
        const wallets = (Array.isArray(sel.wallets) ? sel.wallets : []).filter(w => dwMktFilter === 'all' || mktFilterMatch({ label: w.market, kind: w.kind }));
        const reasons = Array.isArray(sel.reasons) ? sel.reasons : [];
        const botBet = bets.find(b => b.event_slug === sel.event_slug);

        detailHtml = \`<div class="dw-panel">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px">
            <div>
              <span class="dw-ribbon">☠ DEEPWEB SUSPEITO · \${Math.round(sel.score)}%</span>
              <h3 style="margin:8px 0 2px;font-size:20px">\${esc(sel.team_a)} × \${esc(sel.team_b)}</h3>
              <small style="color:var(--mut)">\${esc(sel.tournament || 'Polymarket CS2')} · \${sel.status === 'live' ? '● AO VIVO' : 'Pré-jogo'} · Volume \${usd(sel.total_usd)}</small>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              \${sel.event_slug ? \`<a class="dw-tag cyn" style="padding:6px 12px;text-decoration:none" href="https://polymarket.com/event/\${esc(sel.event_slug)}" target="_blank">Abrir na Polymarket ↗</a>\` : ''}
            </div>
          </div>

          \${botBet ? \`<div style="padding:10px 12px;border-radius:10px;background:rgba(46,229,157,.1);border:1px solid rgba(46,229,157,.4);margin-bottom:12px;font-size:12.5px">
            <b style="color:#2ee59d">🎯 BOT DEEPWEB PALPITOU:</b> <b>\${esc(botBet.pick)}</b> (\${esc(botBet.market)}) @ <code>\${Number(botBet.odds||0).toFixed(2)}</code> · Entrou às <b>\${hmBr(botBet.opened_at)} BRT</b> · Status: <b>\${esc(botBet.state).toUpperCase()}</b> \${botBet.profit!=null?'(' + pnlFmt(botBet.profit) + ')':''}
          </div>\` : ''}

          <div style="margin-bottom:14px">
            <div style="font:700 12px Inter;color:var(--mut);margin-bottom:6px;text-transform:uppercase">Por que o bot suspeitou deste fix</div>
            \${reasons.length ? reasons.map(r => \`<div style="padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.03);border-left:3px solid \${Number(r.points)>=0?'#ff2d55':'#38bdf8'};margin-bottom:6px;font-size:12.5px">
              <b style="color:\${Number(r.points)>=0?'#ff6b8a':'#38bdf8'}">\${Number(r.points)>=0?'+':''}\${r.points} pts</b> · \${esc(r.text)}
            </div>\`).join('') : '<div style="color:var(--mut);font-size:12px">Sem sinais fortes de manipulação até o momento.</div>'}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
            <div style="font:700 12px Inter;color:var(--mut);text-transform:uppercase">Dinheiro por mercado & Carteiras filtradas</div>
            <div class="dw-pills">
              \${[['all','Todos'],['series','Série ML'],['map1','Mapa 1'],['map2','Mapa 2'],['handicap','Handicap']].map(([k,l]) => \`<button data-dwm="\${k}" class="\${dwMktFilter===k?'on':''}">\${l}</button>\`).join('')}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-bottom:14px">
            \${visMkts.map(mk => {
              const tot = Number(mk.usd_a || 0) + Number(mk.usd_b || 0);
              const pA = tot > 0 ? Math.round(Number(mk.usd_a || 0) / tot * 100) : 50;
              return \`<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);border-radius:10px;padding:10px">
                <div style="font:700 12px Inter;margin-bottom:4px">\${esc(mk.label)}</div>
                <div style="display:flex;justify-content:space-between;font:600 11.5px JetBrains Mono;margin-bottom:5px">
                  <span style="color:#38bdf8">\${esc(sel.team_a)}: \${usd(mk.usd_a)}</span>
                  <span style="color:#ff9f43">\${esc(sel.team_b)}: \${usd(mk.usd_b)}</span>
                </div>
                <div style="height:5px;border-radius:999px;background:#ff9f43;overflow:hidden"><div style="height:100%;width:\${pA}%;background:#38bdf8"></div></div>
              </div>\`;
            }).join('') || '<div style="color:var(--mut);font-size:12px">Sem movimentação neste filtro de mercado.</div>'}
          </div>

          <div style="font:700 12px Inter;color:var(--mut);margin-bottom:6px;text-transform:uppercase">Movimentação de Carteiras (\${wallets.length}) · clique para abrir perfil</div>
          \${wallets.length ? wallets.map(w => \`<div class="dw-wcard">
            <div>
              <a href="https://polymarket.com/profile/\${esc(w.wallet)}" target="_blank">\${esc(w.username || (w.wallet.slice(0,6)+'…'+w.wallet.slice(-4)))} ↗</a>
              <span style="color:var(--mut);font-size:11.5px;margin-left:6px">\${hmBr(w.at)} BRT · \${esc(w.market || 'ML')}</span>
              <div style="margin-top:4px">
                \${w.is_new_7d ? '<span class="dw-tag red">NOVA ≤7d</span>' : ''}
                \${w.is_elite ? '<span class="dw-tag amb">👑 ELITE</span>' : ''}
                \${w.cs_focus ? '<span class="dw-tag cyn">CS2 FOCUS</span>' : ''}
                \${w.bad_whale ? '<span class="dw-tag mut">BALEIA RUIM (FILTRADA)</span>' : ''}
                \${w.winrate != null ? \`<span class="dw-tag \${w.winrate>=55?'grn':'mut'}">WR \${Math.round(w.winrate)}%</span>\` : ''}
                \${w.pnl != null ? \`<span class="dw-tag \${w.pnl>=0?'grn':'red'}">PnL \${usd(w.pnl)}</span>\` : ''}
              </div>
            </div>
            <div style="text-align:right">
              <div style="font:800 14px JetBrains Mono;color:#fff">\${usd(w.usd)}</div>
              <small style="color:\${w.side==='A'?'#38bdf8':'#ff9f43'}">→ \${esc(w.side==='A'?sel.team_a:sel.team_b)} @ \${w.price?Math.round(w.price*100)+'¢':'—'}</small>
            </div>
          </div>\`).join('') : '<div style="color:var(--mut);font-size:12px">Nenhuma carteira relevante capturada neste mercado ainda.</div>'}
        </div>\`;
      }

      body = \`<div class="dw-grid">
        <div>
          <div class="dw-pills" style="margin-bottom:10px">
            \${[['all','Todos ('+matches.length+')'],['susp','Suspeitos ('+matches.filter(m=>Number(m.score)>=55).length+')'],['called','Com palpite ('+matches.filter(m=>m.bot_called).length+')']].map(([k,l]) => \`<button data-dwf="\${k}" class="\${dwListFilter===k?'on':''}">\${l}</button>\`).join('')}
          </div>
          <div class="dw-list">
            \${filt.map(m => {
              const sc = Math.round(Number(m.score) || 0);
              const cls = sc >= 65 ? 'hi' : sc >= 40 ? 'md' : 'lo';
              return \`<div class="dw-item \${sc>=55?'susp':''} \${m.event_slug===dwSelSlug?'sel':''}" data-dws="\${esc(m.event_slug)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
                  <small style="color:\${m.status==='live'?'#ff5c7c':'var(--mut)'};font-weight:700">\${m.status==='live'?'● AO VIVO':'PRÉ-JOGO'} · \${esc((m.tournament||'CS2').slice(0,24))}</small>
                  <span class="dw-score \${cls}">\${sc}%</span>
                </div>
                <div style="font:700 13.5px Inter;margin-bottom:4px">\${esc(m.team_a)} × \${esc(m.team_b)}</div>
                <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--mut)">
                  <span>\${usd(m.total_usd)} · \${m.wallet_count||0} cart.</span>
                  <span>\${m.bot_called ? '<b style="color:#2ee59d">● PALPITOU</b>' : (m.lead_side ? '→ '+esc(m.lead_side==='A'?m.team_a:m.team_b) : '')}</span>
                </div>
              </div>\`;
            }).join('') || '<div class="dw-panel" style="color:var(--mut);font-size:12.5px">Nenhum jogo neste filtro.</div>'}
          </div>
        </div>
        <div>\${detailHtml}</div>
      </div>\`;
    } else {
      const now = Date.now(), td = dayBr(now), yd = dayBr(now - 864e5);
      const periodBets = bets.filter(b => {
        const ts = Date.parse(b.settled_at || b.opened_at);
        if (!isFinite(ts)) return true;
        if (dwBetPeriod === 'hoje') return dayBr(ts) === td;
        if (dwBetPeriod === 'ontem') return dayBr(ts) === yd;
        if (dwBetPeriod === '7d') return ts >= now - 7 * 864e5;
        return ts >= now - 30 * 864e5;
      });
      const shownBets = periodBets.filter(b => {
        if (dwBetStatus === 'closed') return b.state !== 'open';
        if (dwBetStatus === 'open') return b.state === 'open';
        return b.state === dwBetStatus;
      });
      body = \`<div class="dw-panel">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px">
          <div class="dw-pills">
            \${[['hoje','Hoje'],['ontem','Ontem'],['7d','7 dias'],['30d','30 dias']].map(([k,l]) => \`<button data-dwp="\${k}" class="\${dwBetPeriod===k?'on':''}">\${l}</button>\`).join('')}
          </div>
          <div class="dw-pills">
            \${[['closed','Fechadas ('+periodBets.filter(b=>b.state!=='open').length+')'],['open','Abertas ('+periodBets.filter(b=>b.state==='open').length+')'],['win','Win ('+periodBets.filter(b=>b.state==='win').length+')'],['loss','Loss ('+periodBets.filter(b=>b.state==='loss').length+')']].map(([k,l]) => \`<button data-dwbs="\${k}" class="\${dwBetStatus===k?'on':''}">\${l}</button>\`).join('')}
          </div>
        </div>
        \${renderChart(periodBets)}
        <table class="dw-tbl">
          <thead><tr><th>Partida / Pick</th><th>Mercado</th><th>Odd</th><th>Índice</th><th>Entrada (BRT)</th><th>Resultado</th></tr></thead>
          <tbody>
            \${shownBets.map(b => \`<tr>
              <td><b>\${esc(b.pick)}</b><div style="color:var(--mut);font-size:11px">\${esc(b.fixture)}</div></td>
              <td style="color:var(--mut)">\${esc(b.market)}</td>
              <td><code>\${Number(b.odds||0).toFixed(2)}</code></td>
              <td><span class="dw-score hi">\${Math.round(Number(b.score)||0)}%</span></td>
              <td style="color:var(--mut)">\${dtBr(b.opened_at)}</td>
              <td>\${b.state==='open'?'<span class="chip live">aberta</span>':\`<b style="color:\${Number(b.profit)>=0?'#2ee59d':'#ff2d55'}">\${pnlFmt(b.profit)}</b> <small style="color:var(--mut)">\${esc(b.state)}</small>\`}</td>
            </tr>\`).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--mut);padding:24px">Nenhum palpite DeepWeb neste filtro ainda.</td></tr>'}
          </tbody>
        </table>
      </div>\`;
    }

    root.innerHTML = \`
      <div class="dw-head">
        <div>
          <h2 style="margin:0;font-size:24px;display:flex;align-items:center;gap:10px">☠ Radar DeepWeb <span class="dw-ribbon">POLYMARKET ONLY · FORA DA CITO</span></h2>
          <small style="color:var(--mut)">Monitoramento de carteiras e anomalias em jogos menores de CS2 que não existem na CitoAPI · Isolado do Bankroll real</small>
        </div>
        <div class="dw-pills">
          <button data-dwt="live" class="\${dwTab==='live'?'on':''}">Radar & Carteiras (\${matches.length})</button>
          <button data-dwt="bets" class="\${dwTab==='bets'?'on':''}">Resultados & Gráfico (\${bets.length})</button>
          <button id="dw-reload" style="border-color:rgba(255,255,255,.2);color:#fff">↻ Atualizar</button>
        </div>
      </div>
      <div class="dw-kpis">
        <div class="dw-kpi"><small>Lucro DeepWeb</small><b style="color:\${totalPnl>=0?'#2ee59d':'#ff2d55'}">\${pnlFmt(totalPnl)}</b></div>
        <div class="dw-kpi"><small>ROI</small><b style="color:\${roi>=0?'#2ee59d':'#ff2d55'}">\${roi.toFixed(1).replace('.',',')}%</b></div>
        <div class="dw-kpi"><small>Winrate</small><b>\${closedBets.length ? Math.round(wins/closedBets.length*100)+'%' : '—'} <small style="display:inline;color:var(--mut)">(\${wins}/\${closedBets.length})</small></b></div>
        <div class="dw-kpi"><small>Palpites Abertos</small><b>\${openBets.length}</b></div>
        <div class="dw-kpi"><small>Jogos Suspeitos</small><b style="color:#ff5c7c">\${matches.filter(m=>Number(m.score)>=55).length}</b></div>
      </div>
      \${body}\`;

    root.querySelectorAll('[data-dwt]').forEach(b => b.onclick = () => { dwTab = b.dataset.dwt; paintDeepweb(); });
    root.querySelectorAll('[data-dwf]').forEach(b => b.onclick = () => { dwListFilter = b.dataset.dwf; paintDeepweb(); });
    root.querySelectorAll('[data-dwm]').forEach(b => b.onclick = () => { dwMktFilter = b.dataset.dwm; paintDeepweb(); });
    root.querySelectorAll('[data-dws]').forEach(b => b.onclick = () => { dwSelSlug = b.dataset.dws; paintDeepweb(); });
    root.querySelectorAll('[data-dwp]').forEach(b => b.onclick = () => { dwBetPeriod = b.dataset.dwp; paintDeepweb(); });
    root.querySelectorAll('[data-dwbs]').forEach(b => b.onclick = () => { dwBetStatus = b.dataset.dwbs; paintDeepweb(); });
    const rl = document.getElementById('dw-reload');
    if (rl) rl.onclick = () => parent.postMessage({ type: '7x-deepweb-req' }, '*');
  }

  addEventListener('message', e => {
    if (e.data && e.data.type === '7x-deepweb-data' && e.data.data) {
      dwData = e.data.data;
      injectLiveDeepweb();
      paintDeepweb();
    }
  });
  addEventListener('7x-hydrated', () => { try { injectLiveDeepweb(); } catch (_) {} });
  paintDeepweb();
})()}catch(e){console.error('deepweb',e)}</script><script>try{(function(){
/* === v2.0.57: Gráfico contínuo estilo Telegram + Top 10 lado a lado + Anti-click fantasma === */
  const st57 = document.createElement('style');
  st57.textContent = \`
    @keyframes spin7x{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
    .top .ib{cursor:pointer!important;pointer-events:auto!important;user-select:none}
    .top .ib.spin svg{animation:spin7x .75s linear infinite}
    .rkgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;align-items:start}
    @media(max-width:520px){.rkgrid{grid-template-columns:1fr}}
    .rkcol{background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.06);border-radius:10px;padding:6px 8px;min-width:0}
    .rkcol .rki{padding:4px 5px;font-size:11.5px;gap:5px}
    .rkcol .rki .w{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .rkcol .rkh{margin:0 0 6px;padding:0 2px;font-size:11.5px}
    .rkside-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0 8px}
    .rksb{display:flex;align-items:center;gap:6px;padding:7px 9px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:#cbd5e1;font:600 11.5px Inter;cursor:pointer;min-width:0;transition:.15s}
    .rksb:hover{border-color:rgba(255,255,255,.28);color:#fff}
    .rksb i{width:7px;height:7px;border-radius:50%;flex:none;background:#ff7a45}
    .rksb.B i{background:#3fd8ff}
    .rksb .rksn{flex:1;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .rksb b{font:700 11px 'JetBrains Mono',monospace;color:#fff;flex:none}
    .rksb.on{background:rgba(255,45,85,.18);border-color:#ff2d55;color:#fff;box-shadow:0 0 12px rgba(255,45,85,.22)}
    .rksb.B.on{background:rgba(63,216,255,.16);border-color:#3fd8ff;box-shadow:0 0 12px rgba(63,216,255,.2)}
    .rklist .rki{display:flex;align-items:center;gap:8px;padding:6px 8px}
    .rklist .rki a.wl{flex:1;min-width:0;color:#7dd3fc;text-decoration:none;font:600 12px 'JetBrains Mono',monospace;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .rklist .rki a.wl:hover{text-decoration:underline;color:#38bdf8}
    .rklist .rki .u{flex:none;font:700 12px 'JetBrains Mono',monospace}
    #rtip{pointer-events:none!important;z-index:80!important;transform:translate(-50%,-115%);min-width:210px;box-shadow:0 10px 28px rgba(0,0,0,.65);border:1px solid rgba(255,255,255,.14)}
  \`;
  document.head.appendChild(st57);

  let downTimer = null;
  document.addEventListener('pointerdown', () => {
    window.__7xDown = true;
    if (downTimer) clearTimeout(downTimer);
    downTimer = setTimeout(() => { window.__7xDown = false; }, 1200);
  }, true);
  const releaseDown = () => {
    if (downTimer) clearTimeout(downTimer);
    downTimer = setTimeout(() => { window.__7xDown = false; }, 180);
  };
  document.addEventListener('pointerup', releaseDown, true);
  document.addEventListener('pointercancel', releaseDown, true);
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="https://"]') : null;
    if (a && (() => { try { const h = new URL(a.href).hostname.replace(/^www\\./, ''); return ['polymarket.com','polygonscan.com','twitch.tv','youtube.com','youtu.be','kick.com'].includes(h); } catch (_) { return false; } })()) {
      e.preventDefault();
      e.stopPropagation();
      parent.postMessage({ type: '7x-open', href: a.href }, '*');
    }
  }, true);

  if (typeof go === 'function') {
    const _go57 = go;
    go = function(v) {
      const res = _go57.apply(this, arguments);
      setTimeout(() => {
        try {
          if (v === 'fix' && typeof fxList === 'function') { fxList(); if (typeof fxShow === 'function') fxShow(); }
          if (v === 'res') { if (typeof window.__7xPaintRes === 'function') window.__7xPaintRes(); if (typeof drawRes === 'function') drawRes(); }
          if (v === 'brain' && typeof window.__7xDrawBrain === 'function') window.__7xDrawBrain();
          if (v === 'ops' && typeof drawIns === 'function') drawIns();
        } catch (_) {}
      }, 0);
      return res;
    };
  }

  if (typeof drawRes === 'function' && typeof rsvg !== 'undefined') {
    const fmtDt = ms => {
      try {
        const d = new Date(ms);
        return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      } catch (_) { return ''; }
    };
    drawRes = function() {
      const [A, B] = rangeOf(RNG);
      const rs = RES.filter(r => r.T >= A && r.T < B).slice().sort((a, b) => a.T - b.T);
      const svg = rsvg, W = svg.clientWidth || 800, H = svg.clientHeight || 300, pl = 62, pr = 22, pt = 20, pb = 32;
      let c = 0;
      const pts = [{ i: 0, T: rs.length ? rs[0].T : A, c: 0 }];
      for (const r of rs) { c += r.p; pts.push({ i: pts.length, T: r.T, c, r }); }
      const n = Math.max(1, pts.length - 1);
      const lo = Math.min(0, ...pts.map(p => p.c)), hi = Math.max(0, ...pts.map(p => p.c));
      const pad = Math.max(4, (hi - lo) * 0.18), y0 = lo - pad, y1 = hi + pad;
      const X = i => pl + (i / n) * (W - pl - pr);
      const Y = v => pt + (y1 - v) / (y1 - y0 || 1) * (H - pt - pb);
      const tot = c, wins = rs.filter(r => r.p > 0).length, pos = tot >= 0, col = pos ? '#2ee59d' : '#ff2d55';

      rpnl.textContent = rs.length ? money(tot) : 'US$ 0,00';
      rpnl.className = 'big ' + (rs.length ? (pos ? 'pos' : 'neg') : '');
      rst.innerHTML = \`<span>ROI <b class="\${pos?'pos':'neg'}">\${rs.length ? (tot / (rs.length * STK) * 100).toFixed(1).replace('.', ',') + '%' : '—'}</b></span><span><b>\${rs.length}</b> fechados</span><span><b>\${wins}/\${rs.length}</b> no lucro</span><span><b>\${OPEN.length}</b> em jogo</span>\`;

      let g = '<defs><linearGradient id="ra" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".30"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient><filter id="rg"><feGaussianBlur stdDeviation="3.5"/></filter></defs>';
      for (let k = 0; k <= 4; k++) {
        const v = y0 + (y1 - y0) * k / 4, y = Y(v);
        g += \`<line x1="\${pl}" x2="\${W - pr}" y1="\${y}" y2="\${y}" stroke="rgba(255,255,255,.06)"/><text x="\${pl - 8}" y="\${y + 4}" fill="#6b7080" font-size="10.5" text-anchor="end" font-family="'JetBrains Mono'">\${money(v).replace('US$ ', '')}</text>\`;
      }
      g += \`<line x1="\${pl}" x2="\${W - pr}" y1="\${Y(0)}" y2="\${Y(0)}" stroke="rgba(255,255,255,.22)" stroke-dasharray="4 5"/>\`;

      if (rs.length) {
        const ticks = Math.min(6, pts.length);
        for (let k = 0; k < ticks; k++) {
          const idx = Math.round(k * (pts.length - 1) / Math.max(1, ticks - 1));
          const p = pts[idx];
          const dt = new Date(p.T);
          const lb = (RNG === 'hoje' || RNG === 'ontem')
            ? dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
            : dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
          g += \`<text x="\${X(p.i)}" y="\${H - 8}" fill="#6b7080" font-size="10.5" text-anchor="middle" font-family="'JetBrains Mono'">\${lb}</text>\`;
        }
      }

      if (pts.length >= 2) {
        const dLine = pts.map((p, idx) => \`\${idx === 0 ? 'M' : 'L'}\${X(p.i).toFixed(1)},\${Y(p.c).toFixed(1)}\`).join(' ');
        const dArea = \`\${dLine} L\${X(pts[pts.length - 1].i).toFixed(1)},\${Y(y0).toFixed(1)} L\${X(0).toFixed(1)},\${Y(y0).toFixed(1)} Z\`;
        g += \`<path d="\${dArea}" fill="url(#ra)"/><path d="\${dLine}" fill="none" stroke="\${col}" stroke-width="5" opacity=".28" filter="url(#rg)"/><path class="rline" d="\${dLine}" fill="none" stroke="\${col}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>\`;
      }

      pts.forEach((p, idx) => {
        if (!p.r) return;
        const win = p.r.p >= 0;
        const cc = win ? '#2ee59d' : '#ff2d55';
        const cx = X(p.i).toFixed(1), cy = Y(p.c).toFixed(1);
        g += \`<circle cx="\${cx}" cy="\${cy}" r="9" fill="\${cc}" opacity=".20"/><circle cx="\${cx}" cy="\${cy}" r="4.8" fill="\${cc}" stroke="#0b0b10" stroke-width="2"/><circle class="rpt" data-i="\${idx}" cx="\${cx}" cy="\${cy}" r="14" fill="transparent" style="cursor:pointer"/>\`;
      });

      if (!rs.length) g += \`<text x="\${W / 2}" y="\${H / 2}" fill="#6b7080" font-size="13" text-anchor="middle">nenhum palpite fechado neste período</text>\`;
      svg.setAttribute('viewBox', \`0 0 \${W} \${H}\`);
      svg.innerHTML = g;

      svg.querySelectorAll('.rpt').forEach(el => {
        const p = pts[+el.dataset.i];
        const win = p.r.p >= 0;
        el.onmouseenter = () => {
          rtip.innerHTML = \`<div style="font-weight:800;color:\${win?'#2ee59d':'#ff2d55'};margin-bottom:2px">\${win?'● VITÓRIA':'● DERROTA'} · \${p.r.s}</div><div style="color:#fff;font-weight:600">\${p.r.a} × \${p.r.b}</div><div style="color:var(--mut);font-size:11px;margin:2px 0">\${p.r.mk} \${p.r.o ? '@ ' + Number(p.r.o).toFixed(2) : ''} · \${fmtDt(p.T)}</div><div><span class="\${win?'pos':'neg'}" style="font-weight:700">\${money(p.r.p)}</span> · acumulado <b>\${money(p.c)}</b></div>\`;
          const px = Math.min(88, Math.max(12, (+el.getAttribute('cx') / W) * 100));
          const py = Math.max(16, (+el.getAttribute('cy') / H) * 100);
          rtip.style.left = px + '%';
          rtip.style.top = py + '%';
          rtip.style.opacity = 1;
        };
        el.onmouseleave = () => { rtip.style.opacity = 0; };
        el.onclick = () => { if (typeof showMatch === 'function') showMatch(p.r.a, p.r.b); };
      });

      rnote.textContent = (+RNG >= 7 && A < BOT0 ? 'O bot atual começou a operar em ' + hm(BOT0) + ' — não há palpites mais antigos. ' : '') + 'Papel com US$ 20 por palpite · Passe o mouse nos pontos para ver time, resultado e data.';
    };
    try { drawRes(); } catch (_) {}
  }
})()}catch(e){console.error('v57',e)}</script>`;

export function buildDocument(d: Approved) {
  let doc = template.replace('s.scrollTop=0;', '')
    .replace('const NOW=new Date(LVD.now).getTime()', 'let NOW=new Date(LVD.now).getTime()')
    .replace('render();\n})();', 'render();window.__7xRenderLive=function(){NOW=new Date(LVD.now).getTime();M.splice(0,M.length,...LVD.M.map(m=>({...m,t:new Date(m.at).getTime(),ra:rk(m.a),rb:rk(m.b)})));render()};\n})();')
    .replace("else{ic='<span class=\"p\">◉</span>';tx=`<b>${e.actor}</b> plantou a bomba${e.extra?' no '+e.extra:''}`}", "else if(e.kind=='defuse'){ic='<span class=\"v\" style=\"color:var(--cy)\">✓</span>';tx=`<b>${e.actor||'CT'}</b> desarmou a bomba`}else{ic='<span class=\"p\">◉</span>';tx=`<b>${e.actor||'TR'}</b> plantou a bomba${e.extra?' no '+e.extra:''}`}")
    .replaceAll('ROOM.MAP[m]', 'ROOM.MAP[(m||"").toLowerCase()]')
    .replaceAll('ROOM.MAP[x.m]', 'ROOM.MAP[(x.m||"").toLowerCase()]');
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
  doc = doc.replace('<script>', () => `<script>window.__7xCounts=${js(d.counts)};window.__7xSugAt=${js(d.SUGAT)};window.__7xNotes=${js(d.NOTES)};</script><script>`);
  doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/, () => BRIDGE + EXTRA + '</body>');
  return doc;
}
