import type {TransparentAssessment} from "./transparent-assessment";
import type {MatchContext} from "./competitive-context";

/**
 * Auditable, deterministic pre-match dossier, without odds or AI-made numbers.
 * A "palpite" is a conditional evidence-weighted lean, NOT betting advice.
 * Match outcomes and rankings must be available prior to kickoff.
 */
export type PregameMatch = {
  id:string;
  status:string;
  scheduledAt:string|null;
  team1Id:string|null;
  team2Id:string|null;
  team1Name:string|null;
  team2Name:string|null;
  format:string|null;
};
export type HistoricResult = {
  id:string;
  team1Id:string|null;
  team2Id:string|null;
  team1Score:number|null;
  team2Score:number|null;
  scheduledAt:string|null;
  status:string;
  format?:string|null;
};
export type RankingRecord = {name:string;position:number;points:number};
export type RankedSnapshot = {publishedOn:string;sourceUrl:string;teams:RankingRecord[]};
export type ModelForecast = {
  team1Probability:number;
  sufficientData:boolean;
  modelName:string;
  recordedAt?:string|null;
};
export type FormSummary = {
  played:number;wins:number;losses:number;lastFive:Array<"W"|"L">;
  last30Days:{played:number;wins:number};
  last90Days:{played:number;wins:number};
  trend:"up"|"down"|"stable"|"insufficient";
};
export type RankedSummary = {position:number;points:number};
export type PregameInsight = {
  assessment?:TransparentAssessment;
  /** Immutable opinion actually saved before kickoff. Never recalculate at live scores. */
  frozenBotPick?: import("../frozen-bot-pick").FrozenBotPick | null;
  /** What the fixture's ledger row says (pick / abstention and its cause, never an abstention's side);
   * null = nothing recorded yet. Publication state only (audit Z3, `publication-state.ts`). */
  ledgerState?: import("../publication-state").LedgerState | null;
  isLiveAnalysis?:boolean;
  recordedPregameModel?:boolean;
  calendarContext?:MatchContext;
  coverage?:import("./evidence-coverage").CoverageMatrix;
  /** Dated news of the two teams (Liquipedia media entries; display only, filled by `getMatchNews`). */
  teamNews?:import("./team-news").TeamNews;
  /** Keyword alerts from the news titles (warnings with links; never change the pick). */
  newsAlerts?:import("./news-alerts").NewsAlert[];
  /** Pre-game red flags (display/audit only; frozen in `inputs.redFlags` with the pick). */
  redFlags?:import("./red-flags").RedFlagsReport|null;
  /** LAN / online of the event (null type = "não encontrado"). Context only. */
  venue?:{type:"offline"|"online"|"hybrid"|null;source:string;liquipediaTitle:string|null;
    /** When that source was read (PandaScore fixture read / Liquipedia page fetch). */
    observedAt?:string|null};
  /** Dates and per-team counts behind the displayed evidence ("Por que <time>?").
   * Every dossier fact shows a source and a date (Analista Esportivo v1): the
   * optional fields are absent only in dossiers cached before that change. */
  evidenceDates?:{formUntil:string;rosterObservedAt1:string|null;rosterObservedAt2:string|null;
    maps1:number|null;maps2:number|null;mapsLatest:string|null;agendaIncluded:boolean;
    /** Server clock when this dossier was computed (agenda read, checks with no observation). */
    computedAt?:string;
    /** `matches.fetched_at`: last PandaScore read of this fixture (stage, tier, LAN, kickoff). */
    fixtureReadAt?:string|null;
    /** Recorded model behind the displayed % (champion shadow row else the registered prediction). */
    modelVersion?:string|null;modelRecordedAt?:string|null};
  /** Stage/tier/format importance (descriptive context only). */
  matchImportance?:import("./match-importance").MatchImportance;
  type:"model"|"ranking"|"form"|"balanced"|"insufficient";
  pickTeamId:string|null;
  pickTeamName:string|null;
  title:string;
  reason:string;
  probability1:number|null;
  /** V6 tier-aware Elo team1 probability (24h embargo) for the two-model
   * "Alta confiança" consensus; only set next to a recorded fixed Elo K=24
   * (elo-series-v1 or elo-bo3-chronological-v1). */
  consensusP1?:number|null;
  /** Latest prospective ML forecast recorded before kickoff (display-only, own WinRate). */
  mlForecast?:import("./ml-pick").MlForecast|null;
  /** Source of the Elo number (policy p6, engine/champion-elo.ts): champion shadow row or registered prediction. */
  eloSource?:import("./champion-elo").EloSource|null;
  /** Calibrated ensemble (shadow) team1 probability recorded before kickoff; null when not recorded yet. */
  ensembleP1?:number|null;
  /** Set when the agreement gate removed an Elo-based pick. */
  agreementGate?:{removed:boolean;ensembleSide:number|null;reason:string|null}|null;
  /** Why no recorded Elo forecast is used (audit Z4, same value as the coverage factor): none recorded,
   * one that failed the pre-game check, or an invalid probability. Display only; null with a usable one. */
  modelGap?:"no_prediction"|"integrity_failed"|"invalid_probability"|null;
  confidenceLabel:string;
  evidence:string[];
  strengths:string[];
  risks:string[];
  form1:FormSummary;
  form2:FormSummary;
  h2h:{total:number;team1Wins:number;team2Wins:number};
  rank1:RankedSummary|null;
  rank2:RankedSummary|null;
  rankingDate:string|null;
  rankingSource:string|null;
};

