import {teamMatchKey} from "../providers/normalize";
import {chooseRosterBatch} from "./ingestion-priority";
import {chooseFullRosterBatch,unambiguousProviderTeams} from "./full-roster-backfill";
import {writeWithNewColumns} from "../provenance-write";

type Db=any;
type RosterOutcome={
  attemptedTeams:number;teamsWithPlayers:number;playersAdded:number;
  rosterObservations:number;rosterSnapshots?:number;
  failures:number;reason:string|null;
  failureReasons:Record<string,number>;
};
/** PandaScore's documented single-team endpoint is /teams/{id}.
 * The /csgo/ prefix applies to CS2 matches, list and stats, but NOT here. */
export function pandaTeamUrl(externalId:string):string{
  if(!/^\d{1,18}$/.test(externalId))
    throw new Error("ID PandaScore inválido.");
  return "https://api.pandascore.co/teams/"+encodeURIComponent(externalId);
}
type Raw=Record<string,unknown>;
const obj=(x:unknown):Raw|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Raw:null;
const name=(x:unknown,max=100)=>
  typeof x==="string"&&x.trim().length>=2&&x.trim().length<=max?x.trim():null;
const id=(x:unknown)=>(typeof x==="string"||typeof x==="number")&&
  /^\d{1,18}$/.test(String(x))?String(x):null;
const word=(x:unknown)=>typeof x==="string"&&x.trim()?x.trim():null;
export type PandaRosterPlayer={
  externalId:string;nickname:string;realName:string|null;country:string|null;
};
export function parsePandaRoster(raw:unknown,expectedTeamName:string):PandaRosterPlayer[] {
  const team=obj(raw);
  const officialName=name(team?.name);
  // No automatic club merge by fuzzy names, even from an API response.
  if(!officialName||teamMatchKey(officialName)!==teamMatchKey(expectedTeamName))
    return [];
  const list=team?.players;
  if(!Array.isArray(list)||list.length>50)return [];
  const seen=new Set<string>();
  return list.flatMap(player=>{
    const p=obj(player);
    const externalId=id(p?.id),nickname=name(p?.name,65);
    if(!externalId||!nickname||seen.has(externalId))return [];
    seen.add(externalId);
    const first=word(p?.first_name),last=word(p?.last_name);
    const legal=first&&last?first+" "+last:null;
    const nationality=name(p?.nationality,3);
    return [{externalId,nickname,realName:legal,
      country:nationality&&/^[a-z]{2,3}$/i.test(nationality)?
        nationality.toUpperCase():null}];
  });
}

export type TeamRosterResult={hadPlayers:boolean;playersAdded:number;rosterObservations:number;
  snapshot:boolean;failure:string|null;note:string|null;blocked:boolean};

/** Fetches ONE PandaScore team (/teams/{id}), links its players and, for a
 * 5–10 player response, stores one immutable timestamped roster snapshot.
 * Shared by the rotating discovery, the full backfill and the kickoff job. */
export async function ingestPandaTeamRoster(db:Db,token:string,
  team:{entity_id:string;external_id:string},teamName:string,timestamp:string):Promise<TeamRosterResult>{
  const out:TeamRosterResult={hadPlayers:false,playersAdded:0,rosterObservations:0,snapshot:false,failure:null,note:null,blocked:false};
  try{
    const response=await fetch(pandaTeamUrl(team.external_id),{
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(11_000),
    });
    if(response.status===401||response.status===403||response.status===429){
      return {...out,failure:"pandascore_http_"+response.status,blocked:true};
    }
    if(!response.ok)return {...out,failure:"pandascore_http_"+response.status};
    return await ingestPandaTeamPayload(db,await response.json(),team,teamName,timestamp);
  }catch(error){
    const message=error instanceof Error?error.message:"";
    return {...out,failure:message.startsWith("Falha ao")?"local_database_error":
      error instanceof Error&&/timeout|abort/i.test(error.name+" "+message)?
      "provider_timeout":"provider_or_parser_error"};
  }
}

/** Process one already-fetched PandaScore team object (from /teams/{id} or the
 * /csgo/teams?filter[id]= list): same identity rules, roster rows and snapshot. */
