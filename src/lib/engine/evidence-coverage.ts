/**
 * Motor de análise v2 — matriz de cobertura e perfil enriquecido por equipe.
 * Pure and deterministic. Input history MUST already be the as-of (pre-kickoff,
 * 24h-embargoed) set. Odds never enter. Every factor carries source/observedAt;
 * a factor without real data is reported as missing, never filled in.
 */
/** pt-BR elapsed time: "30 h", "162,8 h" up to 48 h, then "6,8 dias"; "—" when unknown. */
export function fmtHoursBr(h:number|null|undefined):string{
  if(h===null||h===undefined||!Number.isFinite(h))return "—";
  if(h>=48)return (Math.round(h/24*10)/10).toLocaleString("pt-BR",{maximumFractionDigits:1})+" dias";
  return (Math.round(h*10)/10).toLocaleString("pt-BR",{maximumFractionDigits:1})+" h";
}

/** v3 (2026-11-09): maps, roster observation and LAN/online are per fixture
 * (were global counts / the max over every team), rest includes the 24h agenda. */
export const COVERAGE_VERSION="cs2-coverage-v3";

export type CoverageResult={
  id:string;scheduledAt:string|null;format?:string|null;
  team1Id:string|null;team2Id:string|null;team1Score:number|null;team2Score:number|null;
};
export type WindowRecord={played:number;wins:number};
export type TeamProfile={
  last5:WindowRecord;last10:WindowRecord;last20:WindowRecord;
  /** Exponential recency weight, half-life 30 days, Beta(2,2) shrinkage. */
  weightedWinRate:number|null;
  bo1:WindowRecord;bo3plus:WindowRecord;
  /** Opponents with a dated Valve ranking among the last 20 series. */
  rankedOpponents:number;avgOpponentRank:number|null;
  winsVsTop30:number;gamesVsTop30:number;
  lastPlayedAt:string|null;
};
export type FactorStatus="available"|"partial"|"missing";
export type CoverageFactor={id:string;label:string;status:FactorStatus;detail:string;source:string;observedAt:string|null};
export type Argument={side:"team1"|"team2";text:string;factor:string};
export type CoverageMatrix={
  version:string;coveragePct:number;
  team1:TeamProfile;team2:TeamProfile;
  factors:CoverageFactor[];
  arguments:Argument[];
  conflicts:string[];
};

const DAY=86400_000;
const at=(r:CoverageResult)=>r.scheduledAt?Date.parse(r.scheduledAt):NaN;
const rec=(rows:{won:boolean}[]):WindowRecord=>({played:rows.length,wins:rows.filter(r=>r.won).length});
const pct=(w:WindowRecord)=>w.played?Math.round(100*w.wins/w.played)+"%":"—";

export function teamProfile(teamId:string,history:readonly CoverageResult[],asOf:number,
  rankOf:(teamId:string)=>number|null):TeamProfile{
  const rows=history.filter(r=>(r.team1Id===teamId||r.team2Id===teamId)&&r.team1Id!==r.team2Id&&
    Number.isInteger(r.team1Score)&&Number.isInteger(r.team2Score)&&r.team1Score!==r.team2Score&&
    Number.isFinite(at(r))&&at(r)<asOf)
    .sort((a,b)=>at(b)-at(a))
    .map(r=>{
      const us1=r.team1Id===teamId;
      const won=us1?r.team1Score!>r.team2Score!:r.team2Score!>r.team1Score!;
      return {won,at:at(r),format:r.format??null,opp:(us1?r.team2Id:r.team1Id)!,iso:r.scheduledAt};
    });
  let w=0,s=0;
  for(const r of rows){const k=Math.pow(.5,(asOf-r.at)/(30*DAY));w+=k;if(r.won)s+=k;}
  const last20=rows.slice(0,20);
  const ranks=last20.map(r=>rankOf(r.opp)).filter((x):x is number=>x!==null);
  const top=last20.filter(r=>{const k=rankOf(r.opp);return k!==null&&k<=30;});
  return {
    last5:rec(rows.slice(0,5)),last10:rec(rows.slice(0,10)),last20:rec(last20),
    weightedWinRate:rows.length?(s+2)/(w+4):null,
    bo1:rec(rows.filter(r=>r.format==="BO1")),
    bo3plus:rec(rows.filter(r=>r.format==="BO3"||r.format==="BO5")),
    rankedOpponents:ranks.length,
    avgOpponentRank:ranks.length?Math.round(ranks.reduce((a,b)=>a+b,0)/ranks.length):null,
    winsVsTop30:top.filter(r=>r.won).length,gamesVsTop30:top.length,
    lastPlayedAt:rows[0]?.iso??null,
  };
}

