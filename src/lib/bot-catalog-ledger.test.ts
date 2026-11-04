import {describe,expect,it} from "vitest";
import {catalogSignalMayBeRecorded,selectVerifiedCatalogResult,verifiedCatalogAiSignal} from "./bot-catalog-ledger.server";
import type {TransparentAssessment} from "./engine/transparent-assessment";
const pick={team1_id:"a",team2_id:"b",scheduled_at:"2026-11-04T12:00:00Z"};
const finished=(id:string,at:string,a="a",b="b",s1=2,s2=0)=>({
  id,status:"finished",format:"BO3",
  scheduled_at:at,team1_id:a,team2_id:b,team1_score:s1,team2_score:s2,
});
describe("real-result settlement of Gamma pregame opinions",()=>{
  it("settles only the same two teams in the genuine time window",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      finished("ok","2026-11-04T12:30:00Z"),
      finished("unrelated","2026-11-04T12:30:00Z","c","d"),
      finished("other-week","2026-11-07T12:30:00Z"),
    ])).toEqual({matchId:"ok",winnerId:"a"});
  });
  it("accepts reverse team order without reversing the actual winner",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      finished("reverse","2026-11-04T12:30:00Z","b","a",2,0),
    ])).toEqual({matchId:"reverse",winnerId:"b"});
  });
  it("refuses to fabricate a winner for ambiguous duplicated fixtures",()=>{
    const m=finished("1","2026-11-04T12:30:00Z");
    expect(selectVerifiedCatalogResult(pick,[m,{...m,id:"2"}])).toBeNull();
  });
  it("does not settle ongoing, tied or distant matches",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      {...finished("live","2026-11-04T12:30:00Z"),status:"live"},
      finished("tie","2026-11-04T12:30:00Z","a","b",1,1),
      finished("distant","2026-11-04T18:00:00Z"),
    ])).toBeNull();
  });
  it("does not settle partial, negative or impossible official series scores",()=>{
    for (const [a,b] of [[1,0],[0,-1],[3,1],[3,2]]) {
      expect(selectVerifiedCatalogResult(pick,[
        finished("invalid","2026-11-04T12:30:00Z","a","b",a,b),
      ])).toBeNull();
    }
  });
});

describe("pregame research must remain pregame",()=>{
  const start="2026-11-04T12:00:00Z";
  it("refuses to insert a signal after kickoff or in the last 30 seconds",()=>{
    expect(catalogSignalMayBeRecorded(start,Date.parse("2026-11-04T11:58:00Z"))).toBe(true);
    expect(catalogSignalMayBeRecorded(start,Date.parse("2026-11-04T11:59:31Z"))).toBe(false);
    expect(catalogSignalMayBeRecorded(start,Date.parse("2026-11-04T12:01:00Z"))).toBe(false);
    expect(catalogSignalMayBeRecorded("invalid",Date.now())).toBe(false);
  });
});

const assessment:TransparentAssessment={
  probability1:.68,probability2:.32,kind:"recorded_model",
  evidenceCount:3,confidence:"moderada",summary:"",
  botViews:[{mode:"ai",side:"team1",label:"CS2 AI",
    evidence:[],basis:"model"}],
  evidenceGrade:{level:2,label:"Média evidência",reasons:[]},
  validatedModel:true,
};
describe("calibrated bot opinions separated from exploratory form",()=>{
  it("counts only a recorded pregame model prediction",()=>{
    expect(verifiedCatalogAiSignal(assessment)).toBe(true);
    expect(verifiedCatalogAiSignal({...assessment,kind:"exploratory_form"}))
      .toBe(false);
    expect(verifiedCatalogAiSignal({...assessment,probability1:.53}))
      .toBe(false);
  });
  it("rejects legacy cached records without holdout validation",()=>{
    expect(verifiedCatalogAiSignal({...assessment,validatedModel:false})).toBe(false);
    const {validatedModel: _omitted, ...cached}=assessment;
    expect(verifiedCatalogAiSignal(cached)).toBe(false);
  });
  it("rejects low evidence, missing grade and mismatched selected side",()=>{
    expect(verifiedCatalogAiSignal({...assessment,
      evidenceGrade:{level:1,label:"Baixa evidência",reasons:[]}})).toBe(false);
    const {evidenceGrade,...withoutGrade}=assessment;
    expect(verifiedCatalogAiSignal(withoutGrade)).toBe(false);
    expect(verifiedCatalogAiSignal({...assessment,
      botViews:[{...assessment.botViews[0]!,side:"team2"}]})).toBe(false);
  });
  it("does not treat editorial form or speculative hypotheses as the AI",()=>{
    const speculative={...assessment,botViews:[{...assessment.botViews[0]!,
      basis:"hypothesis" as const}]};
    expect(verifiedCatalogAiSignal(speculative)).toBe(false);
    expect(verifiedCatalogAiSignal({...assessment,botViews:[]})).toBe(false);
    expect(verifiedCatalogAiSignal(null)).toBe(false);
  });
});
