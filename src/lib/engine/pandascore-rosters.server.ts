import {teamMatchKey} from "../providers/normalize";

type Db=any;
type RosterOutcome={
  attemptedTeams:number;teamsWithPlayers:number;playersAdded:number;
  rosterObservations:number;failures:number;reason:string|null;
};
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
/** Bounded ingestion of PandaScore's current declared rosters.
 * Records are NOT treated as confirmed match lineups, nor assumed to have
 * existed before their observation time. This prepares verified player IDs
 * to be researched separately on FACEIT.
 */
export async function seedPandascoreRosterIdentities(db:Db):Promise<RosterOutcome>{
  const token=process.env.PANDASCORE_API_KEY;
  if(!token||process.env.PANDASCORE_BETTING_LICENSE_APPROVED!=="true")
    return {attemptedTeams:0,teamsWithPlayers:0,playersAdded:0,
      rosterObservations:0,failures:0,reason:"PandaScore não autorizado para coleta de elencos."};
  const {data:games,error:gError}=await db.from("matches")
    .select("team1_id,team2_id").eq("status","upcoming")
    .order("scheduled_at",{ascending:true}).limit(250);
  if(gError)throw new Error("Falha ao listar equipes para identificação dos elencos.");
  const ids=[...new Set((games??[]).flatMap((m:any)=>
    [m.team1_id,m.team2_id]).filter((s:any)=>typeof s==="string"))];
  if(!ids.length)return {attemptedTeams:0,teamsWithPlayers:0,
    playersAdded:0,rosterObservations:0,failures:0,reason:"Sem confrontos futuros identificados."};
  const [teams,links,last]=await Promise.all([
    db.from("teams").select("id,name").in("id",ids),
    db.from("external_ids").select("entity_id,external_id")
      .eq("source_id","pandascore").eq("entity_type","team").in("entity_id",ids),
    db.from("data_sync_logs").select("details")
      .eq("source_id","pandascore").eq("job_type","roster_discovery")
      .order("started_at",{ascending:false}).limit(1).maybeSingle(),
  ]);
  if(teams.error||links.error||last.error)
    throw new Error("Falha ao carregar vínculos PandaScore dos times.");
  const byName=new Map<string,string>((teams.data??[]).map((x:any)=>[x.id,x.name]));
  const candidates=(links.data??[]).filter((x:any)=>byName.has(x.entity_id)&&
    /^\d{1,18}$/.test(x.external_id))
    .sort((a:any,b:any)=>a.entity_id.localeCompare(b.entity_id));
  if(!candidates.length)return {attemptedTeams:0,teamsWithPlayers:0,
    playersAdded:0,rosterObservations:0,failures:0,
    reason:"Equipes sem identificação PandaScore utilizável."};
  const d=last.data?.details&&typeof last.data.details==="object"?last.data.details:{};
  const prev=(d as {nextOffset?:unknown}).nextOffset;
  const index=typeof prev==="number"&&Number.isInteger(prev)&&prev>=0?prev:0;
  const slice=Array.from({length:Math.min(6,candidates.length)},(_,i)=>
    candidates[(index+i)%candidates.length]!);
  let attemptedTeams=0,teamsWithPlayers=0,playersAdded=0;
  let rosterObservations=0,failures=0;
  const timestamp=new Date().toISOString();
  for(const team of slice){
    attemptedTeams++;
    try{
      const response=await fetch("https://api.pandascore.co/csgo/teams/"+
        encodeURIComponent(team.external_id),{
        headers:{Authorization:"Bearer "+token,Accept:"application/json"},
        cache:"no-store",signal:AbortSignal.timeout(11_000),
      });
      if(response.status===401||response.status===403||response.status===429)
        throw new Error("PandaScore recusou credencial, licença ou limite.");
      if(!response.ok){failures++;continue;}
      const parsed=parsePandaRoster(await response.json(),byName.get(team.entity_id)!);
      if(!parsed.length)continue;
      teamsWithPlayers++;
      for(const player of parsed){
        const slug="pandascore-player-"+player.externalId;
        const sourceUrl="https://api.pandascore.co/csgo/players/"+
          encodeURIComponent(player.externalId);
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
          playersAdded++;
        }
        const {data:existing,error:rosterError}=await db.from("rosters")
          .select("id").eq("team_id",team.entity_id).eq("player_id",localId)
          .eq("source_id","pandascore").is("left_at",null).limit(1);
        if(rosterError)throw new Error("Falha ao verificar elenco existente.");
        if(!existing?.length){
          const {error:writeError}=await db.from("rosters").insert({
            team_id:team.entity_id,player_id:localId,confirmed:false,
            source_id:"pandascore",source_url:
              "https://api.pandascore.co/csgo/teams/"+team.external_id,
            fetched_at:timestamp,
          });
          if(writeError)throw new Error("Falha ao registrar observação de elenco.");
          rosterObservations++;
        }
      }
    }catch{failures++;}
  }
  const {error:logError}=await db.from("data_sync_logs").insert({
    source_id:"pandascore",job_type:"roster_discovery",
    started_at:timestamp,finished_at:new Date().toISOString(),
    status:failures?"partial":"success",
    items_fetched:attemptedTeams,items_upserted:playersAdded,
    error_message:failures?"Alguns elencos não puderam ser verificados.":null,
    details:{nextOffset:(index+slice.length)%candidates.length,
      totalCandidateTeams:candidates.length,teamsWithPlayers,rosterObservations},
  });
  if(logError)throw new Error("Falha ao registrar progresso dos elencos.");
  return {attemptedTeams,teamsWithPlayers,playersAdded,
    rosterObservations,failures,reason:failures?
      "Alguns times falharam; a próxima rodada continua do cursor salvo.":null};
}
