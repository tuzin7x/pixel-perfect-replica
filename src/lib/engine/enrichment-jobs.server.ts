import {trainEnrichedModel,ENRICHED_MODEL_VERSION,
  type FaceitTeamEvidence,type AwpyTeamEvidence,
  type EnrichedTrainingReport} from "./enriched-learning";
import type {EloFixture} from "./elo";
import {researchFaceitById} from "../providers/faceit.server";
import {deriveFaceitRosterEvidence} from "./faceit-roster-evidence";
import {writeWithNewColumns} from "../provenance-write";

type Db=any;
const validNumber=(x:unknown):number|null=>{
  if(x===null||x===undefined||x==="")return null;
  const n=Number(x);
  return Number.isFinite(n)?n:null;
};
const missing=(e:any)=>["42P01","PGRST205"].includes(e?.code);
function faceitMetric(metrics:Array<{name:string;value:string}>,key:RegExp){
  const item=metrics.find(x=>key.test(x.name));
  return item?validNumber(item.value.replace("%","").replace(",",".")):null;
}
export function parseFaceitTeamMetrics(stats:Array<{name:string;value:string}>):
  {matchesPlayed:number|null;winRate:number|null}{
  const played=faceitMetric(stats,/^matches$/i);
  const rawRate=faceitMetric(stats,/^win rate\s*%?$/i);
  return {
    matchesPlayed:played!==null&&Number.isInteger(played)&&played>=0&&played<=100000?played:null,
    winRate:rawRate!==null&&rawRate>=0&&rawRate<=100?
      rawRate/100:null,
  };
}
export type FaceitSync={ready:boolean;scanned:number;stored:number;
  reason:string|null;failures:number};
/** Bounded authenticated snapshot collection from previously verified links.
 * NEVER links teams by nickname. It does not need odds or a public endpoint. */
