import { describe, it, expect } from "vitest";
import { botPickVisual } from "./bot-pick-presentation";
import type { PregameInsight } from "./engine/pregame";
import type { TransparentAssessment } from "./engine/transparent-assessment";

const a = (additional:Partial<TransparentAssessment>={}):TransparentAssessment=>({
  kind:"recorded_model",probability1:.68,probability2:.32,evidenceCount:2,
  confidence:"baixa",summary:"",botViews:[{mode:"ai",side:null,label:"AI",evidence:[],basis:"hypothesis"}],
  evidenceGrade:{level:1,label:"Baixa evidência",reasons:[]},
  validatedModel:false,researchSide:"team1",researchBasis:"recorded_elo",...additional,
});
const insight=(assessment:TransparentAssessment):PregameInsight=>
  ({assessment} as PregameInsight);
describe("bot presentation, live and compact",()=>{
  it("uses frozen official opinion during live even when old current model abstains",()=>{
    const x=insight(a());
    x.frozenBotPick={side:"team2",percent:52.3,source:"model",
      validated:false,recordedAt:"2026-11-03T10:00:00Z"};
    const v=botPickVisual({insight:x,team1:"megoshort",team2:"Honvéd",live:true,eligible:false});
    expect(v).toMatchObject({name:"Honvéd",percent:52.3,kind:"frozen"});
  });
  it("renders a stored form opinion without inventing a percentage",()=>{
    const x=insight(a());
    x.frozenBotPick={side:"team1",percent:null,source:"form",validated:false,recordedAt:"2026-11-03T10:00:00Z"};
    expect(botPickVisual({insight:x,team1:"FURIA",team2:"TheMongolz",live:true,eligible:false}))
      .toMatchObject({name:"FURIA",percent:null,kind:"frozen"});
  });
  it("never recomputes a pick after live kickoff with no saved opinion",()=>{
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:true,eligible:true})).toBeNull();
  });
  it("shows experimental pregame registered Elo separately from validated picks",()=>{
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:false,eligible:true}))
      .toMatchObject({name:"A",percent:68,kind:"experimental"});
  });
  it("rejects missing analysis, ineligible fixture and neutral prediction",()=>{
    expect(botPickVisual({insight:undefined,team1:"A",team2:"B",live:false,eligible:true})).toBeNull();
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:false,eligible:false})).toBeNull();
    expect(botPickVisual({insight:insight(a({researchSide:null})),team1:"A",team2:"B",live:false,eligible:true})).toBeNull();
  });
});
