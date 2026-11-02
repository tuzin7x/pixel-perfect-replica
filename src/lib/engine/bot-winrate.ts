/**
 * Three selectors operate on ONE pregame probability. They do not alter a
 * match's odds-independent forecast just to make a mode sound confident.
 *
 * No virtual bankroll stake is permitted without a timestamped, licensed
 * odds quote and a learned model with out-of-sample validation.
 */
export const BOT_MODES=["sniper","analyst","underdog"] as const;
export type BotMode=typeof BOT_MODES[number];
export const BOT_MODEL_VERSION="bot-selectors-v1";
export const BOT_BANKROLL_UNITS=100;
export const BOT_MAX_STAKE_UNITS=2;

export type StrategyInput={
  matchId:string;
  kickoffAt:string;
  team1Id:string;
  team2Id:string;
  team1Name:string;
  team2Name:string;
  team1Probability:number;
  modelVersion:string;
  trainingGames:number;
  backtestSamples:number;
  team1Games:number;
  team2Games:number;
  holdoutCount:number|null;
  holdoutBrier:number|null;
  calendarEvidence?:string[];
  marketUnderdogTeamId?:string|null;
  vrs?:{
    publishedOn:string;
    team1Position:number;
    team2Position:number;
  }|null;
};
export type BotDecision={
  mode:BotMode;
  teamId:string;
  teamName:string;
  modelProbability:number;
  reason:string;
  evidence:string[];
};
export type QuoteSnapshot={
  decimalOdds:number;
  source:string;
  capturedAt:string;
  licensed:boolean;
};

const modelValid=(x:StrategyInput)=>Number.isFinite(x.team1Probability)&&
  x.team1Probability>0&&x.team1Probability<1&&
  x.trainingGames>=50&&x.backtestSamples>=20&&
  x.team1Games>=5&&x.team2Games>=5;
const learned=(x:StrategyInput)=>x.modelVersion==="logit-elo-form-v1" &&
  x.holdoutCount!==null&&x.holdoutCount>=40&&
  x.holdoutBrier!==null&&Number.isFinite(x.holdoutBrier)&&x.holdoutBrier<=.25;

export function selectBotStrategies(input:StrategyInput,now:number):BotDecision[]{
  const kickoff=Date.parse(input.kickoffAt);
  if(!Number.isFinite(now)||!Number.isFinite(kickoff)||
    now>=kickoff-60_000||!modelValid(input)||
    !input.team1Id||!input.team2Id||input.team1Id===input.team2Id)
    return [];
  const p=input.team1Probability;
  const pick1=p>.5;
  const preferred=(mode:BotMode):BotDecision=>{
    const teamId=pick1?input.team1Id:input.team2Id;
    const teamName=pick1?input.team1Name:input.team2Name;
    return {
      mode,teamId,teamName,modelProbability:pick1?p:1-p,
      reason:"ESSE É MEU PALPITE: "+teamName+". Modelo estatístico calculado sobre séries reais anteriores, não pela posição nas odds.",
      evidence:["Modelo "+input.modelVersion,
        input.trainingGames+" resultados usados como referência.",
        input.team1Games+" / "+input.team2Games+" séries por equipe.",
        ...(input.calendarEvidence??[])],
    };
  };
  const decisions:BotDecision[]=[];
  // High-precision mode requires learned model, a wider holdout and a large
  // probability gap. It is allowed to publish ZERO picks for weeks.
  if(input.team1Games>=10&&input.team2Games>=10 &&
    Math.max(p,1-p)>=.64&&input.backtestSamples>=40){
    const d=preferred("sniper");
    d.reason="ESSE É MEU PALPITE: "+d.teamName+". O Sniper encontrou vantagem elevada em resultados anteriores com histórico suficiente de ambos os lados; o adversário ainda pode surpreender.";
    decisions.push(d);
  }
  if(Math.max(p,1-p)>=.52){
    const d=preferred("analyst");
    d.reason="ESSE É MEU PALPITE: "+d.teamName+". O Analista escolheu o lado com maior probabilidade calculada de séries reais. A convicção é limitada pela diferença estatística e pelos dados disponíveis.";
    decisions.push(d);
  }
  // The market or dated Valve standings only IDENTIFY which side is an
  // underdog. The independent historical model must already favor that side.
  // A market price NEVER becomes a model feature or changes p.
  const vrs=input.vrs;
  let underdogId:string|null=null;
  let hierarchyEvidence="";
  if(input.marketUnderdogTeamId&&
    [input.team1Id,input.team2Id].includes(input.marketUnderdogTeamId)){
    underdogId=input.marketUnderdogTeamId;
    hierarchyEvidence="Azarão identificado por cotação Polymarket pré-jogo, sem peso na probabilidade.";
  } else if(vrs&&Number.isInteger(vrs.team1Position)&&vrs.team1Position>0&&
    Number.isInteger(vrs.team2Position)&&vrs.team2Position>0&&
    Math.abs(vrs.team1Position-vrs.team2Position)>=12&&
    Number.isFinite(Date.parse(vrs.publishedOn+"T00:00:00Z"))&&
    Date.parse(vrs.publishedOn+"T00:00:00Z")<=now&&
    now-Date.parse(vrs.publishedOn+"T00:00:00Z")<=75*86400_000){
    underdogId=vrs.team1Position>vrs.team2Position?input.team1Id:input.team2Id;
    hierarchyEvidence="Azarão pelo ranking Valve publicado em "+vrs.publishedOn+
      " (#"+vrs.team1Position+" vs #"+vrs.team2Position+").";
  }
  if(underdogId&&input.backtestSamples>=20){
    const underdog1=underdogId===input.team1Id;
    const probability=underdog1?p:1-p;
    if(probability>=.52){
      const teamName=underdog1?input.team1Name:input.team2Name;
      decisions.push({
        mode:"underdog",teamId:underdogId,teamName,modelProbability:probability,
        reason:"ESSE É MEU PALPITE: "+teamName+
          ". Apesar de ser o azarão externo, o modelo independente de partidas reais favorece este lado.",
        evidence:[hierarchyEvidence,
          "Probabilidade de histórico: "+(probability*100).toFixed(1)+"%.",
          input.team1Games+" / "+input.team2Games+" séries anteriores por equipe.",
          ...(input.calendarEvidence??[])],
      });
    }
  }
  return decisions;
}