export type CoverageInput={
  team1Id:string;team2Id:string;team1Name:string;team2Name:string;
  format:string|null;kickoff:number;history:readonly CoverageResult[];
  rankOf:(teamId:string)=>number|null;
  rank1:number|null;rank2:number|null;rankingDate:string|null;
  h2h:{total:number;team1Wins:number;team2Wins:number};
  rosterPlayers1:number;rosterPlayers2:number;
  /** Latest PandaScore roster observation of EACH team up to the analysis time (null = not found). */
  rosterObservedAt1:string|null;rosterObservedAt2:string|null;
  restHours1:number|null;restHours2:number|null;
  /** Series started in the 48h before kickoff (finished or scheduled; display only). */
  load48h1?:number|null;load48h2?:number|null;
  recordedModel:boolean;
  /** Audit Z4: approval of the model behind the recorded forecast (holdout / prospective test), evaluated
   * by the caller: true approved, false evaluated and not approved, null/undefined not evaluated. */
  modelApproved?:boolean|null;
  /** Audit Z4: why there is no usable recorded forecast, when known. */
  modelGap?:"no_prediction"|"integrity_failed"|"invalid_probability"|null;
  /** Version and server recording time of the recorded model behind the % (null = none). */
  modelVersion?:string|null;modelRecordedAt?:string|null;
  /** Liquipedia maps of each team in the 90 days before kickoff (null = not read). */
  mapResults1:number|null;mapResults2:number|null;mapsObservedAt:string|null;
  playerStatRows:number;
  /** LAN/online of this fixture's event (null = not found) and where it came from. */
  venue:"offline"|"online"|"hybrid"|null;venueSource:string|null;
  /** When the venue was read (PandaScore fixture read or Liquipedia page fetch). */
  venueObservedAt?:string|null;
};
export const VENUE_LABEL={offline:"LAN",online:"Online",hybrid:"Híbrido (LAN e online)"} as const;

