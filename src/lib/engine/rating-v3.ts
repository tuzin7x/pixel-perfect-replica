/**
 * AI V3 research protocol (pure). Fixed before testing:
 * - Primary metric: log loss; co-primary: Brier. Accuracy/calibration alongside.
 * - Blocks: T0 train < 2026-08-01, T1 validation Aug–Sep, T2 locked test >= 2026-10-01.
 * - 24h embargo: a result updates ratings only once it is >=24h old.
 * - CI: bootstrap clustered by UTC day (results on the same day are correlated).
 * Odds never enter.
 */
import type {LabMatch} from "./model-lab";
import {metrics} from "./model-lab";

export const T1_FROM=Date.parse("2026-08-01T00:00:00Z");
export const T2_FROM=Date.parse("2026-10-01T00:00:00Z");
const EMBARGO=24*3600_000,DAY=86400_000;

export type V3Params={
  k:number;
  /** Margin of victory: 2-0 counts more than 2-1. 0 = off. */
  mov:number;
  /** K multiplier for BO1 updates. */
  bo1K:number;
  /** Rating-uncertainty boost for teams with few games (Glicko-like). */
  provisional:number;
  /** Shrink idle ratings toward mean (days, 0 = off). */
  idleDays:number;
};
export const V3_BASELINE:V3Params={k:24,mov:0,bo1K:1,provisional:0,idleDays:0};
export type V3Match=LabMatch&{margin:number};
/** Features computed strictly from information available before each match. */
export type V3Row={p:number;diff:number;n1:number;n2:number;bo1:number;y:number;at:number};

export function walkV3(ms:readonly V3Match[],p:V3Params):V3Row[]{
  const s=[...ms].sort((a,b)=>a.at-b.at);
  const r=new Map<string,number>(),n=new Map<string,number>(),last=new Map<string,number>();
  const out:V3Row[]=[];let applied=0;
  const rate=(t:string,now:number)=>{
    const b=r.get(t)??1500;if(!p.idleDays)return b;
    const idle=Math.max(0,(now-(last.get(t)??now))/DAY);
    return 1500+(b-1500)*Math.exp(-idle/p.idleDays);
  };
  for(const m of s){
    while(applied<s.length&&s[applied]!.at+EMBARGO<=m.at){
      const x=s[applied++]!;
      const ra=rate(x.a,x.at),rb=rate(x.b,x.at);
      const e=1/(1+10**((rb-ra)/400));
      const y=x.aWon?1:0;
      const mv=1+p.mov*Math.max(0,x.margin-1);
      const f=x.format==="BO1"?p.bo1K:1;
      const ka=p.k*f*mv*(1+p.provisional/Math.sqrt(1+(n.get(x.a)??0)));
      const kb=p.k*f*mv*(1+p.provisional/Math.sqrt(1+(n.get(x.b)??0)));
      r.set(x.a,ra+ka*(y-e));r.set(x.b,rb-kb*(y-e));
      n.set(x.a,(n.get(x.a)??0)+1);n.set(x.b,(n.get(x.b)??0)+1);
      last.set(x.a,x.at);last.set(x.b,x.at);
    }
    const ra=rate(m.a,m.at),rb=rate(m.b,m.at);
    const q=1/(1+10**((rb-ra)/400));
    out.push({p:Math.min(.98,Math.max(.02,q)),diff:(ra-rb)/400,n1:n.get(m.a)??0,n2:n.get(m.b)??0,
      bo1:m.format==="BO1"?1:0,y:m.aWon?1:0,at:m.at});
  }
  return out;
}

/** L2 logistic stacker on pre-match features, fitted by gradient descent. */
export function featuresOf(r:V3Row):number[]{
  const conf=Math.min(1,Math.sqrt(Math.min(r.n1,r.n2)/20));
  return [1,r.diff,r.diff*conf,r.diff*r.bo1];
}
export function fitLogit(rows:readonly V3Row[],l2=1,iters=400,lr=.5):number[]{
  const d=featuresOf(rows[0]!).length;let w=new Array(d).fill(0);
  for(let it=0;it<iters;it++){
    const g=new Array(d).fill(0);
    for(const r of rows){const x=featuresOf(r);const z=x.reduce((s,v,i)=>s+v*w[i],0);
      const e=1/(1+Math.exp(-z))-r.y;for(let i=0;i<d;i++)g[i]+=e*x[i]!;}
    w=w.map((v,i)=>v-lr*(g[i]/rows.length+(i?l2*v/rows.length:0)));
  }
  return w;
}
export function predictLogit(w:readonly number[],r:V3Row):number{
  const z=featuresOf(r).reduce((s,v,i)=>s+v*w[i]!,0);
  return Math.min(.98,Math.max(.02,1/(1+Math.exp(-z))));
}

const ll=(q:number,y:number)=>-(y*Math.log(q)+(1-y)*Math.log(1-q));
/** Paired, day-clustered bootstrap of baseline-minus-candidate log loss and Brier. */
export function clusteredDelta(base:readonly number[],cand:readonly number[],rows:readonly V3Row[],B=500,seed=11){
  const days=new Map<number,number[]>();
  rows.forEach((r,i)=>{const d=Math.floor(r.at/DAY);(days.get(d)??days.set(d,[]).get(d)!).push(i);});
  const groups=[...days.values()];
  let x=seed;const rnd=()=>{x=(x*1103515245+12345)%2147483648;return x/2147483648;};
  const dl:number[]=[],db:number[]=[];
  for(let b=0;b<B;b++){
    let sl=0,sb=0,n=0;
    for(let k=0;k<groups.length;k++){for(const i of groups[Math.floor(rnd()*groups.length)]!){
      const y=rows[i]!.y;sl+=ll(base[i]!,y)-ll(cand[i]!,y);sb+=(base[i]!-y)**2-(cand[i]!-y)**2;n++;}}
    dl.push(sl/n);db.push(sb/n);
  }
  dl.sort((a,b)=>a-b);db.sort((a,b)=>a-b);
  const q=(a:number[],p:number)=>a[Math.floor(p*(a.length-1))]!;
  return {logLoss:{lower:q(dl,.025),upper:q(dl,.975)},brier:{lower:q(db,.025),upper:q(db,.975)}};
}

export function report(q:readonly number[],rows:readonly V3Row[]){
  const m=metrics(q,rows.map(r=>r.y===1));
  return {...m,wins:Math.round(m.accuracy*m.n),losses:m.n-Math.round(m.accuracy*m.n)};
}

export const V3_GRID:V3Params[]=[16,24,32].flatMap(k=>[0,.5].flatMap(mov=>[1,.6].flatMap(bo1K=>[0,1.5].flatMap(provisional=>[0,90].map(idleDays=>({k,mov,bo1K,provisional,idleDays}))))));