export async function ingestPandaTeamPayload(db:Db,payload:unknown,
  team:{entity_id:string;external_id:string},teamName:string,timestamp:string):Promise<TeamRosterResult>{
  const out:TeamRosterResult={hadPlayers:false,playersAdded:0,rosterObservations:0,snapshot:false,failure:null,note:null,blocked:false};
  try{
    const parsed=parsePandaRoster(payload,teamName);
    if(!parsed.length)return {...out,note:"no_matching_team_or_players"};
    out.hadPlayers=true;
    const observedPlayerIds=new Set<string>();
    for(const player of parsed){
      const slug="pandascore-player-"+player.externalId;
      const sourceUrl="https://api.pandascore.co/players/"+encodeURIComponent(player.externalId);
      const {data:known,error:knownError}=await db.from("external_ids")
        .select("entity_id").eq("source_id","pandascore")
        .eq("entity_type","player").eq("external_id",player.externalId).maybeSingle();
      if(knownError)throw new Error("Falha ao conferir ID de jogador PandaScore.");
      let localId=known?.entity_id;
      if(!localId){
        const {data:stored,error:insertError}=await db.from("players").upsert({
          slug,nickname:player.nickname,real_name:player.realName,
          country:player.country,source_id:"pandascore",
          source_url:sourceUrl,fetched_at:timestamp,
        },{onConflict:"slug"}).select("id").single();
        if(insertError||!stored?.id)throw new Error("Falha ao importar jogador PandaScore.");
        localId=stored.id;
        const {error:linkError}=await db.from("external_ids").upsert({
          source_id:"pandascore",entity_type:"player",
          external_id:player.externalId,entity_id:localId,
        },{onConflict:"source_id,entity_type,external_id"});
        if(linkError)throw new Error("Falha ao registrar identidade PandaScore.");
        out.playersAdded++;
      }
      observedPlayerIds.add(localId);
      const {data:existing,error:rosterError}=await db.from("rosters")
        .select("id").eq("team_id",team.entity_id).eq("player_id",localId)
        .eq("source_id","pandascore").is("left_at",null).limit(1);
      if(rosterError)throw new Error("Falha ao verificar elenco existente.");
      if(!existing?.length){
        const {error:writeError}=await db.from("rosters").insert({
          team_id:team.entity_id,player_id:localId,confirmed:false,
          source_id:"pandascore",source_url:pandaTeamUrl(team.external_id),
          fetched_at:timestamp,
        });
        if(writeError)throw new Error("Falha ao registrar observação de elenco.");
        out.rosterObservations++;
      }
    }
    // Current PandaScore team roster, not confirmed match starters.
    // A 4-person or partial response does not qualify as a five-player roster.
    if(observedPlayerIds.size>=5&&observedPlayerIds.size<=10){
      // source_id/fetched_at: migration 0150 (retried without them while it is pending).
      const {error:snapshotError}=await writeWithNewColumns([{team_id:team.entity_id,pandascore_team_id:team.external_id,
          observed_at:timestamp,player_ids:[...observedPlayerIds],
          source_id:"pandascore",source_url:pandaTeamUrl(team.external_id),fetched_at:timestamp}],
        ["source_id","fetched_at"],(rows)=>db.from("pandascore_roster_observations").insert(rows));
      if(snapshotError)throw new Error("Falha ao salvar snapshot de elenco verificável.");
      out.snapshot=true;
    }
    return out;
  }catch(error){
    const message=error instanceof Error?error.message:"";
    return {...out,failure:message.startsWith("Falha ao")?"local_database_error":
      error instanceof Error&&/timeout|abort/i.test(error.name+" "+message)?
      "provider_timeout":"provider_or_parser_error"};
  }
}

/** Bounded ingestion of PandaScore's current declared rosters.
 * Records are NOT treated as confirmed match lineups, nor assumed to have
 * existed before their observation time. This prepares verified player IDs
 * to be researched separately on FACEIT.
 */
