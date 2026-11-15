import {describe,it,expect} from "vitest";
import {assessPregame,pickProbabilityBand,recordedSideProbability} from "./transparent-assessment";
import type {PregameInsight} from "./pregame";

const form=(played:number,wins:number)=>({
  played,wins,losses:played-wins,lastFive:[] as ("W"|"L")[],
  last30Days:{played,wins},last90Days:{played,wins},
  trend:"stable" as const,
});
function insight(a=0,aw=0,b=0,bw=0):PregameInsight {
  return {
    type:"insufficient",pickTeamId:null,pickTeamName:null,
    title:"",reason:"",probability1:null,confidenceLabel:"",evidence:[],strengths:[],risks:[],
    form1:form(a,aw),form2:form(b,bw),
    h2h:{total:0,team1Wins:0,team2Wins:0},rank1:null,rank2:null,
    rankingDate:null,rankingSource:null,
  };
}
const asOf=Date.parse("2026-11-03T12:00:00Z");
describe("display probability bands",()=>{
  it.each([
    [.599999,null],[.60,"moderate"],[.649999,"moderate"],
    [.65,"strong"],[.699999,"strong"],[.70,"very_strong"],[.999,"very_strong"],
  ] as const)("classifies raw chosen-side probability %s without rounding",(p,band)=>{
    expect(pickProbabilityBand(p)).toBe(band);
  });
  it.each([undefined,null,NaN,Infinity,-Infinity,-.1,0,1,1.1,"0.7"])(
    "does not manufacture a band from invalid probability %s",p=>{
      expect(pickProbabilityBand(p)).toBeNull();
    },
  );
  it("reads the already selected side instead of selecting the favourite",()=>{
    expect(recordedSideProbability("recorded_model",.35,"team2")).toBe(.65);
    expect(pickProbabilityBand(recordedSideProbability("recorded_model",.35,"team2"))).toBe("strong");
    expect(pickProbabilityBand(recordedSideProbability("recorded_model",.8,"team2"))).toBeNull();
    expect(recordedSideProbability("recorded_model","0.3","team2")).toBe(.7);
    expect(recordedSideProbability("exploratory_form",.8,"team1")).toBeNull();
    expect(recordedSideProbability("recorded_model",.8,null)).toBeNull();
  });
});
function verifiedRanking(x:PregameInsight,rank1=5,rank2=12) {
  x.rank1={position:rank1,points:1200};x.rank2={position:rank2,points:900};
  x.rankingDate="2026-10-27";
  return x;
}
describe("one AI pregame recommendation, evidence gated",()=>{
  it("does not manufacture picks without evidence",()=>{
    const r=assessPregame(insight(),"A","B",{asOf});
    expect(r.kind).toBe("neutral");
    expect(r.botViews).toHaveLength(1);
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.summary).toContain("sem palpite recomendado");
  });
  it("ranking alone never becomes a recommended team, even #1 vs #300",()=>{
    const r=assessPregame(verifiedRanking(insight(),1,300),"A","B",{asOf});
    expect(r.botViews[0]).toMatchObject({side:null,basis:"hypothesis"});
    expect(r.kind).toBe("neutral");
    expect(r.confidence).toBe("indeterminada");
  });
  it("cold start and isolated H2H differences remain research, never public picks",()=>{
    const x=insight(2,2,2,0);x.h2h={total:1,team1Wins:1,team2Wins:0};
    const r=assessPregame(x,"A","B",{asOf});
    expect(r.kind).toBe("preliminary");
    expect(r.evidenceGrade?.level).toBe(1);
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("even strong uncalibrated form alone is not a betting recommendation",()=>{
    const r=assessPregame(insight(10,10,10,0),"A","B",{asOf});
    expect(r.kind).toBe("exploratory_form");
    expect(r.probability1).toBeLessThanOrEqual(.56);
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("near-even recorded model (51%) abstains instead of forced selection",()=>{
    const x=verifiedRanking(insight(10,5,10,5));x.probability1=.51;
    const r=assessPregame(x,"A","B",{asOf});
    expect(r.kind).toBe("recorded_model");
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("strong numeric model still abstains when grade is low",()=>{
    const x=insight(2,2,2,0);x.probability1=.92;
    const r=assessPregame(x,"A","B",{asOf});
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.evidenceGrade?.level).toBe(1);
    expect(r.summary).toContain("sem palpite recomendado");
  });
  it("a strong unvalidated Elo becomes a MODERATE pick, never the validated one",()=>{
    const x=verifiedRanking(insight(12,9,12,3));x.probability1=.8;
    const r=assessPregame(x,"A","B",{asOf});
    expect(r.evidenceGrade?.level).toBe(2);
    expect(r.validatedModel).toBe(false);
    expect(r.botViews[0]).toMatchObject({side:"team1",basis:"moderate"});
    expect(r.summary).toContain("palpite moderado");
  });
  it("no moderate pick below 60%, with thin samples or without recent activity",()=>{
    const low=verifiedRanking(insight(12,9,12,3));low.probability1=.59;
    expect(assessPregame(low,"A","B",{asOf}).botViews[0]?.side).toBeNull();
    const thin=insight(4,4,12,3);thin.probability1=.75;
    expect(assessPregame(thin,"A","B",{asOf}).botViews[0]?.side).toBeNull();
  });
  it("shows an independent Elo trend (55–60%) without upgrading it to a pick",()=>{
    const x=verifiedRanking(insight(12,9,12,3));x.probability1=.583;
    const r=assessPregame(x,"A","B",{asOf,modelValidated:false});
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.researchSide).toBe("team1");
    expect(r.researchBasis).toBe("recorded_elo");
    expect(r.validatedModel).toBe(false);
  });
  it("exposes a verified form trend when Elo was not recorded, but without pretending to have a model",()=>{
    const r=assessPregame(insight(10,9,10,1),"A","B",{asOf});
    expect(r.kind).toBe("exploratory_form");
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.researchSide).toBe("team1");
    expect(r.researchBasis).toBe("verified_form");
  });
  it("does not invent a trend for weak, even or tiny-sample matches",()=>{
    const even=insight(10,5,10,5);even.probability1=.53;
    expect(assessPregame(even,"A","B",{asOf}).researchSide).toBeNull();
    expect(assessPregame(insight(2,2,2,0),"A","B",{asOf}).researchSide).toBeNull();
    expect(assessPregame(insight(),"A","B",{asOf}).researchSide).toBeNull();
  });
  it("shows a 55% recorded model direction as research, never an official pick",()=>{
    const x=verifiedRanking(insight(10,7,10,3));x.probability1=.55;
    const r=assessPregame(x,"A","B",{asOf,modelValidated:false});
    expect(r.researchSide).toBe("team1");
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("keeps an official validated pick distinct from the experimental lane",()=>{
    const x=verifiedRanking(insight(10,8,10,2));x.probability1=.7;
    const r=assessPregame(x,"A","B",{asOf,modelValidated:true});
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.researchSide).toBeNull();
  });
  it("allows robust pregame-model selection with medium verified evidence",()=>{
    const x=verifiedRanking(insight(12,9,12,3));x.probability1=.72;
    const r=assessPregame(x,"A","B",{asOf,modelValidated:true});
    expect(r.evidenceGrade?.level).toBe(2);
    expect(r.validatedModel).toBe(true);
    expect(r.botViews[0]).toMatchObject({side:"team1",basis:"model"});
    expect(r.probability1).toBe(.72);
  });
  it("can choose a legitimate underdog on fundamentals, never from an odd",()=>{
    const x=verifiedRanking(insight(12,6,12,9),8,17);x.probability1=.32;
    const r=assessPregame(x,"A","B",{asOf,modelValidated:true});
    expect(r.botViews[0]?.side).toBe("team2");
    expect(r.evidenceGrade?.level).toBe(2);
  });
  it("forbids a public pick if ranking strongly contradicts the model side",()=>{
    const x=verifiedRanking(insight(12,9,12,3),80,1);x.probability1=.72;
    const r=assessPregame(x,"A","B",{asOf});
    expect(r.evidenceGrade?.level).toBe(1);
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("display bands never change an assessment's selected side or qualification",()=>{
    for(const p of [.60,.649,.65,.699,.70,.8,.3,.35,.4]){
      const x=insight(12,9,12,3);x.probability1=p;
      const a=assessPregame(x,"A","B",{asOf});
      const before=structuredClone(a);
      const side=a.botViews[0]!.side;
      pickProbabilityBand(recordedSideProbability(a.kind,a.probability1,side));
      expect(a).toEqual(before);
      expect(side).toBe(p>.5?"team1":"team2");
      expect(a.botViews[0]!.basis).toBe("moderate");
      expect(a.validatedModel).toBe(false);
    }
  });
});

// Review 2026-11-14: a recorded Elo of >= 60% with no tier was described as "no side has enough edge" /
// "tendência fraca", while only the sample gates (R15) or a fresh ranking contradiction blocked it.
describe("a recorded Elo of >= 60% without a tier names its block (review 2026-11-14)",()=>{
  it("short sample, too few recent series or a fresh ranking contradiction: eloBlock and the summary say so",()=>{
    const thin=verifiedRanking(insight(3,2,12,3));thin.probability1=.7;
    const t=assessPregame(thin,"Alpha","Beta",{asOf});
    expect(t.botViews[0]?.side).toBeNull();
    expect(t.eloBlock).toBe("short_sample");
    expect(t.summary).toContain("O Elo registrado dá 70% para Alpha, mas o histórico é curto para um palpite (mínimo de 5 séries por equipe e 2 nos últimos 90 dias).");
    expect(t.summary).not.toMatch(/tendência fraca|não deu vantagem/);
    const team2=verifiedRanking(insight(3,2,12,3));team2.probability1=.3;
    expect(assessPregame(team2,"Alpha","Beta",{asOf}).summary).toContain("dá 70% para Beta, mas o histórico é curto");
    const quiet=verifiedRanking(insight(12,9,12,3));quiet.probability1=.7;quiet.form2={...quiet.form2,last90Days:{played:1,wins:0}};
    expect(assessPregame(quiet,"Alpha","Beta",{asOf}).eloBlock).toBe("short_sample");
    const rank=verifiedRanking(insight(12,9,12,3),40,5);rank.probability1=.65;
    const r=assessPregame(rank,"Alpha","Beta",{asOf});
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.eloBlock).toBe("rank_conflict");
    expect(r.summary).toContain("O Elo registrado dá 65% para Alpha, mas o ranking Valve recente contradiz fortemente esse lado.");
  });
  it("no block below 60%, with a tier, or without a recorded forecast",()=>{
    const low=verifiedRanking(insight(3,2,12,3));low.probability1=.59;
    expect(assessPregame(low,"A","B",{asOf}).eloBlock).toBeNull();
    const ok=verifiedRanking(insight(12,9,12,3));ok.probability1=.7;
    const m=assessPregame(ok,"A","B",{asOf});
    expect(m.botViews[0]?.basis).toBe("moderate");
    expect(m.eloBlock).toBeNull();
    expect(assessPregame(insight(3,2,12,3),"A","B",{asOf}).eloBlock).toBeNull();
  });
});

describe("evidence of a side chosen elsewhere (owner report 2026-11-15: tier S lean showed 'Nenhuma equipe escolhida')",()=>{
  it("a balanced recorded model (51%) chooses no side but grades the evidence of each side with the same rubric",()=>{
    const x=verifiedRanking(insight(20,11,20,10));x.probability1=.512;
    const r=assessPregame(x,"Spirit","FURIA",{asOf,modelValidated:true});
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.evidenceGrade?.level).toBe(0);
    expect(r.evidenceGrade?.reasons[0]).toContain("Nenhuma equipe escolhida");
    expect(r.evidenceIfChosen?.team1.level).toBeGreaterThanOrEqual(2);       // plenty of verified data
    expect(r.evidenceIfChosen?.team1.reasons.join(" ")).not.toContain("Nenhuma equipe escolhida");
    expect(r.evidenceIfChosen?.team2.level).toBeGreaterThanOrEqual(2);
  });
  it("an assessment that chose a side carries no per-side grades (its own grade is that side's)",()=>{
    const x=verifiedRanking(insight(20,15,20,5));x.probability1=.7;
    expect(assessPregame(x,"A","B",{asOf,modelValidated:true}).evidenceIfChosen).toBeNull();
  });
});