/**
 * A transparent experimental fixed-limit risk policy. 0u is correct unless
 * market evidence is licensed, captured BEFORE the pick, and sufficiently
 * recent. This is paper trading only, not a guarantee of positive EV.
 */
export function virtualStake(input:{
  modelProbability:number;
  modelVersion:string;
  holdoutCount:number|null;
  holdoutBrier:number|null;
  quote:QuoteSnapshot|null;
  kickoffAt:string;
  recordedAt:string;
}):{units:number;edge:number|null;reason:string}{
  const {quote}=input;
  if(!quote)return {units:0,edge:null,reason:"Sem odd verificável capturada antes do palpite."};
  const captured=Date.parse(quote.capturedAt);
  const recorded=Date.parse(input.recordedAt);
  const kick=Date.parse(input.kickoffAt);
  if(!quote.licensed||!quote.source.trim()||!Number.isFinite(quote.decimalOdds)||
    quote.decimalOdds<=1||quote.decimalOdds>1000||
    !Number.isFinite(captured)||!Number.isFinite(recorded)||
    !Number.isFinite(kick)||captured>recorded||
    recorded>=kick||recorded-captured>15*60_000){
    return {units:0,edge:null,reason:"Cotação não licenciada, vencida ou capturada após o momento da previsão."};
  }
  const p=input.modelProbability;
  if(!Number.isFinite(p)||p<=0||p>=1||
    input.modelVersion!=="logit-elo-form-v1"||
    (input.holdoutCount??0)<40||
    input.holdoutBrier===null||!Number.isFinite(input.holdoutBrier)||
    input.holdoutBrier>.25)
    return {units:0,edge:null,reason:"Modelo ainda sem validação suficiente para dimensionar stake virtual."};
  const edge=p*quote.decimalOdds-1;
  if(edge<.05)return {units:0,edge,reason:"Sem vantagem teórica mínima acima da odd."};
  const units=edge>=.20?2:edge>=.15?1.5:edge>=.10?1:.5;
  return {units,edge,reason:"Stake virtual limitada, proporcional à vantagem estimada (experimental)."};
}

export type BotSettlement="pending"|"won"|"lost"|"void";
export function settleVirtualPick(
  predictedTeamId:string,
  winnerTeamId:string|null,
  oddsDecimal:number|null,
  units:number,
  cancelled=false,
):{status:BotSettlement;profitUnits:number}{
  if(cancelled)return {status:"void",profitUnits:0};
  if(!winnerTeamId)return {status:"pending",profitUnits:0};
  if(!Number.isFinite(units)||units<0||units>BOT_MAX_STAKE_UNITS)
    throw new RangeError("Stake virtual inválida.");
  const won=predictedTeamId===winnerTeamId;
  if(units>0&&(!Number.isFinite(oddsDecimal)||oddsDecimal===null||oddsDecimal<=1))
    throw new RangeError("Resultado com stake exige odd previamente registrada.");
  const profit=units>0?(won?units*(oddsDecimal!-1):-units):0;
  return {status:won?"won":"lost",profitUnits:Math.round(profit*1000)/1000};
}

export type BotLedgerItem={
  id:string;mode:BotMode;createdAt:string;settledAt:string|null;
  status:BotSettlement;stakeUnits:number;oddsDecimal:number|null;
  profitUnits:number|null;
};
export type BotMetrics={
  picks:number;wins:number;losses:number;voids:number;pending:number;
  winrate:number|null;stakedUnits:number;netUnits:number;
  roi:number|null;bankrollUnits:number;maxDrawdownUnits:number;
};
export function calculateBotMetrics(rows:BotLedgerItem[]):BotMetrics {
  const picks=rows.length;
  const wins=rows.filter(x=>x.status==="won").length;
  const losses=rows.filter(x=>x.status==="lost").length;
  const voids=rows.filter(x=>x.status==="void").length;
  const pending=rows.filter(x=>x.status==="pending").length;
  const settled=rows.filter(x=>x.status==="won"||x.status==="lost");
  const stakedUnits=settled.reduce((a,x)=>a+x.stakeUnits,0);
  const netUnits=settled.reduce((a,x)=>a+(x.profitUnits??0),0);
  const timeline=rows.filter(x=>x.settledAt&&x.status!=="pending")
    .slice().sort((a,b)=>(a.settledAt??"").localeCompare(b.settledAt??"")||a.id.localeCompare(b.id));
  let equity=BOT_BANKROLL_UNITS,peak=equity,drawdown=0;
  for(const row of timeline){
    equity+=row.profitUnits??0;
    peak=Math.max(peak,equity);
    drawdown=Math.max(drawdown,peak-equity);
  }
  return {
    picks,wins,losses,voids,pending,
    winrate:wins+losses?wins/(wins+losses):null,
    stakedUnits:Number(stakedUnits.toFixed(3)),netUnits:Number(netUnits.toFixed(3)),
    roi:stakedUnits?netUnits/stakedUnits:null,
    bankrollUnits:Number((BOT_BANKROLL_UNITS+netUnits).toFixed(3)),
    maxDrawdownUnits:Number(drawdown.toFixed(3)),
  };
}
