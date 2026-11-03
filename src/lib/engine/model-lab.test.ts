import {describe,expect,it} from "vitest";
import {ELO_BASELINE,compareOnHoldout,metrics,walkForward,type LabMatch} from "./model-lab";
const D=86400_000;
describe("model lab (walk-forward, no leakage)",()=>{
  it("does not use a result inside the 24h embargo",()=>{
    const ms:LabMatch[]=[{id:"1",at:0,a:"A",b:"B",aWon:true,format:"BO3"},
      {id:"2",at:12*3600_000,a:"A",b:"B",aWon:true,format:"BO3"},
      {id:"3",at:2*D,a:"A",b:"B",aWon:true,format:"BO3"}];
    const q=walkForward(ms,ELO_BASELINE);
    expect(q[0]).toBe(.5);expect(q[1]).toBe(.5);   // first result not yet visible
    expect(q[2]).toBeGreaterThan(.5);
  });
  it("future results never change earlier predictions",()=>{
    const ms:LabMatch[]=Array.from({length:30},(_,i)=>({id:String(i),at:i*2*D,a:"A",b:i%2?"B":"C",aWon:i%3!==0,format:"BO3"}));
    const a=walkForward(ms,ELO_BASELINE).slice(0,20);
    const flipped=ms.map((m,i)=>i>=20?{...m,aWon:!m.aWon}:m);
    expect(walkForward(flipped,ELO_BASELINE).slice(0,20)).toEqual(a);
  });
  it("computes Brier, accuracy and calibration",()=>{
    const m=metrics([.8,.3],[true,false]);
    expect(m.brier).toBeCloseTo((.04+.09)/2);
    expect(m.accuracy).toBe(1);
    expect(m.calibration.reduce((s,x)=>s+x.n,0)).toBe(2);
  });
  it("keeps the baseline when the holdout is too small",()=>{
    const ms:LabMatch[]=Array.from({length:60},(_,i)=>({id:String(i),at:i*2*D,a:"A",b:"B",aWon:i%2===0,format:"BO1"}));
    expect(compareOnHoldout(ms,[ELO_BASELINE,{...ELO_BASELINE,k:40}]).replaceBaseline).toBe(false);
  });
});
