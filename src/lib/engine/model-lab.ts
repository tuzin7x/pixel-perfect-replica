/**
 * Model lab: walk-forward comparison of rating models, no future leakage.
 * A result only updates ratings once it is >= 24h older than the match being
 * predicted (same embargo as production). Odds never enter.
 * Parameters are chosen on the TRAIN part only; the final 30% is an untouched
 * holdout. A candidate replaces Elo only if it beats it on that holdout.
 */
export type LabMatch={id:string;at:number;a:string;b:string;aWon:boolean;format:string|null};
export type LabParams={k:number;provisionalBoost:number;shrinkDays:number;bo1Damp:number};
export type LabMetrics={n:number;brier:number;logLoss:number;accuracy:number;calibration:{bin:string;n:number;predicted:number;observed:number}[]};

const EMBARGO=24*3600_000,DAY=86400_000;
export const ELO_BASELINE:LabParams={k:24,provisionalBoost:0,shrinkDays:0,bo1Damp:1};

/** Returns P(a wins) for each match in chronological order. */
export function walkForward(matches:readonly LabMatch[],p:LabParams):number[]{
  const sorted=[...matches].sort((x,y)=>x.at-y.at);
  const r=new Map<string,number>(),n=new Map<string,number>(),last=new Map<string,number>();
  const pending:LabMatch[]=[];const out:number[]=[];
  const rating=(t:string,now:number)=>{
    const base=r.get(t)??1500;
    if(!p.shrinkDays)return base;
    const idle=(now-(last.get(t)??now))/DAY;
    const w=Math.exp(-Math.max(0,idle)/p.shrinkDays); // inactive teams drift to the mean
    return 1500+(base-1500)*w;
  };
  let applied=0;
  for(const m of sorted){
    while(applied<pending.length&&pending[applied]!.at+EMBARGO<=m.at){
      const x=pending[applied++]!;
      const ra=rating(x.a,x.at),rb=rating(x.b,x.at);
      const e=1/(1+10**((rb-ra)/400));
      const ka=p.k*(1+p.provisionalBoost/Math.sqrt(1+(n.get(x.a)??0)));
      const kb=p.k*(1+p.provisionalBoost/Math.sqrt(1+(n.get(x.b)??0)));
      const damp=x.format==="BO1"?p.bo1Damp:1;
      const s=x.aWon?1:0;
      r.set(x.a,ra+ka*damp*(s-e));r.set(x.b,rb-kb*damp*(s-e));
      n.set(x.a,(n.get(x.a)??0)+1);n.set(x.b,(n.get(x.b)??0)+1);
      last.set(x.a,x.at);last.set(x.b,x.at);
    }
    const ra=rating(m.a,m.at),rb=rating(m.b,m.at);
    let q=1/(1+10**((rb-ra)/400));
    if(m.format==="BO1")q=.5+(q-.5)*p.bo1Damp; // BO1 is noisier
    out.push(Math.min(.98,Math.max(.02,q)));
    pending.push(m);
  }
  return out;
}

export function metrics(prob:readonly number[],won:readonly boolean[]):LabMetrics{
  const n=prob.length;let b=0,l=0,a=0;
  const bins=[.5,.55,.6,.65,.7,1.01].map((hi,i,arr)=>({lo:i?arr[i-1]!:0,hi,n:0,p:0,o:0}));
  for(let i=0;i<n;i++){
    const q=prob[i]!,y=won[i]?1:0;
    b+=(q-y)**2;l+=-(y*Math.log(q)+(1-y)*Math.log(1-q));
    if((q>=.5)===(y===1))a++;
    // fold to the favourite's perspective for calibration
    const f=q>=.5?q:1-q,fy=q>=.5?y:1-y;
    const bin=bins.find(x=>f>=x.lo&&f<x.hi)!;bin.n++;bin.p+=f;bin.o+=fy;
  }
  return {n,brier:n?b/n:NaN,logLoss:n?l/n:NaN,accuracy:n?a/n:NaN,
    calibration:bins.filter(x=>x.n).map(x=>({bin:Math.round(x.lo*100)+"–"+Math.min(100,Math.round(x.hi*100))+"%",n:x.n,predicted:x.p/x.n,observed:x.o/x.n}))};
}

export type LabReport={
  trainSize:number;holdoutSize:number;baseline:LabMetrics;candidate:LabMetrics;
  candidateParams:LabParams;
  /** Bootstrap 95% lower bound of (baseline Brier - candidate Brier) on holdout. */
  improvementLower95:number;replaceBaseline:boolean;
};

export function compareOnHoldout(all:readonly LabMatch[],grid:readonly LabParams[],seed=7):LabReport{
  const sorted=[...all].sort((x,y)=>x.at-y.at);
  const cut=Math.floor(sorted.length*.7);
  const won=sorted.map(m=>m.aWon);
  // Choose params on the train part only.
  let best=ELO_BASELINE,bestBrier=Infinity;
  for(const g of grid){
    const q=walkForward(sorted,g).slice(0,cut);
    const s=metrics(q,won.slice(0,cut)).brier;
    if(s<bestBrier){bestBrier=s;best=g;}
  }
  const qb=walkForward(sorted,ELO_BASELINE).slice(cut),qc=walkForward(sorted,best).slice(cut);
  const wh=won.slice(cut);
  const base=metrics(qb,wh),cand=metrics(qc,wh);
  // Paired bootstrap, deterministic LCG.
  let x=seed;const rnd=()=>{x=(x*1103515245+12345)%2147483648;return x/2147483648;};
  const diffs:number[]=[];
  for(let k=0;k<400;k++){
    let d=0;for(let i=0;i<wh.length;i++){const j=Math.floor(rnd()*wh.length);const y=wh[j]?1:0;
      d+=(qb[j]!-y)**2-(qc[j]!-y)**2;}
    diffs.push(d/wh.length);
  }
  diffs.sort((a,b)=>a-b);
  const lower=diffs[Math.floor(.025*diffs.length)]??0;
  return {trainSize:cut,holdoutSize:wh.length,baseline:base,candidate:cand,candidateParams:best,
    improvementLower95:lower,replaceBaseline:wh.length>=200&&lower>0};
}

export const LAB_GRID:LabParams[]=[16,24,32,40].flatMap(k=>[0,1.5].flatMap(pb=>[0,60].flatMap(sd=>[1,.7].map(bd=>({k,provisionalBoost:pb,shrinkDays:sd,bo1Damp:bd})))));
