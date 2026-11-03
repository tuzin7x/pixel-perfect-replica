import {describe,expect,it} from "vitest";
import {V3_BASELINE,walkV3,fitLogit,predictLogit,clusteredDelta,type V3Match} from "./rating-v3";
import {walkForward,ELO_BASELINE} from "./model-lab";
const D=86400_000;
const ms:V3Match[]=Array.from({length:80},(_,i)=>({id:String(i),at:i*D,a:i%3?"A":"B",b:i%3?"C":"A",aWon:i%4!==0,format:i%2?"BO1":"BO3",margin:i%5?1:2}));
describe("AI V3 protocol",()=>{
  it("baseline reproduces production Elo exactly",()=>{
    expect(walkV3(ms,V3_BASELINE).map(r=>r.p)).toEqual(walkForward(ms,ELO_BASELINE));
  });
  it("no leakage: later results never change earlier features",()=>{
    const a=walkV3(ms,{...V3_BASELINE,mov:.5}).slice(0,50);
    const b=walkV3(ms.map((m,i)=>i>=50?{...m,aWon:!m.aWon,margin:2}:m),{...V3_BASELINE,mov:.5}).slice(0,50);
    expect(b).toEqual(a);
  });
  it("logit fitted on rows returns valid probabilities",()=>{
    const rows=walkV3(ms,V3_BASELINE);const w=fitLogit(rows);
    for(const r of rows){const p=predictLogit(w,r);expect(p).toBeGreaterThan(0);expect(p).toBeLessThan(1);}
  });
  it("identical models give a CI around zero",()=>{
    const rows=walkV3(ms,V3_BASELINE);const q=rows.map(r=>r.p);
    const d=clusteredDelta(q,q,rows,50);
    expect(d.logLoss.lower).toBe(0);expect(d.brier.upper).toBe(0);
  });
});
