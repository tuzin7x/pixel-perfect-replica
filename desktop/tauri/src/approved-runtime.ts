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
/* Fixers: rank 1-10 de carteiras por lado e por mercado */
try{(function(){const mk={};const old=fxShow;
 const draw=()=>{const x=FX.find(f=>f.id==fxSel);if(!x||!x.mtop||!x.mtop.length)return;
  const hs=[...fxr.querySelectorAll('.ph')].find(h=>h.textContent.trim().startsWith('Maiores carteiras'));
  if(hs){let n=hs;while(n){const nx=n.nextSibling;n.remove();n=nx}}
  const seen={},labs=x.mtop.map(m=>{seen[m.label]=(seen[m.label]||0)+1;return seen[m.label]>1?m.label+' ('+seen[m.label]+')':m.label});
  let i=mk[x.id]??0;if(i>=x.mtop.length)i=0;const m=x.mtop[i];
  const escF=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const side=s=>{const nm=escF(s.side=='A'?x.a:s.side=='B'?x.b:s.name),tot=s.top.reduce((a,h)=>a+h.usd,0);
   return \`<div class="rkh \${escF(s.side)}"><i></i>\${nm}<small>\${us(tot)}</small></div>\`+(s.top.length?s.top.map((h,k)=>\`<div class="rki"><b>\${k+1}</b><span class="w">\${wl(h.wallet)}</span><span class="u \${s.side=='A'?'ca':'cb'}">\${us(h.usd)}</span></div>\`).join(''):'<div class="rkn">ninguém segura este lado</div>')};
  const box=document.createElement('div');
  box.innerHTML=\`<div class="ph" style="margin-top:8px">Maiores carteiras · top 10</div><div class="sm">\${x.wc} no jogo · posição atual em cada mercado</div><div class="rkf">\${labs.map((l,k)=>\`<button data-k="\${k}" class="\${k==i?'on':''}">\${escF(l)}</button>\`).join('')}</div>\`+m.sides.map(side).join('');
  box.querySelectorAll('.rkf button').forEach(b=>b.onclick=()=>{mk[x.id]=+b.dataset.k;draw()});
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
drawIns();setInterval(()=>{drawIns()},30000);
})()}catch(e){console.error(e)}
/* Fixers: anel do indice com brilho e pulso ao vivo */
try{(function(){const o=fxShow;fxShow=function(){o.apply(this,arguments);const x=FX.find(f=>f.id==fxSel),r=fxc.querySelector('.ring');if(r&&x){r.classList.toggle('lv',x.st=='live');const s=+(r.querySelector('b')?.textContent||0);r.style.setProperty('--rc',s>=50?'#ff2d55':s>=20?'#ffb347':'#8b90a0')}};fxShow()})()}catch(e){console.error(e)}
/* Cerebro: horario em cada analise + historico do que o bot falou, ao vivo */
try{(function(){const hx=t=>{const d=new Date(t);return isNaN(d)?'':d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit'})};
const ago=t=>{const m=Math.round((Date.now()-Date.parse(t))/6e4);return m<1?'agora':m<60?'há '+m+' min':'há '+Math.floor(m/60)+' h'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let box=document.getElementById('bhist');if(!box){box=document.createElement('div');box.id='bhist';stamp.after(box)}
let cur=null;function draw(){if(typeof selK=='undefined'||!selK)return;const k=selK,H=(MIND.hist||[]).filter(r=>pk2(r.t1,r.t2)==k);
 box.innerHTML=H.length?'<div class="bhh"><span class="ldot"></span>O que o bot falou · '+H.length+' análises</div>'+H.map(r=>'<div class="bh"><span class="t">'+hx(r.at)+'<small>'+ago(r.at)+'</small></span><div><b style="color:'+((typeof COL!='undefined'&&COL[r.category])||'#fff')+'">'+esc((typeof NAME!='undefined'&&NAME[r.category])||r.category)+' · '+esc(MODE[r.mode]||r.mode)+'</b>'+(r.lines||[]).slice(0,4).map(l=>'<p>'+esc(l)+'</p>').join('')+'</div></div>').join(''):'<div class="bhh">Sem falas registradas nas últimas 12 h.</div>';
 const d0=DEC.find(r=>pk2(r.t1,r.t2)==k);const ds=d0?decsFor(d0.t1,d0.t2):[];pick.querySelectorAll('button').forEach((b,i)=>{if(ds[i]&&ds[i].at&&!b.querySelector('.bt')){const s=document.createElement('span');s.className='bt';s.textContent=hx(ds[i].at);b.prepend(s)}})}
if(typeof buildST=='function'){const b1=buildST;buildST=function(a,b,ds){const r=b1(a,b,ds);const T=(ds||[]).map(d=>Date.parse(d.at||'')).filter(Boolean);if(r&&r.steps&&T.length){const t=hx(Math.max(...T)).slice(0,5);r.steps.forEach(st=>{if(st.st!='wait')st.val=(st.val||'')+' · '+t})}return r}}
const o=showMatch;showMatch=function(a,b){cur=[a,b];const r=o.apply(this,arguments);draw();return r};setInterval(draw,20000);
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
if(bell){const N=window.__7xNotes||[];const dot=bell.querySelector('.dot,i,span');if(dot&&!N.some(n=>!n.read))dot.style.display='none';bell.style.cursor='pointer';
 bell.addEventListener('click',e=>{e.stopPropagation();let p=document.getElementById('ntp');if(p){p.remove();return}p=document.createElement('div');p.id='ntp';
  const esc=x=>String(x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
  p.innerHTML=N.length?N.map(n=>'<div class="n"><b>'+esc(n.t)+'</b>'+(n.b?'<p>'+esc(n.b)+'</p>':'')+'<small>'+(n.at?new Date(n.at).toLocaleString('pt-BR'):'')+'</small></div>').join(''):'<div class="e">Sem avisos por enquanto.</div>';
  document.body.appendChild(p)});
 document.addEventListener('click',e=>{const p=document.getElementById('ntp');if(p&&!p.contains(e.target))p.remove()});}
const rf=[...document.querySelectorAll('.top .ib')][0];if(rf&&rf!==bell)rf.addEventListener('click',()=>parent.postMessage({type:'7x-refresh'},'*'));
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
  el.appendChild(box);el.style.cursor='pointer';const emb=s=>{if(s.platform==='kick'){const c=s.url.split('kick.com/')[1];return c?'https://player.kick.com/'+c.split(/[/?#]/)[0]:''}if(s.platform==='twitch'){const c=s.url.split('twitch.tv/')[1];return c?'https://player.twitch.tv/?channel='+c.split(/[/?#]/)[0]+'&parent='+(location.hostname||'tauri.localhost')+'&muted=false':''}const y=/(?:v=|youtu[.]be[/]|[/]live[/])([A-Za-z0-9_-]{6,})/.exec(s.url);return y?'https://www.youtube.com/embed/'+y[1]+'?autoplay=1':''};
  const play=s=>{const u=emb(s);if(!u){parent.postMessage({type:'7x-open',href:s.url},'*');return}let w=document.getElementById('lvpw');if(!w){w=document.createElement('div');w.id='lvpw';w.innerHTML='<iframe allow="autoplay; fullscreen" allowfullscreen></iframe><button title="Fechar">✕</button>';document.body.appendChild(w);w.querySelector('button').onclick=()=>{w.remove()};
   const pos=()=>{if(!document.body.contains(w))return;const t=document.querySelector('#lvroom .stream'),lv=document.getElementById('v-live');if(!t||!lv||!lv.classList.contains('room')){w.remove();return}const r=t.getBoundingClientRect();w.style.display='block';w.style.left=r.left+'px';w.style.top=r.top+'px';w.style.width=r.width+'px';w.style.height=r.height+'px';requestAnimationFrame(pos)};requestAnimationFrame(pos)}
   const f=w.querySelector('iframe');if(f.dataset.u!==u){f.dataset.u=u;f.src=u}};
  box.querySelectorAll('a').forEach((x,i)=>x.onclick=ev=>{ev.preventDefault();ev.stopPropagation();play(S[i])});
  if(pl)pl.onclick=()=>play(S.find(s=>s.platform==='kick')||S[0])}
 new MutationObserver(()=>{const lv=document.getElementById('v-live'),h=document.querySelector('#lvroom .rhd');if(lv&&lv.classList.contains('room')&&h&&!document.querySelector('#lvroom .stream .sx')){const t=h.querySelectorAll('.t');if(t.length==2){const a=t[0].textContent.replace(/#[0-9]+/,'').trim(),b=t[1].textContent.replace(/#[0-9]+/,'').trim();const r=ROOM.R.find(x=>(x.a==a&&x.b==b)||(x.a==b&&x.b==a));if(r)fillStream(r.a,r.b)}}}).observe(document.getElementById('lvroom')||document.body,{childList:true,subtree:true});}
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
const pics=()=>{document.querySelectorAll('#lvroom .pn').forEach(pn=>{const tr=pn.closest('tr'),dead=!!pn.querySelector('small');if(tr)tr.classList.toggle('dead',dead);const nm=(pn.querySelector('div')?.firstChild?.textContent||'?').trim(),ini=nm.replace(/[^A-Za-z0-9]/g,'').slice(0,2)||'?';const sp=pn.querySelector('.ni');if(sp&&!sp.textContent)sp.textContent=ini;const im=pn.querySelector('img');if(im&&!im.dataset.f){im.dataset.f=1;im.onerror=()=>{const x=document.createElement('span');x.className='ni';x.textContent=ini;im.replaceWith(x)}}})};
const lr0=document.getElementById('lvroom');if(lr0)new MutationObserver(pics).observe(lr0,{childList:true,subtree:true});
const lr=document.getElementById('lvroom');if(lr)new MutationObserver(patch).observe(lr,{childList:true,subtree:true});
addEventListener('message',e=>{const m=e.data;if(!m||m.type!=='7x-room'||!Array.isArray(m.R))return;try{const old=curR();ROOM.R.splice(0,ROOM.R.length,...m.R);if(Array.isArray(m.C)&&typeof LIVE!=='undefined'&&LIVE.C)LIVE.C.splice(0,LIVE.C.length,...m.C);if(!old||!window.openRoom)return;const on=[...document.querySelectorAll('#lvroom button.on')].map(x=>x.textContent),y=scrollY;window.openRoom(old.a,old.b);document.querySelectorAll('#lvroom button').forEach(x=>{if(on.includes(x.textContent)&&!x.classList.contains('on'))x.click()});scrollTo(0,y)}catch(_){}});
let CK={end:0,k:''};const tick=()=>{try{const r=curR();if(!r)return;const st=r.st;if(st.round_clock==null)return;const at=Date.parse(st.round_clock_at||st.captured_at||'');const srv=Number(st.round_clock)-(isFinite(at)?Math.max(0,(Date.now()-at)/1000):0);const k=(r.a||'')+'|'+(st.round??st.round_number??'');const loc=(CK.end-Date.now())/1000;if(CK.k!==k||Math.abs(loc-srv)>3)CK={end:Date.now()+srv*1000,k};const v=Math.max(0,Math.ceil((CK.end-Date.now())/1000-0.001));const t=Math.floor(v/60)+':'+String(v%60).padStart(2,'0');const w=document.createTreeWalker(document.getElementById('lvroom')||document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const m=/(Round[ ]*·[ ]*)([0-9]+:[0-9][0-9])/.exec(n.nodeValue);if(m&&m[2]!==t)n.nodeValue=n.nodeValue.replace(m[0],m[1]+t)}}catch(_){}};setInterval(tick,250);const lr2=document.getElementById('lvroom');if(lr2)new MutationObserver(()=>tick()).observe(lr2,{childList:true,subtree:true});})()}catch(e){}
})();</script><style>#lvroom .chn{padding:8px 12px;gap:12px}#lvroom .chn .ring{width:58px;height:58px}#lvroom .chn p{font-size:12px;margin:0 0 2px}#lvroom .chn small{font-size:10.5px}#botch .ph{color:#b9f6ca}#botch ul{margin:4px 0 0;padding-left:14px;font-size:11px;color:var(--mut)}#botch li{margin:1px 0}#botch li b{color:#ddd;font-weight:600}</style>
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
setInterval(draw,1000);new MutationObserver(()=>{if(!document.getElementById('botch'))draw()}).observe(document.body,{childList:true,subtree:true});
})()}catch(e){}</script>`;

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
  doc = doc.replace('<script>', () => `<script>window.__7xCounts=${js(d.counts)};window.__7xSugAt=${js(d.SUGAT)};window.__7xNotes=${js(d.NOTES)};</script><script>`);
  doc = doc.replace(/<\/body>(?![\s\S]*<\/body>)/, () => BRIDGE + EXTRA + '</body>');
  return doc;
}
