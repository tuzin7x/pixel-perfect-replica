import {createClient} from "@supabase/supabase-js";
import {walkV3,V3_BASELINE,V3_GRID,T1_FROM,T2_FROM,fitLogit,predictLogit,clusteredDelta,report} from "../../src/lib/engine/rating-v3";
import {metrics} from "../../src/lib/engine/model-lab";
const db=createClient(process.env.SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
const rows:any[]=[];
for(let p=0;p<10;p++){const {data}=await db.from("matches").select("id,scheduled_at,team1_id,team2_id,team1_score,team2_score,format")
  .eq("status","finished").gte("scheduled_at","2026-01-01").order("scheduled_at").order("id").range(p*1000,p*1000+999);
  rows.push(...(data??[]));if((data??[]).length<1000)break;}
const ms=rows.filter(r=>r.team1_id&&r.team2_id&&r.team1_id!==r.team2_id&&Number.isInteger(r.team1_score)&&r.team1_score!==r.team2_score)
 .map(r=>({id:r.id,at:Date.parse(r.scheduled_at),a:r.team1_id,b:r.team2_id,aWon:r.team1_score>r.team2_score,format:r.format,margin:Math.abs(r.team1_score-r.team2_score)}));
const h=new Bun.CryptoHasher("sha256");h.update(ms.map(m=>m.id+m.aWon).join());
const seg=(r:any[],a:number,b:number)=>r.map((x,i)=>[x,i]).filter(([x])=>x.at>=a&&x.at<b).map(([,i])=>i);
const base=walkV3(ms,V3_BASELINE);
const ts=base.map(r=>r.at).sort((a,b)=>a-b);const c1=ts[Math.floor(ts.length*.5)],c2=ts[Math.floor(ts.length*.75)];
const i0=seg(base,0,c1),i1=seg(base,c1,c2),i2=seg(base,c2,9e15);
console.error("cuts",new Date(c1).toISOString(),new Date(c2).toISOString(),"team1 winrate",(ms.filter(m=>m.aWon).length/ms.length).toFixed(3));
const ll=(q:number[],idx:number[],rws:any[])=>metrics(idx.map(i=>q[i]),idx.map(i=>rws[i].y===1)).logLoss;
// Stage 3: select on T0 (fit) + T1 (validation) only.
let best={p:V3_BASELINE,v:Infinity};
for(const g of V3_GRID){const r=walkV3(ms,g);const v=ll(r.map(x=>x.p),i1,r);if(v<best.v)best={p:g,v};}
const rb=walkV3(ms,best.p);
const w=fitLogit(i0.map(i=>rb[i]));const wNoInt=fitLogit(i0.map(i=>rb[i]));
const stackT1=rb.map(r=>predictLogit(w,r));
const cand={rating:{name:"rating-v3",q:rb.map(r=>r.p)},stack:{name:"rating-v3+logit",q:stackT1}};
const t1={baseline:ll(base.map(r=>r.p),i1,base),rating:ll(cand.rating.q,i1,rb),stack:ll(cand.stack.q,i1,rb)};
const pick=t1.stack<t1.rating?cand.stack:cand.rating;
const ci1=clusteredDelta(i1.map(i=>base[i].p),i1.map(i=>pick.q[i]),i1.map(i=>rb[i]));
const go1=ci1.logLoss.lower>0;
// Stage 4: single locked read of T2 (reported regardless, activation only if go).
const ci2=clusteredDelta(i2.map(i=>base[i].p),i2.map(i=>pick.q[i]),i2.map(i=>rb[i]));
const rep=(q:number[],idx:number[])=>{const r=report(idx.map(i=>q[i]),idx.map(i=>rb[i]));return {n:r.n,logLoss:+r.logLoss.toFixed(4),brier:+r.brier.toFixed(4),acc:+r.accuracy.toFixed(4),W:r.wins,L:r.losses,cal:r.calibration.map(c=>[c.bin,c.n,+c.predicted.toFixed(3),+c.observed.toFixed(3)])}};
const segs=(q:number[])=>({bo1:rep(q,i2.filter(i=>rb[i].bo1)),bo3plus:rep(q,i2.filter(i=>!rb[i].bo1))});
console.log(JSON.stringify({hash:h.digest("hex").slice(0,16),total:ms.length,nT0:i0.length,nT1:i1.length,nT2:i2.length,
 selected:best.p,model:pick.name,logit:w.map(x=>+x.toFixed(3)),T1:t1,ci1,go1,
 T2:{baseline:rep(base.map(r=>r.p),i2),candidate:rep(pick.q,i2),ci2,segBase:segs(base.map(r=>r.p)),segCand:segs(pick.q)}},null,0));