const emptyForm=():FormSummary=>({
  played:0,wins:0,losses:0,lastFive:[],
  last30Days:{played:0,wins:0},last90Days:{played:0,wins:0},trend:"insufficient",
});
export function rankingKey(name:string):string {
  const key=name.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
  const aliases:Record<string,string>={
    themongolz:"mongolz",mongolz:"mongolz",
    navi:"natusvincere",natusvincere:"natusvincere",
    nip:"ninjasinpyjamas",ninjasinpyjamas:"ninjasinpyjamas",
    betboomteam:"betboom",betboom:"betboom",
    g2esports:"g2",g2:"g2",auroragaming:"aurora",
    teamliquid:"liquid",liquid:"liquid",saintsinners:"sinners",
    "100thieves":"100thieves",
  };
  return aliases[key]??key;
}

function recentResults(
  games:HistoricResult[],teamId:string|null,at:number,
):{form:FormSummary;games:HistoricResult[];weightedRate:number|null;recentEnough:boolean}{
  if(!teamId)return {form:emptyForm(),games:[],weightedRate:null,recentEnough:false};
  const filtered=games.filter(m=>
    m.status==="finished" &&
    m.team1Id!==null && m.team2Id!==null &&
    m.team1Id!==m.team2Id &&
    m.team1Score!==null && m.team2Score!==null &&
    m.team1Score!==m.team2Score &&
    Boolean(m.scheduledAt) && Number.isFinite(Date.parse(m.scheduledAt!)) &&
    Date.parse(m.scheduledAt!)<at &&
    (m.team1Id===teamId || m.team2Id===teamId)
  ).sort((a,b)=>Date.parse(b.scheduledAt!)-Date.parse(a.scheduledAt!));
  const won=(m:HistoricResult)=>
    m.team1Id===teamId ? m.team1Score!>m.team2Score! : m.team2Score!>m.team1Score!;
  const recent10=filtered.slice(0,10);
  const wins=recent10.filter(won).length;
  // A win yesterday should matter more for today's form than one from
  // January. This is a descriptive form index, NOT a win probability.
  const weighted=filtered.slice(0,20).reduce((acc,game)=>{
    const ageDays=Math.max(0,(at-Date.parse(game.scheduledAt!))/86400_000);
    const weight=Math.exp(-Math.LN2*ageDays/45); // 45-day half-life
    acc.total+=weight;
    if(won(game))acc.wins+=weight;
    return acc;
  },{wins:0,total:0});
  const weightedRate=weighted.total>0?weighted.wins/weighted.total:null;
  const recentEnough=filtered.length>0 &&
    at-Date.parse(filtered[0]!.scheduledAt!)<=120*86400_000;
  const window=(days:number)=>{
    const recent=filtered.filter(g=>Date.parse(g.scheduledAt!)>=at-days*86400_000);
    return {played:recent.length,wins:recent.filter(won).length};
  };
  const latest5=recent10.slice(0,5);
  const previous5=recent10.slice(5,10);
  const newestWins=latest5.filter(won).length;
  const olderWins=previous5.filter(won).length;
  const trend=previous5.length<5?"insufficient"
    :newestWins>olderWins?"up":newestWins<olderWins?"down":"stable";
  return {
    games:filtered,weightedRate,recentEnough,
    form:{
      played:recent10.length,wins,losses:recent10.length-wins,
      lastFive:latest5.map(m=>won(m)?"W":"L"),
      last30Days:window(30),last90Days:window(90),trend,
    },
  };
}
function empty(reason:string):PregameInsight {
  return {type:"insufficient",pickTeamId:null,pickTeamName:null,
    title:"Palpite ainda não disponível",reason,probability1:null,
    confidenceLabel:"Dados insuficientes",evidence:[],strengths:[],risks:[reason],form1:emptyForm(),form2:emptyForm(),
    h2h:{total:0,team1Wins:0,team2Wins:0},
    rank1:null,rank2:null,rankingDate:null,rankingSource:null,
  };
}
export function buildPregameInsight(args:{
  match:PregameMatch;
  history:HistoricResult[];
  ranking?:RankedSnapshot|null;
  model?:ModelForecast|null;
  now?:number;
}):PregameInsight {
  const {match,history,ranking,model}=args;
  const now=args.now??Date.now();
  const kick=match.scheduledAt?Date.parse(match.scheduledAt):NaN;
  if(match.status!=="upcoming"||!Number.isFinite(kick)||kick<=now)
    return empty("Pré-jogo disponível somente antes do horário marcado.");
  if(!match.team1Id||!match.team2Id||
    match.team1Id===match.team2Id||!match.team1Name||!match.team2Name)
    return empty("A fonte ainda não confirmou as duas equipes.");

  // Historical results cannot begin after either the scheduled kickoff or now.
  const cutoff=Math.min(kick,now);
  const first=recentResults(history,match.team1Id,cutoff);
  const second=recentResults(history,match.team2Id,cutoff);
  const headToHead=first.games.filter(m=>
    (m.team1Id===match.team1Id && m.team2Id===match.team2Id) ||
    (m.team1Id===match.team2Id && m.team2Id===match.team1Id)
  ).slice(0,12);
  const h2h={
    total:headToHead.length,
    team1Wins:headToHead.filter(m=>
      m.team1Id===match.team1Id?m.team1Score!>m.team2Score!:m.team2Score!>m.team1Score!
    ).length,
    team2Wins:0,
  };
  h2h.team2Wins=h2h.total-h2h.team1Wins;

  // Official standings are snapshots, not live forecasts.
  const published=ranking?.publishedOn?Date.parse(ranking.publishedOn+"T00:00:00Z"):NaN;
  const rankingUsable=Number.isFinite(published)&&published<=cutoff &&
    cutoff-published<=75*86400_000;
  const byName=rankingUsable?new Map(
    ranking!.teams.map(t=>[rankingKey(t.name),t])
  ):new Map<string,RankingRecord>();
  const r1=byName.get(rankingKey(match.team1Name));
  const r2=byName.get(rankingKey(match.team2Name));
  const validRank=(r:RankingRecord|undefined)=>
    r&&Number.isInteger(r.position)&&r.position>0&&
    Number.isFinite(r.points)&&r.points>=0;
  const rank1=validRank(r1)?{position:r1!.position,points:r1!.points}:null;
  const rank2=validRank(r2)?{position:r2!.position,points:r2!.points}:null;

  const evidence:string[]=[];
  const formLine=(name:string,f:FormSummary)=>
    f.played?name+": "+f.wins+"V/"+f.losses+"D nos últimos "+f.played+" jogos registrados."
      :name+": sem resultados recentes suficientes no banco.";
  evidence.push(formLine(match.team1Name,first.form));
  evidence.push(formLine(match.team2Name,second.form));
  if(first.weightedRate!==null&&second.weightedRate!==null)
    evidence.push("Índice de forma recente ponderado (não é probabilidade de vitória): "+
      match.team1Name+" "+(first.weightedRate*100).toFixed(0)+"/100; "+
      match.team2Name+" "+(second.weightedRate*100).toFixed(0)+"/100. "+
      "Resultados mais recentes recebem maior peso (meia-vida de 45 dias).");
  if(!first.recentEnough||!second.recentEnough)
    evidence.push("Uma das equipes não tem resultado recente confirmado nos últimos 120 dias: "+
      "o histórico antigo é contextual, mas não determina sozinho o palpite.");
  if(h2h.total)evidence.push(
    "Confrontos diretos registrados: "+h2h.team1Wins+"–"+h2h.team2Wins+
    " (últimos "+h2h.total+")."
  );
  // The edition is a civil date ("AAAA-MM-DD"): shown as dd/mm/aaaa, never zone-shifted.
  const edition=/^\d{4}-\d{2}-\d{2}$/.test(ranking?.publishedOn??"")
    ?ranking!.publishedOn.slice(8,10)+"/"+ranking!.publishedOn.slice(5,7)+"/"+ranking!.publishedOn.slice(0,4)
    :ranking?.publishedOn??"";
  if(rank1&&rank2)evidence.push(
    "Valve VRS (edição de "+edition+"): "+
    match.team1Name+" #"+rank1.position+" ("+rank1.points+" pts), "+
    match.team2Name+" #"+rank2.position+" ("+rank2.points+" pts)."
  );
  else if(ranking && !rankingUsable)evidence.push(
    "Ranking Valve disponível, mas anterior ou antigo demais para este jogo."
  );

  let type:PregameInsight["type"]="insufficient";
  let pick:1|2|null=null;
  let probability1:number|null=null;
  let reason="Ainda não existe base suficiente para escolher um lado com responsabilidade.";
  let confidenceLabel="Dados insuficientes";
  const validModel=Boolean(model?.sufficientData&&
    Number.isFinite(model?.team1Probability)&&model!.team1Probability>=0&&model!.team1Probability<=1&&
    (!model?.recordedAt||Number.isFinite(Date.parse(model.recordedAt))&&Date.parse(model.recordedAt)<kick));
  if(validModel) {
    probability1=model!.team1Probability;
    if(Math.abs(probability1-.5)>=.045) {
      pick=probability1>.5?1:2;
      type="model";
      confidenceLabel="Modelo com amostra mínima";
      reason="O "+model!.modelName+" indica uma vantagem estatística pré-jogo. "+
        "O percentual é uma estimativa, não certeza.";
    } else {
      type="balanced";
      reason="O modelo considera este confronto próximo de 50/50.";
      confidenceLabel="Confronto equilibrado";
    }
  } else {
    const rankGap=rank1&&rank2?Math.abs(rank1.position-rank2.position):0;
    const pointGap=rank1&&rank2?Math.abs(rank1.points-rank2.points):0;
    const rankingSide:1|2|null=rank1&&rank2 && rankGap>=12 && pointGap>=120
      ?rank1.position<rank2.position?1:2:null;
    const f1=first.form,f2=second.form;
    const bothForm=f1.played>=5&&f2.played>=5 &&
      first.recentEnough&&second.recentEnough &&
      first.weightedRate!==null&&second.weightedRate!==null;
    const rateDiff=bothForm?first.weightedRate!-second.weightedRate!:0;
    const formSide:1|2|null=bothForm&&Math.abs(rateDiff)>=.25
      ?rateDiff>0?1:2:null;

    if(rankingSide&&formSide&&rankingSide!==formSide){
      type="balanced";
      confidenceLabel="Sinais conflitantes";
      reason="A Valve favorece um lado, mas a forma recente registrada favorece o outro. "+
        "Melhor não forçar um palpite.";
    } else if(rankingSide){
      type="ranking";
      pick=rankingSide;
      confidenceLabel=formSide===rankingSide?"Dois indicadores concordam":"Leitura exploratória";
      reason="O ranking oficial Valve VRS apresenta vantagem relevante em pontos e posição"+
        (formSide===rankingSide?", reforçada pela forma recente.":".")+
        " Não há probabilidade calibrada disponível.";
    } else if(formSide) {
      type="form";
      pick=formSide;
      confidenceLabel="Amostra limitada";
      reason="Os resultados registrados (com maior peso aos jogos recentes) indicam melhor forma para um dos lados. "+
        "A amostra ainda é pequena e não substitui um modelo validado.";
    } else if((rank1&&rank2)||(f1.played>=3&&f2.played>=3)){
      type="balanced";
      confidenceLabel="Sem vantagem clara";
      reason="Os indicadores disponíveis não mostram diferença suficiente para um palpite fundamentado.";
    }
  }

  const strengths:string[]=[];
  const risks:string[]=[];
  if(pick!==null){
    const fav=pick===1?first.form:second.form;
    const rival=pick===1?second.form:first.form;
    const favName=pick===1?match.team1Name:match.team2Name;
    if(type==="model" && probability1!==null)
      strengths.push("O modelo pré-jogo indica "+
        (100*(pick===1?probability1:1-probability1)).toFixed(1).replace(".",",")+
        "% de vitória para "+favName+" com os dados históricos disponíveis.");
    if(rank1&&rank2 && ((pick===1&&rank1.position<rank2.position)||
        (pick===2&&rank2.position<rank1.position)))
      strengths.push("A posição oficial Valve VRS é superior no snapshot publicado: #"+
        (pick===1?rank1.position:rank2.position)+" contra #"+
        (pick===1?rank2.position:rank1.position)+".");
    if(fav.played>=5 && rival.played>=5 &&
       fav.wins/fav.played>rival.wins/rival.played)
      strengths.push("A forma recente é favorável: "+fav.wins+" vitórias em "+fav.played+
        " jogos contra "+rival.wins+" em "+rival.played+" do adversário.");
    if(fav.trend==="up")
      strengths.push("A equipe melhorou nos últimos cinco jogos em comparação aos cinco anteriores.");
    if(!strengths.length)
      strengths.push("O indicador disponível aponta vantagem, mas ainda existem poucos fatores independentes para confirmá-la.");
    if(rival.trend==="up")
      risks.push("O adversário melhorou sua sequência recente de resultados.");
    if(h2h.total && (pick===1?h2h.team2Wins:h2h.team1Wins)>
      (pick===1?h2h.team1Wins:h2h.team2Wins))
      risks.push("O retrospecto direto registrado favorece o adversário.");
    if(fav.played<5 || rival.played<5)
      risks.push("O histórico recente de uma ou ambas as equipes é pequeno; a conclusão pode mudar com novos resultados.");
    if(type!=="model")
      risks.push("Ainda não há uma probabilidade calibrada para este confronto. Ranking e forma não substituem um modelo validado.");
  } else {
    risks.push(type==="balanced"
      ?"Os sinais disponíveis são próximos ou contraditórios. Uma escolha exigiria suposições não verificadas."
      :"Não há dados suficientes para escolher um lado com consistência.");
  }
  if(!rank1||!rank2)
    risks.push("Sem comparação de ranking Valve válida para as duas equipes nesta data.");
  risks.push("Vetos, escalações confirmadas e condições do dia podem alterar a vantagem; não são presumidos quando não constam das fontes.");

  const pickTeamId=pick===1?match.team1Id:pick===2?match.team2Id:null;
  const pickTeamName=pick===1?match.team1Name:pick===2?match.team2Name:null;
  return {
    type,pickTeamId,pickTeamName,
    title:pickTeamName?"Palpite: "+pickTeamName
      :type==="balanced"?"Jogo equilibrado: sem favorito claro":"Sem palpite fundamentado",
    reason,probability1,confidenceLabel,evidence,strengths,risks,
    form1:first.form,form2:second.form,h2h,
    rank1,rank2,
    rankingDate:rankingUsable?ranking!.publishedOn:null,
    rankingSource:rankingUsable?ranking!.sourceUrl:null,
  };
}
