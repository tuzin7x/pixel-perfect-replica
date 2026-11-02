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
};
export type RankingRecord = {name:string;position:number;points:number};
export type RankedSnapshot = {publishedOn:string;sourceUrl:string;teams:RankingRecord[]};
export type ModelForecast = {
  team1Probability:number;
  sufficientData:boolean;
  modelName:string;
  recordedAt?:string|null;
};
export type FormSummary = {played:number;wins:number;losses:number;lastFive:Array<"W"|"L">};
export type RankedSummary = {position:number;points:number};
export type PregameInsight = {
  type:"model"|"ranking"|"form"|"balanced"|"insufficient";
  pickTeamId:string|null;
  pickTeamName:string|null;
  title:string;
  reason:string;
  probability1:number|null;
  confidenceLabel:string;
  evidence:string[];
  form1:FormSummary;
  form2:FormSummary;
  h2h:{total:number;team1Wins:number;team2Wins:number};
  rank1:RankedSummary|null;
  rank2:RankedSummary|null;
  rankingDate:string|null;
  rankingSource:string|null;
};

const emptyForm=():FormSummary=>({played:0,wins:0,losses:0,lastFive:[]});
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
):{form:FormSummary;games:HistoricResult[]}{
  if(!teamId)return {form:emptyForm(),games:[]};
  const filtered=games.filter(m=>
    m.status==="finished" &&
    m.team1Id!==null && m.team2Id!==null &&
    m.team1Id!==m.team2Id &&
    m.team1Score!==null && m.team2Score!==null &&
    m.team1Score!==m.team2Score &&
    Boolean(m.scheduledAt) && Number.isFinite(Date.parse(m.scheduledAt!)) &&
    Date.parse(m.scheduledAt!)<at &&
    (m.team1Id===teamId || m.team2Id===teamId)
  ).sort((a,b)=>Date.parse(b.scheduledAt!)-Date.parse(a.scheduledAt!))
    .slice(0,10);
  const won=(m:HistoricResult)=>
    m.team1Id===teamId ? m.team1Score!>m.team2Score! : m.team2Score!>m.team1Score!;
  const wins=filtered.filter(won).length;
  return {
    games:filtered,
    form:{
      played:filtered.length,wins,losses:filtered.length-wins,
      lastFive:filtered.slice(0,5).map(m=>won(m)?"W":"L"),
    },
  };
}
function empty(reason:string):PregameInsight {
  return {type:"insufficient",pickTeamId:null,pickTeamName:null,
    title:"Palpite ainda não disponível",reason,probability1:null,
    confidenceLabel:"Dados insuficientes",evidence:[],form1:emptyForm(),form2:emptyForm(),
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
  );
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
  if(h2h.total)evidence.push(
    "Confrontos diretos registrados: "+h2h.team1Wins+"–"+h2h.team2Wins+
    " (últimos "+h2h.total+")."
  );
  if(rank1&&rank2)evidence.push(
    "Valve VRS ("+ranking!.publishedOn+"): "+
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
    const bothForm=f1.played>=5&&f2.played>=5;
    const rateDiff=bothForm?f1.wins/f1.played-f2.wins/f2.played:0;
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
      reason="Os resultados registrados indicam melhor forma recente para um dos lados. "+
        "A amostra ainda é pequena e não substitui um modelo validado.";
    } else if((rank1&&rank2)||(f1.played>=3&&f2.played>=3)){
      type="balanced";
      confidenceLabel="Sem vantagem clara";
      reason="Os indicadores disponíveis não mostram diferença suficiente para um palpite fundamentado.";
    }
  }

  const pickTeamId=pick===1?match.team1Id:pick===2?match.team2Id:null;
  const pickTeamName=pick===1?match.team1Name:pick===2?match.team2Name:null;
  return {
    type,pickTeamId,pickTeamName,
    title:pickTeamName?"Palpite: "+pickTeamName
      :type==="balanced"?"Jogo equilibrado: sem favorito claro":"Sem palpite fundamentado",
    reason,probability1,confidenceLabel,evidence,
    form1:first.form,form2:second.form,h2h,
    rank1,rank2,
    rankingDate:rankingUsable?ranking!.publishedOn:null,
    rankingSource:rankingUsable?ranking!.sourceUrl:null,
  };
}
