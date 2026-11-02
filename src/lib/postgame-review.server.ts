import {competitiveContext} from "./engine/competitive-context";
import type {EloFixture} from "./engine/elo";

/** Factual post-mortem: the outcome is known, but causal blame is NOT.
 * A team playing twice in one day cannot automatically be labelled tired.
 * The model learns from the newly settled result on its next scheduled run.
 */
export function explainSettledPick(input:{
  fixture:EloFixture;history:EloFixture[];pickedTeamId:string;
  team1Name:string;team2Name:string;probability:number;
  selectedMode:string;outcome:"won"|"lost"|"void";
  maps:Array<{map_id:string|null;confirmed:boolean;team1_score:number|null;team2_score:number|null}>;
}):{
  summary:string;observed:Record<string,unknown>;missingEvidence:string[];
}{
  const m=input.fixture;
  const actual=m.team1Score!==null&&m.team2Score!==null&&m.team1Score!==m.team2Score
    ?m.team1Score>m.team2Score?m.team1Id:m.team2Id:null;
  const winner=actual===m.team1Id?input.team1Name:
    actual===m.team2Id?input.team2Name:"não identificado";
  const predicted=input.pickedTeamId===m.team1Id?input.team1Name:input.team2Name;
  const ctx=competitiveContext(input.history,{
    id:m.id,team1Id:m.team1Id??"",team2Id:m.team2Id??"",
    scheduledAt:m.scheduledAt??"",
  });
  const maps=input.maps.filter(map=>map.confirmed&&map.map_id&&
    Number.isInteger(map.team1_score)&&Number.isInteger(map.team2_score));
  const summary=input.outcome==="lost"
    ?"O palpite pré-jogo em "+predicted+" não se confirmou. "+
      winner+" venceu a série "+m.team1Score+"–"+m.team2Score+
      ". Esse erro entra na avaliação cronológica do modelo, sem alterar o palpite original. "+
      "Agenda e confrontos anteriores são observações, não causas demonstradas da derrota."
    :input.outcome==="won"
    ?"O palpite pré-jogo em "+predicted+" acertou: "+
      winner+" venceu a série "+m.team1Score+"–"+m.team2Score+
      ". O resultado será incorporado à avaliação histórica depois do embargo temporal."
    :"A partida foi anulada ou os dados divergiram; nenhuma vitória/derrota foi atribuída.";
  return {
    summary,
    observed:{
      matchId:m.id,scheduledAt:m.scheduledAt,predictedTeamId:input.pickedTeamId,
      actualWinnerTeamId:actual,predictedProbability:input.probability,
      actualSeriesScore:m.team1Score!==null&&m.team2Score!==null
        ?[m.team1Score,m.team2Score]:null,
      calendarBeforeKickoff:ctx,
      confirmedMaps:maps.map(x=>({
        map:x.map_id,team1Score:x.team1_score,team2Score:x.team2_score,
      })),
      modelImprovement:"Novo resultado incluído no próximo treinamento e teste cronológico; nenhuma alteração retroativa da previsão.",
    },
    missingEvidence:[
      "Não há estatísticas individuais por jogador atribuídas inequivocamente a esta série.",
      "Veto de mapas, substituições, descanso real e problemas internos só podem ser avaliados com dados de fonte específica.",
      "Diferença entre previsão e resultado não prova, isoladamente, que algum fator causou a derrota.",
    ],
  };
}

/** Idempotent append-only reviews for already settled paper picks. */
export async function reviewSettledPicks(db:any):Promise<number>{
  const {data:picks,error}=await db.from("bot_picks")
    .select("id,match_id,mode,predicted_team_id,model_probability,outcome")
    .in("outcome",["won","lost"]).order("settled_at",{ascending:false}).limit(150);
  if(error)throw error;
  if(!picks?.length)return 0;
  const {data:existing,error:existingError}=await db.from("bot_pick_reviews")
    .select("pick_id").in("pick_id",picks.map((x:any)=>x.id));
  if(existingError)throw existingError;
  const known=new Set<string>((existing??[]).map((x:any)=>x.pick_id));
  const pending=picks.filter((x:any)=>!known.has(x.id));
  if(!pending.length)return 0;
  const ids=[...new Set<string>(pending.map((x:any)=>x.match_id))];
  const {data:matches,error:matchError}=await db.from("matches")
    .select("id,team1_id,team2_id,team1_score,team2_score,status,scheduled_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
    .in("id",ids);
  if(matchError)throw matchError;
  const names=new Map<string,any>((matches??[]).map((m:any)=>[m.id,m]));
  const {data:maps,error:mapsError}=await db.from("match_maps")
    .select("match_id,map_id,confirmed,team1_score,team2_score").in("match_id",ids);
  if(mapsError)throw mapsError;
  const mapsBy=new Map<string,any[]>();
  for(const map of maps??[])mapsBy.set(map.match_id,[...(mapsBy.get(map.match_id)??[]),map]);
  const earliest=(matches??[]).reduce((v:number,m:any)=>Math.min(v,Date.parse(m.scheduled_at)),Infinity);
  const {data:past,error:pastError}=await db.from("matches")
    .select("id,team1_id,team2_id,team1_score,team2_score,status,scheduled_at,format")
    .gte("scheduled_at",new Date(Math.max(0,earliest-31*86400_000)).toISOString())
    .lt("scheduled_at",new Date().toISOString())
    .order("scheduled_at",{ascending:false}).limit(1500);
  if(pastError)throw pastError;
  const historical:EloFixture[]=(past??[]).map((m:any)=>({
    id:m.id,team1Id:m.team1_id,team2Id:m.team2_id,
    team1Score:m.team1_score,team2Score:m.team2_score,
    scheduledAt:m.scheduled_at,status:m.status,format:m.format,
  }));
  let added=0;
  for(const p of pending){
    const m=names.get(p.match_id);
    if(!m||m.status!=="finished")continue;
    const review=explainSettledPick({
      fixture:{id:m.id,team1Id:m.team1_id,team2Id:m.team2_id,
        team1Score:m.team1_score,team2Score:m.team2_score,
        scheduledAt:m.scheduled_at,status:m.status,format:m.format},
      history:historical,pickedTeamId:p.predicted_team_id,
      team1Name:m.team1?.name??"Equipe A",team2Name:m.team2?.name??"Equipe B",
      probability:Number(p.model_probability),selectedMode:p.mode,
      outcome:p.outcome,maps:mapsBy.get(p.match_id)??[],
    });
    const {error:writeError}=await db.from("bot_pick_reviews").upsert({
      pick_id:p.id,match_id:m.id,summary:review.summary,
      observed:review.observed,missing_evidence:review.missingEvidence,
    },{onConflict:"pick_id",ignoreDuplicates:true});
    if(writeError)throw writeError;
    added++;
  }
  return added;
}