export function buildCoverageMatrix(x:CoverageInput):CoverageMatrix{
  const p1=teamProfile(x.team1Id,x.history,x.kickoff,x.rankOf);
  const p2=teamProfile(x.team2Id,x.history,x.kickoff,x.rankOf);
  const lastObs=[p1.lastPlayedAt,p2.lastPlayedAt].filter(Boolean).sort().at(-1)??null;
  const F:CoverageFactor[]=[];
  const add=(id:string,label:string,status:FactorStatus,detail:string,source:string,observedAt:string|null)=>
    F.push({id,label,status,detail,source,observedAt});
  const both=(a:number,b:number,full:number)=>a>=full&&b>=full?"available":a>0&&b>0?"partial":"missing";
  add("form","Séries recentes (5/10/20)",both(p1.last10.played,p2.last10.played,10),
    x.team1Name+" "+p1.last10.wins+"-"+(p1.last10.played-p1.last10.wins)+" · "+
    x.team2Name+" "+p2.last10.wins+"-"+(p2.last10.played-p2.last10.wins)+" (últimas 10)",
    "PandaScore · resultados oficiais",lastObs);
  add("sos","Força dos adversários",both(p1.rankedOpponents,p2.rankedOpponents,5),
    "Ranking médio dos rivais: "+(p1.avgOpponentRank??"—")+" vs "+(p2.avgOpponentRank??"—"),
    "Valve VRS datado + PandaScore",x.rankingDate);
  add("ranking","Ranking Valve oficial",x.rank1&&x.rank2?"available":x.rank1||x.rank2?"partial":"missing",
    (x.rank1?"#"+x.rank1:"sem ranking")+" vs "+(x.rank2?"#"+x.rank2:"sem ranking"),"Valve VRS",x.rankingDate);
  const fmtKey=x.format==="BO1"?"bo1":"bo3plus";
  add("format","Desempenho no formato "+(x.format??"?"),
    x.format?both(p1[fmtKey].played,p2[fmtKey].played,5):"missing",
    x.format?pct(p1[fmtKey])+" ("+p1[fmtKey].played+") vs "+pct(p2[fmtKey])+" ("+p2[fmtKey].played+")":"Formato não informado",
    "PandaScore",lastObs);
  add("h2h","Confronto direto",x.h2h.total>=2?"available":x.h2h.total===1?"partial":"missing",
    x.h2h.total?x.h2h.team1Wins+" a "+x.h2h.team2Wins+" em "+x.h2h.total+" séries (contexto, não conta duas vezes)":"Sem confronto registrado",
    "PandaScore",lastObs);
  const load=(n:number|null|undefined)=>n==null?"—":n+(n===1?" série":" séries");
  add("rest","Descanso e calendário",x.restHours1!==null&&x.restHours2!==null?"available":"partial",
    "Último jogo (encerrado ou agendado nas 24h antes) há "+fmtHoursBr(x.restHours1)+" vs "+fmtHoursBr(x.restHours2)+
      "; carga 48 h: "+load(x.load48h1)+" vs "+load(x.load48h2)+" (sem inferir viagem ou saúde)",
    "PandaScore · resultados + agenda das 48h anteriores",lastObs);
  const obs=[x.rosterObservedAt1,x.rosterObservedAt2];
  add("roster","Elenco registrado",x.rosterPlayers1>=5&&x.rosterPlayers2>=5&&obs.every(Boolean)?"available":x.rosterPlayers1||x.rosterPlayers2?"partial":"missing",
    x.rosterPlayers1+" e "+x.rosterPlayers2+" jogadores com ID verificável; observação de elenco: "+
      (obs.every(Boolean)?"das duas equipes":obs[0]?"só de "+x.team1Name:obs[1]?"só de "+x.team2Name:"não encontrada")+"; substituições não confirmadas",
    "PandaScore · observação de elenco por equipe (data = a mais antiga das duas)",
    obs.every(Boolean)?[...obs].sort()[0]!:obs[0]??obs[1]??null);
  // Audit Z4: raw coverage = a sound recorded forecast exists (status unchanged); its approval is stated
  // apart and only when evaluated. The mere existence of a forecast is never "Modelo validado".
  add("model","Previsão do modelo",x.recordedModel?"available":"missing",
    x.recordedModel
      ?"Previsão gravada antes do jogo · "+(x.modelApproved===true?"modelo validado (holdout temporal ou teste prospectivo)":
        x.modelApproved===false?"modelo ainda não validado":"validação não avaliada")
      // Neutral cause (review of audit Z4): the check covers the time AND the identity/order of the teams,
      // so a slot swap of the same two teams is not reported as "outros times".
      :x.modelGap==="integrity_failed"?"Previsão encontrada que não passou na checagem pré-jogo (horário ou identidade/ordem dos times): não usada"
      :x.modelGap==="invalid_probability"?"Previsão encontrada com probabilidade inválida: não usada"
      :"Nenhuma previsão registrada para este jogo",
    "7x Intelligence"+(x.recordedModel&&x.modelVersion?" · "+x.modelVersion:""),
    x.recordedModel?x.modelRecordedAt??null:null);
  const m1=x.mapResults1,m2=x.mapResults2;
  add("maps","Mapas (90 dias antes do jogo)",m1!==null&&m2!==null&&m1>=8&&m2>=8?"available":(m1??0)>0||(m2??0)>0?"partial":"missing",
    m1===null&&m2===null?"Mapas não encontrados":
      x.team1Name+" "+(m1===null?"mapas não encontrados":m1+" mapas")+" · "+x.team2Name+" "+(m2===null?"mapas não encontrados":m2+" mapas")+"; veto real não encontrado; tendência por frequência",
    "Liquipedia · API MediaWiki (CC BY-SA 3.0), mapas até o kickoff",x.mapsObservedAt);
  add("players","Estatísticas individuais",x.playerStatRows>0?"partial":"missing",
    x.playerStatRows>0?x.playerStatRows+" registros":"Rating/ADR/KAST exigem demos próprias ou fonte licenciada",
    "Pendente: FACEIT verificado / demos (Awpy)",null);
  add("lan","LAN vs online",x.venue?"available":"missing",
    x.venue?VENUE_LABEL[x.venue]:"não encontrado",x.venueSource??"PandaScore / Liquipedia (infobox do torneio)",
    x.venue?x.venueObservedAt??null:null);

  const score={available:1,partial:.5,missing:0};
  const coveragePct=Math.round(100*F.reduce((a,f)=>a+score[f.status],0)/F.length);

  // Arguments: each from ONE factor; H2H never doubles as form evidence.
  const A:Argument[]=[];
  const lean=(a:number,b:number,min:number)=>Math.abs(a-b)>=min?(a>b?"team1":"team2") as "team1"|"team2":null;
  const name=(s:"team1"|"team2")=>s==="team1"?x.team1Name:x.team2Name;
  if(p1.weightedWinRate!==null&&p2.weightedWinRate!==null){
    const s=lean(p1.weightedWinRate,p2.weightedWinRate,.06);
    if(s)A.push({side:s,factor:"form",text:name(s)+" tem melhor forma recente ponderada pela data ("+
      Math.round(100*(s==="team1"?p1.weightedWinRate:p2.weightedWinRate))+"% vs "+
      Math.round(100*(s==="team1"?p2.weightedWinRate:p1.weightedWinRate))+"%)."});
  }
  if(p1.avgOpponentRank&&p2.avgOpponentRank&&p1.rankedOpponents>=3&&p2.rankedOpponents>=3){
    const s=lean(p2.avgOpponentRank,p1.avgOpponentRank,15);
    if(s)A.push({side:s,factor:"sos",text:name(s)+" enfrentou rivais mais fortes (ranking médio #"+
      (s==="team1"?p1.avgOpponentRank:p2.avgOpponentRank)+" vs #"+(s==="team1"?p2.avgOpponentRank:p1.avgOpponentRank)+")."});
  }
  if(p1.gamesVsTop30+p2.gamesVsTop30>=2){
    const s=lean(p1.winsVsTop30,p2.winsVsTop30,1);
    if(s)A.push({side:s,factor:"sos",text:name(s)+" tem mais vitórias contra o top 30 ("+
      (s==="team1"?p1.winsVsTop30+"/"+p1.gamesVsTop30:p2.winsVsTop30+"/"+p2.gamesVsTop30)+")."});
  }
  if(x.rank1&&x.rank2){
    const s=lean(x.rank2,x.rank1,10);
    if(s)A.push({side:s,factor:"ranking",text:name(s)+" está mais bem colocado no ranking Valve (#"+
      (s==="team1"?x.rank1:x.rank2)+" vs #"+(s==="team1"?x.rank2:x.rank1)+")."});
  }
  if(x.format&&p1[fmtKey].played>=4&&p2[fmtKey].played>=4){
    const r1=p1[fmtKey].wins/p1[fmtKey].played,r2=p2[fmtKey].wins/p2[fmtKey].played;
    const s=lean(r1,r2,.15);
    if(s)A.push({side:s,factor:"format",text:name(s)+" rende melhor em "+x.format+" ("+pct((s==="team1"?p1:p2)[fmtKey])+")."});
  }
  if(x.restHours1!==null&&x.restHours2!==null&&Math.min(x.restHours1,x.restHours2)<20&&Math.abs(x.restHours1-x.restHours2)>=12){
    const s=x.restHours1>x.restHours2?"team1":"team2";
    A.push({side:s,factor:"rest",text:name(s)+" chega com mais tempo desde a última série (calendário, não condição física)."});
  }
  const sides=new Set(A.map(a=>a.side));
  const conflicts=sides.size>1?["Os fatores apontam para lados diferentes: "+
    A.map(a=>a.factor+"→"+name(a.side)).join(", ")+"."]:[];
  return {version:COVERAGE_VERSION,coveragePct,team1:p1,team2:p2,factors:F,arguments:A,conflicts};
}