export async function seedPandascoreRosterIdentities(db:Db,opts:{
  mode?:"active"|"full";
}={}):Promise<RosterOutcome>{
  const full=opts.mode==="full";
  const token=process.env.PANDASCORE_API_KEY;
  if(!token||process.env.PANDASCORE_BETTING_LICENSE_APPROVED!=="true")
    return {attemptedTeams:0,teamsWithPlayers:0,playersAdded:0,
      rosterObservations:0,failures:0,failureReasons:{},reason:"PandaScore não autorizado para coleta de elencos."};
  const {data:games,error:gError}=await db.from("matches")
    .select("team1_id,team2_id").eq("status","upcoming")
    .order("scheduled_at",{ascending:true}).limit(250);
  if(gError)throw new Error("Falha ao listar equipes para identificação dos elencos.");
  // Include top-tier teams missing from the current 250-fixture window.
  // This is an ingestion priority only: it never changes any prediction.
  const featuredNames=["FURIA","Spirit","Vitality","Natus Vincere"];
  const {data:featured,error:featuredError}=await db.from("teams")
    .select("id,name").in("name",featuredNames);
  if(featuredError)throw new Error("Falha ao consultar equipes prioritárias.");
  const ids=[...new Set([
    ...(games??[]).flatMap((m:any)=>[m.team1_id,m.team2_id]),
    ...(featured??[]).map((t:any)=>t.id),
  ].filter((v:unknown):v is string=>typeof v==="string"&&v.length>0))];
  if(!ids.length&&!full)return {attemptedTeams:0,teamsWithPlayers:0,
    playersAdded:0,rosterObservations:0,failures:0,failureReasons:{},reason:"Sem equipes identificadas para importação."};
  const [teams,links,last,activeRosters,completedSnapshots]=await Promise.all([
    full?db.from("teams").select("id,name").limit(2000):
      db.from("teams").select("id,name").in("id",ids),
    full?db.from("external_ids").select("entity_id,external_id")
      .eq("source_id","pandascore").eq("entity_type","team").limit(2000):
      db.from("external_ids").select("entity_id,external_id")
        .eq("source_id","pandascore").eq("entity_type","team").in("entity_id",ids),
    db.from("data_sync_logs").select("details")
      .eq("source_id","pandascore").eq("job_type",full?"roster_backfill":"roster_discovery")
      .order("started_at",{ascending:false}).limit(1).maybeSingle(),
    full?Promise.resolve({data:[],error:null}):
      db.from("rosters").select("team_id,player_id")
        .in("team_id",(featured??[]).map((t:any)=>t.id))
        .eq("source_id","pandascore").is("left_at",null).limit(300),
    full?db.from("pandascore_roster_observations")
      .select("team_id,player_ids,observed_at")
      .order("observed_at",{ascending:false}).limit(5000):
      Promise.resolve({data:[],error:null}),
  ]);
  if(teams.error||links.error||last.error||activeRosters.error||completedSnapshots.error)
    throw new Error("Falha ao carregar vínculos e snapshots PandaScore dos times.");
  if(full&&((teams.data??[]).length>=2000||(links.data??[]).length>=2000||
    (completedSnapshots.data??[]).length>=5000))
    throw new Error("Catálogo maior que o limite de leitura; paginação necessária antes de importar.");
  const byName=new Map<string,string>((teams.data??[]).map((x:any)=>[x.id,x.name]));
  type TeamLink={entity_id:string;external_id:string};
  const validTeamLinks=unambiguousProviderTeams(
    (links.data??[]) as TeamLink[]);
  const candidates:TeamLink[]=validTeamLinks.teams.filter(x=>
    byName.has(x.entity_id)).sort((a,b)=>
      a.entity_id.localeCompare(b.entity_id));
  if(!candidates.length)return {attemptedTeams:0,teamsWithPlayers:0,
    playersAdded:0,rosterObservations:0,failures:0,failureReasons:{},
    reason:"Equipes sem identificação PandaScore utilizável."};
  const d=last.data?.details&&typeof last.data.details==="object"?last.data.details:{};
  const prev=(d as {nextOffset?:unknown}).nextOffset;
  const featuredIds=new Set<string>((featured??[]).map((t:any)=>String(t.id)));
  const activeCounts=new Map<string,Set<string>>();
  for(const r of activeRosters.data??[]){
    const players=activeCounts.get(r.team_id)??new Set<string>();
    players.add(r.player_id);activeCounts.set(r.team_id,players);
  }
  // Prioritize verified PandaScore team IDs that have fewer than five linked
  // players. The remaining slots still rotate across ALL other teams.
  const featuredMissing=new Set<string>([...featuredIds].filter(teamId=>
    (activeCounts.get(teamId)?.size??0)<5));
  // A team is complete ONLY after an immutable five-player roster snapshot
  // was successfully persisted. Active player rows alone are not enough:
  // a failed snapshot insert must be retried on the next backfill.
  const completeSnapshotCounts=new Map<string,number>();
  const freshnessCutoff=Date.now()-14*86400_000;
  for(const r of completedSnapshots.data??[]){
    const ids=Array.isArray(r.player_ids)?r.player_ids:[];
    if(ids.length>=5&&ids.length<=10&&
      Date.parse(r.observed_at)>=freshnessCutoff)
      completeSnapshotCounts.set(r.team_id,ids.length);
  }
  const fullSelection=full?chooseFullRosterBatch(
    candidates,completeSnapshotCounts,
    new Set(ids),
    typeof (d as any).lastUrgentId==="string"?(d as any).lastUrgentId:"",
    typeof (d as any).lastGeneralId==="string"?(d as any).lastGeneralId:"",
  ):null;
  const regularSelection=full?null:chooseRosterBatch(
    candidates,featuredMissing,typeof prev==="number"?prev:0);
  const slice=fullSelection?.selected??regularSelection!.selected;
  const priority=regularSelection?.priority??fullSelection!.urgent;
  const rest=regularSelection?.rest??[];
  const index=regularSelection?.index??0;
  const rotating=regularSelection?.rotating??fullSelection!.general;
  if(!slice.length)return {attemptedTeams:0,teamsWithPlayers:0,
    playersAdded:0,rosterObservations:0,failures:0,failureReasons:{},
    reason:"Todos os elencos das equipes com identificação PandaScore já possuem pelo menos cinco jogadores."};
  let attemptedTeams=0,teamsWithPlayers=0,playersAdded=0;
  let rosterObservations=0,rosterSnapshots=0,failures=0;
  const failureReasons:Record<string,number>={};
  const note=(reason:string)=>{failureReasons[reason]=(failureReasons[reason]??0)+1;};
  let quotaBlocked=false;
  const timestamp=new Date().toISOString();
  for(const team of slice){
    attemptedTeams++;
    const r=await ingestPandaTeamRoster(db,token,team,byName.get(team.entity_id)!,timestamp);
    playersAdded+=r.playersAdded;rosterObservations+=r.rosterObservations;rosterSnapshots+=r.snapshot?1:0;
    if(r.hadPlayers)teamsWithPlayers++;
    if(r.failure){failures++;note(r.failure);}
    else if(r.note)note(r.note);
    if(r.blocked){quotaBlocked=true;break;} // Never burn additional provider calls on denied access/rate limit.
  }
  const {error:logError}=await db.from("data_sync_logs").insert({
    source_id:"pandascore",job_type:full?"roster_backfill":"roster_discovery",
    started_at:timestamp,finished_at:new Date().toISOString(),
    status:failures?"partial":"success",
    items_fetched:attemptedTeams,items_upserted:playersAdded,
    error_message:failures?"Alguns elencos não puderam ser verificados.":null,
    details:{...(full?{
        lastUrgentId:fullSelection!.urgent.filter(c=>slice.slice(0,
          quotaBlocked?attemptedTeams-1:attemptedTeams).some(x=>x.entity_id===c.entity_id))
          .at(-1)?.entity_id??(d as any).lastUrgentId??"",
        lastGeneralId:fullSelection!.general.filter(c=>slice.slice(0,
          quotaBlocked?attemptedTeams-1:attemptedTeams).some(x=>x.entity_id===c.entity_id))
          .at(-1)?.entity_id??(d as any).lastGeneralId??"",
        missingBefore:fullSelection!.missing,
        catalogTeams:fullSelection!.total,
      }:{
        nextOffset:rest.length?
          (index+(quotaBlocked?Math.max(0,attemptedTeams-1-priority.length):
            rotating.length))%rest.length:0,
      }),
      priorityTeamNames:(featured??[]).map((t:any)=>t.name),
      priorityAttempted:priority.map((c:any)=>byName.get(c.entity_id)),
      totalCandidateTeams:candidates.length,
      ambiguousTeamIds:validTeamLinks.conflictedIds,
      teamsWithPlayers,rosterObservations,
      rosterSnapshots,
      failureReasons,endpoint:"/teams/{id}",quotaBlocked},
  });
  if(logError)throw new Error("Falha ao registrar progresso dos elencos.");
  return {attemptedTeams,teamsWithPlayers,playersAdded,
    rosterObservations,rosterSnapshots,failures,failureReasons,reason:failures?
      quotaBlocked?"A PandaScore bloqueou as consultas; consulte código HTTP na auditoria.":
      "Alguns times falharam; veja failureReasons no log do agente.":
      teamsWithPlayers===0?"As equipes consultadas não tinham elencos verificáveis.":null};
}