export async function refreshFaceitEvidence(db:Db,now=Date.now()):Promise<FaceitSync>{
  if(!process.env.FACEIT_API_KEY)return {
    ready:false,scanned:0,stored:0,failures:0,
    reason:"FACEIT_API_KEY ainda não configurada no servidor.",
  };
  const {data:links,error:linkError}=await db.from("external_ids")
    .select("entity_type,entity_id,external_id")
    .eq("source_id","faceit").in("entity_type",["team","player"])
    .order("created_at",{ascending:true}).limit(800);
  if(linkError)throw new Error("Não foi possível consultar vínculos FACEIT.");
  if(!links?.length)return {ready:false,scanned:0,stored:0,failures:0,
    reason:"Nenhuma identidade FACEIT associada a uma equipe/jogador verificado."};
  const names=[
    {type:"team" as const,table:"faceit_team_snapshots",id:"team_id"},
    {type:"player" as const,table:"faceit_player_snapshots",id:"player_id"},
  ];
  const last=new Map<string,number>();
  for(const n of names){
    const {data,error}=await db.from(n.table)
      .select(n.id+",observed_at")
      .order("observed_at",{ascending:false}).limit(1500);
    if(error){
      if(missing(error))return {ready:false,scanned:0,stored:0,failures:0,
        reason:"Migração de snapshots FACEIT ainda não aplicada."};
      throw new Error("Falha ao verificar horário do último snapshot FACEIT.");
    }
    for(const r of data??[]){
      const k=n.type+":"+r[n.id];
      if(!last.has(k))last.set(k,Date.parse(r.observed_at));
    }
  }
  // Players of teams with a fixture in the next 48h first (their form is what
  // the match page shows), then everyone else; never-snapshotted links first.
  const soon=new Set<string>();
  try{
    const {data:fx}=await db.from("matches").select("team1_id,team2_id")
      .in("status",["upcoming","live"]).gte("scheduled_at",new Date(now-6*3600_000).toISOString())
      .lte("scheduled_at",new Date(now+48*3600_000).toISOString()).limit(500);
    const teams=[...new Set<string>((fx??[]).flatMap((m:any)=>[m.team1_id,m.team2_id]).filter(Boolean))];
    for(let i=0;i<teams.length;i+=200){
      const {data:rs}=await db.from("rosters").select("player_id").in("team_id",teams.slice(i,i+200)).is("left_at",null);
      for(const r of rs??[])soon.add(r.player_id);
      for(const t of teams.slice(i,i+200))soon.add(t);
    }
  }catch{ /* priority is best-effort */ }
  const ordered=[...links].sort((x:any,y:any)=>
    Number(soon.has(y.entity_id))-Number(soon.has(x.entity_id))||
    (last.get(x.entity_type+":"+x.entity_id)??0)-(last.get(y.entity_type+":"+y.entity_id)??0));
  let scanned=0,stored=0,failures=0;
  for(const link of ordered){
    if(stored+failures>=16)break; // Bound API calls per scheduled run.
    if(!["team","player"].includes(link.entity_type))continue;
    const k=link.entity_type+":"+link.entity_id;
    if(now-(last.get(k)??0)<6*3600_000)continue;
    scanned++;
    try{
      const result=await researchFaceitById(link.entity_type,link.external_id);
      if(!result){failures++;continue;}
      const at=new Date().toISOString();
      const fields=link.entity_type==="team"?
        parseFaceitTeamMetrics(result.statistics):null;
      const values=link.entity_type==="team"?{
        team_id:link.entity_id,faceit_team_id:link.external_id,
        observed_at:at,matches_played:fields!.matchesPlayed,
        win_rate:fields!.winRate,source_id:"faceit",source_url:result.sourceUrl,fetched_at:at,
        metrics:{lifetime:result.statistics},
      }:{
        player_id:link.entity_id,faceit_player_id:link.external_id,
        observed_at:at,elo:result.elo,skill_level:result.skillLevel,
        source_id:"faceit",source_url:result.sourceUrl,fetched_at:at,metrics:{lifetime:result.statistics,
          // Recent individual form (last 20 FACEIT matches); optional.
          recent20:await (async()=>{try{
            const {fetchFaceitRecentForm}=await import("@/lib/providers/faceit.server");
            return await fetchFaceitRecentForm(link.external_id);
          }catch{return null;}})()},
      };
      const table=link.entity_type==="team"?
        "faceit_team_snapshots":"faceit_player_snapshots";
      // source_id/fetched_at: migration 0150 (retried without them while it is pending).
      const {error}=await writeWithNewColumns([values],["source_id","fetched_at"],(rows)=>db.from(table).insert(rows));
      if(error)throw new Error("Falha ao salvar snapshot FACEIT.");
      last.set(k,Date.parse(at));stored++;
    }catch{failures++;}
  }
  return {ready:stored>0||failures===0,scanned,stored,failures,
    reason:failures?"Alguns snapshots FACEIT falharam; consulte a fonte e as credenciais.":null};
}
export type EnrichmentOutcome={
  ready:boolean;reason:string;faceitRows:number;awpyRows:number;
  report:EnrichedTrainingReport|null;
};
export async function evaluateEnrichedModel(db:Db,fixtures:EloFixture[]):
  Promise<EnrichmentOutcome>{
  const {data:faceitRaw,error:fError}=await db.from("faceit_team_snapshots")
    .select("team_id,observed_at,matches_played,win_rate")
    .order("observed_at",{ascending:false}).limit(3000);
  if(fError){
    if(missing(fError))return {ready:false,reason:"Migração 0007 ainda pendente.",
      faceitRows:0,awpyRows:0,report:null};
    throw new Error("Falha ao ler estatísticas históricas FACEIT.");
  }
  const {data:awpyRaw,error:aError}=await db.from("awpy_team_attestations")
    .select("team1_id,team2_id,team1_adr,team2_adr,team1_kast,team2_kast,attested_at,match:matches(scheduled_at)")
    .order("attested_at",{ascending:false}).limit(3000);
  if(aError){
    if(missing(aError))return {ready:false,reason:"Migração 0007 ainda pendente.",
      faceitRows:0,awpyRows:0,report:null};
    throw new Error("Falha ao ler attestados Awpy.");
  }
  // A limit is not evidence of full historical coverage.
  if((faceitRaw??[]).length===3000||(awpyRaw??[]).length===3000)
    return {ready:false,reason:"Snapshots atingiram limite de leitura; paginação necessária antes de treinar.",
      faceitRows:faceitRaw?.length??0,awpyRows:awpyRaw?.length??0,report:null};
  const [playerData,rosterData]=await Promise.all([
    db.from("faceit_player_snapshots")
      .select("player_id,observed_at,metrics")
      .order("observed_at",{ascending:false}).limit(3000),
    db.from("pandascore_roster_observations")
      .select("team_id,player_ids,observed_at")
      .order("observed_at",{ascending:false}).limit(3000),
  ]);
  if(playerData.error||rosterData.error)
    throw new Error("Falha ao consultar jogadores FACEIT e elencos PandaScore para o modelo.");
  if((playerData.data??[]).length>=3000||(rosterData.data??[]).length>=3000)
    return {ready:false,reason:"Amostras de jogadores/elencos excederam a janela segura; paginação necessária.",
      faceitRows:0,awpyRows:awpyRaw?.length??0,report:null};
  const rosterFeatures=deriveFaceitRosterEvidence(
    (rosterData.data??[]).flatMap((r:any)=>
      typeof r.team_id==="string"&&typeof r.observed_at==="string"&&
      Array.isArray(r.player_ids)?r.player_ids
        .filter((id:unknown):id is string=>typeof id==="string")
        .map((id:string)=>({
          teamId:r.team_id as string,playerId:id,
          observedAt:r.observed_at as string,sourceId:"pandascore",
          leftAt:null,
        })):[]),
    (playerData.data??[]).flatMap((r:any)=>
      typeof r.player_id==="string"&&typeof r.observed_at==="string"?[{
        playerId:r.player_id,observedAt:r.observed_at,
        metrics:Array.isArray(r.metrics?.lifetime)?
          r.metrics.lifetime.filter((x:any)=>
            typeof x?.name==="string"&&typeof x?.value==="string"):[],
      }]:[]),
  );
  const faceit:FaceitTeamEvidence[]=(faceitRaw??[]).flatMap((r:any)=>{
    const played=validNumber(r.matches_played),rate=validNumber(r.win_rate);
    return typeof r.team_id==="string"&&played!==null&&rate!==null?
      [{teamId:r.team_id,observedAt:r.observed_at,
        matchesPlayed:played,winRate:rate}]:[];
  });
  faceit.push(...rosterFeatures);
  const awpy:AwpyTeamEvidence[]=(awpyRaw??[]).flatMap((r:any)=>{
    const match=Array.isArray(r.match)?r.match[0]:r.match;
    const sourceMatchAt=match?.scheduled_at;
    const a=validNumber(r.team1_adr),b=validNumber(r.team2_adr);
    if(!sourceMatchAt||a===null||b===null)return [];
    return [
      {teamId:r.team1_id,observedAt:r.attested_at,sourceMatchAt,
        adr:a,kast:validNumber(r.team1_kast)},
      {teamId:r.team2_id,observedAt:r.attested_at,sourceMatchAt,
        adr:b,kast:validNumber(r.team2_kast)},
    ];
  });
  const report=trainEnrichedModel({fixtures,faceit,awpy});
  const today=new Date().toISOString().slice(0,10);
  const {error:auditError}=await db.from("enriched_model_audits").insert({
    version:report.version,evaluated_on:today,
    train_count:report.trainCount,holdout_count:report.holdoutCount,
    faceit_samples:report.faceitSamples,awpy_samples:report.awpySamples,
    model_brier:report.modelBrier,baseline_brier:report.eloBrier,
    improvement_lower95:report.improvementLower95,
    form_baseline_brier:report.formBaselineBrier,
    form_improvement_lower95:report.formImprovementLower95,
    distinct_teams:report.diverseTeamCount,
    eligible:report.eligible,reason:report.reason,
    params:{modelLogLoss:report.modelLogLoss,eloLogLoss:report.eloLogLoss,
      modelAccuracy:report.modelAccuracy,eloAccuracy:report.eloAccuracy,
      coefficients:report.eligible?report.coefficients:null,
      formBaselineBrier:report.formBaselineBrier,
      formBaselineLogLoss:report.formBaselineLogLoss,
      formBaselineAccuracy:report.formBaselineAccuracy,
      formImprovementLower95:report.formImprovementLower95,
      trainedThrough:report.trainedThrough,
      asOfRule:"snapshot_observed_before_T_minus_24h",
      embargoHours:24,sourceMatchVerification:"admin_attested",
      oddsUsed:false,
      faceitTeamSnapshots:(faceitRaw??[]).length,
      faceitRosterDerivedSnapshots:rosterFeatures.length,
      faceitPlayerSnapshots:(playerData.data??[]).length,
      verifiedPlayerCount:new Set((playerData.data??[]).map((x:any)=>x.player_id)).size},
  });
  if(auditError)throw new Error("Falha ao registrar auditoria imutável do modelo.");
  const {error:modelError}=await db.from("model_versions").upsert({
    id:ENRICHED_MODEL_VERSION,name:"CS2 Intelligence AI V2: FACEIT + Awpy",
    description:"Modelo supervisionado de evidências datadas e Elo; somente ativo após teste cronológico com melhora demonstrada.",
    params:{trainingCount:report.trainCount,holdoutCount:report.holdoutCount,
      modelBrier:report.modelBrier,baselineBrier:report.eloBrier,
      improvementLower95:report.improvementLower95,
      formBaselineBrier:report.formBaselineBrier,
      formImprovementLower95:report.formImprovementLower95,
      distinctTeams:report.diverseTeamCount,
      coefficients:report.coefficients,trainedThrough:report.trainedThrough,
      faceitSamples:report.faceitSamples,awpySamples:report.awpySamples,
      embargoHours:24,oddsUsed:false},
    status:report.eligible?"active":"draft",
  },{onConflict:"id"});
  if(modelError)throw new Error("Falha ao registrar versão enriquecida.");
  return {ready:true,reason:report.reason,
    faceitRows:faceit.length,awpyRows:awpy.length,report};
}