/** Active scene only: teams with a fixture in the last 90 days (or upcoming)
 * that have no fresh five-player snapshot. Fetches up to 50 teams per
 * PandaScore list request (/csgo/teams?filter[id]=...), bounded by deadline. */
export async function importActiveRosters(db:Db,opts:{deadline:number;maxTeams?:number}){
  const token=process.env.PANDASCORE_API_KEY;
  if(!token||process.env.PANDASCORE_BETTING_LICENSE_APPROVED!=="true")
    return {attempted:0,teamsWithPlayers:0,playersAdded:0,snapshots:0,remaining:null,reason:"PandaScore não autorizado."};
  const since=new Date(Date.now()-90*86400_000).toISOString();
  const active=new Set<string>();
  for(let from=0;from<20_000;from+=1000){
    const {data,error}=await db.from("matches").select("team1_id,team2_id").gte("scheduled_at",since)
      .order("scheduled_at",{ascending:true}).range(from,from+999);
    if(error)throw new Error("Falha ao listar times ativos.");
    for(const m of data??[])for(const t of [m.team1_id,m.team2_id])if(t)active.add(t);
    if(!data||data.length<1000)break;
  }
  const fresh=new Set<string>();
  const {data:snaps}=await db.from("pandascore_roster_observations").select("team_id,observed_at,player_ids")
    .gte("observed_at",new Date(Date.now()-14*86400_000).toISOString()).limit(5000);
  for(const s of snaps??[])if(Array.isArray(s.player_ids)&&s.player_ids.length>=5)fresh.add(s.team_id);
  // Teams already tried in the last 3 days without players on PandaScore are skipped.
  const {data:tried}=await db.from("data_sync_logs").select("details").eq("job_type","active_roster_import")
    .gte("started_at",new Date(Date.now()-3*86400_000).toISOString()).limit(200);
  const empty=new Set<string>((tried??[]).flatMap((t:any)=>Array.isArray(t.details?.emptyTeamIds)?t.details.emptyTeamIds:[]));
  const todo=[...active].filter(t=>!fresh.has(t)&&!empty.has(t));
  const links:{entity_id:string;external_id:string}[]=[];
  for(let i=0;i<todo.length;i+=200){
    const {data}=await db.from("external_ids").select("entity_id,external_id").eq("source_id","pandascore").eq("entity_type","team").in("entity_id",todo.slice(i,i+200));
    links.push(...(data??[]).filter((l:any)=>/^\d{1,18}$/.test(l.external_id)));
  }
  const names=new Map<string,string>();
  for(let i=0;i<links.length;i+=200){
    const {data}=await db.from("teams").select("id,name").in("id",links.slice(i,i+200).map(l=>l.entity_id));
    for(const t of data??[])names.set(t.id,t.name);
  }
  const timestamp=new Date().toISOString();
  let attempted=0,teamsWithPlayers=0,playersAdded=0,snapshots=0;const emptyTeamIds:string[]=[];
  const max=Math.min(opts.maxTeams??200,links.length);
  for(let i=0;i<max&&Date.now()<opts.deadline-6_000;i+=50){
    const batch=links.slice(i,Math.min(i+50,max));
    const url="https://api.pandascore.co/csgo/teams?per_page=50&filter[id]="+batch.map(b=>b.external_id).join(",");
    const r=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(15_000)});
    if(r.status===401||r.status===403||r.status===429)break;
    if(!r.ok)continue;
    const list=await r.json();
    const byId=new Map<string,unknown>((Array.isArray(list)?list:[]).map((x:any)=>[String(x?.id),x]));
    for(const b of batch){
      if(Date.now()>=opts.deadline-2_000)break;
      attempted++;
      const res=await ingestPandaTeamPayload(db,byId.get(b.external_id)??null,b,names.get(b.entity_id)??"",timestamp);
      if(res.hadPlayers)teamsWithPlayers++;else emptyTeamIds.push(b.entity_id);
      playersAdded+=res.playersAdded;snapshots+=res.snapshot?1:0;
    }
  }
  const details={attempted,teamsWithPlayers,playersAdded,snapshots,remaining:Math.max(0,links.length-attempted),emptyTeamIds:emptyTeamIds.slice(0,400)};
  await db.from("data_sync_logs").insert({source_id:"pandascore",job_type:"active_roster_import",started_at:timestamp,
    finished_at:new Date().toISOString(),status:"success",items_fetched:attempted,items_upserted:playersAdded,details});
  return {...details,reason:null};
}
