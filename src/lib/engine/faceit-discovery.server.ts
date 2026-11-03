import {lookupFaceitPlayerCandidate} from "../providers/faceit.server";
import {assessFaceitCandidate,matchingOfficialSteam,
  type PandaPlayerIdentity} from "./faceit-identity";

type Db=any;
export type FaceitDiscoverySummary={
  scanned:number;candidatesFound:number;automaticallyVerified:number;
  alreadyLinked:number;failures:number;nextOffset:number;
  checkedAt:string;reason:string|null;
};
type Row={id:string;nickname:string;country:string|null;source_url:string|null};
const pandaId=(url:string|null):string|null=>{
  const match=url?.match(/^https:\/\/api\.pandascore\.co\/players\/(\d{1,18})\/?$/);
  return match?.[1]??null;
};

/** Each 4-hour agent call handles <=6 players and <=6 supplemental source reads.
 * Uncorroborated names remain PENDING candidates and NEVER enter external_ids.
 */
export async function discoverFaceitPlayerCandidates(db:Db):Promise<FaceitDiscoverySummary>{
  const checkedAt=new Date().toISOString();
  const empty=(reason:string):FaceitDiscoverySummary=>({
    scanned:0,candidatesFound:0,automaticallyVerified:0,
    alreadyLinked:0,failures:0,nextOffset:0,checkedAt,reason,
  });
  if(!process.env.FACEIT_API_KEY)
    return empty("FACEIT_API_KEY ausente.");
  const [countResult,lastResult]=await Promise.all([
    db.from("players").select("id",{count:"exact",head:true})
      .eq("source_id","pandascore"),
    db.from("data_sync_logs").select("details")
      .eq("source_id","faceit").eq("job_type","candidate_discovery")
      .order("started_at",{ascending:false}).limit(1).maybeSingle(),
  ]);
  if(countResult.error||lastResult.error)
    throw new Error("Falha no checkpoint da descoberta FACEIT.");
  const count=countResult.count??0;
  if(!count)return empty("PandaScore ainda não importou jogadores.");
  const last=lastResult.data?.details;
  const prev=last&&typeof last==="object"&&Number.isInteger(last.nextOffset)?
    last.nextOffset:0;
  const offset=Math.max(0,Math.min(count-1,prev));
  const {data:players,error:pError}=await db.from("players")
    .select("id,nickname,country,source_url")
    .eq("source_id","pandascore").order("created_at",{ascending:true})
    .order("id",{ascending:true}).range(offset,offset+5);
  if(pError)throw new Error("Falha ao consultar jogadores PandaScore.");
  const rows=(players??[]) as Row[];
  const ids=rows.map(p=>p.id);
  const {data:existing,error:eError}=ids.length?
    await db.from("external_ids").select("entity_id")
      .eq("source_id","faceit").eq("entity_type","player")
      .in("entity_id",ids):
    {data:[],error:null};
  if(eError)throw new Error("Falha ao verificar vínculos já aprovados.");
  const linked=new Set((existing??[]).map((e:any)=>e.entity_id));
  let scanned=0,candidatesFound=0,automaticallyVerified=0;
  let alreadyLinked=0,failures=0,quotaBlocked=false;
  const reasons:Record<string,number>={};
  const note=(why:string)=>{reasons[why]=(reasons[why]??0)+1;};
  for(const p of rows){
    scanned++;
    if(linked.has(p.id)){alreadyLinked++;continue;}
    if(!pandaId(p.source_url)){note("missing_verified_pandascore_id");continue;}
    try{
      const faceit=await lookupFaceitPlayerCandidate(p.nickname);
      if(!faceit){note("faceit_not_found");continue;}
      const verdict=assessFaceitCandidate(p as PandaPlayerIdentity,faceit);
      if(!verdict.eligible){note(verdict.reason);continue;}
      const sourceId=pandaId(p.source_url);
      let officialSteam:string|null=null;
      if(sourceId&&process.env.PANDASCORE_API_KEY&&
        process.env.PANDASCORE_BETTING_LICENSE_APPROVED==="true"&&
        verdict.reason==="nickname_and_country_candidate"&&
        faceit.gamePlayerId){
        const response=await fetch("https://api.pandascore.co/players/"+
          encodeURIComponent(sourceId),{
          headers:{Authorization:"Bearer "+process.env.PANDASCORE_API_KEY,
            Accept:"application/json"},
          cache:"no-store",signal:AbortSignal.timeout(10_000),
        });
        if(response.ok){
          officialSteam=matchingOfficialSteam(await response.json(),
            sourceId,p.nickname,faceit);
          // PandaScore profiles on the current plan expose no SteamID64, so
          // a strong link is impossible; record why instead of guessing.
          if(!officialSteam)note("no_official_steam_id_match");
        }else note("panda_profile_http_"+response.status);
      }
      if(officialSteam&&sourceId){
        const {data:linkedNow,error:linkError}=await db.rpc(
          "link_faceit_by_official_steam",{
            p_player_id:p.id,p_panda_external_id:sourceId,
            p_faceit_id:faceit.id,
            p_panda_steam:officialSteam,p_faceit_steam:faceit.gamePlayerId,
            p_panda_nickname:p.nickname,p_faceit_nickname:faceit.nickname,
            p_panda_country:p.country,p_faceit_country:faceit.country,
            p_faceit_url:faceit.sourceUrl,
          });
        if(linkError||linkedNow!==true)
          throw new Error("Falha ao vincular identidade Steam verificada.");
        automaticallyVerified++;
        note("official_steam_id_match");
        continue;
      }
      const {error:saveError}=await db.from("faceit_player_candidates").upsert({
        player_id:p.id,faceit_player_id:faceit.id,
        pandascore_nickname:p.nickname,pandascore_url:p.source_url,
        faceit_nickname:faceit.nickname,
        pandascore_country:p.country,faceit_country:faceit.country,
        faceit_url:faceit.sourceUrl,reason:verdict.reason,
      },{onConflict:"player_id,faceit_player_id",ignoreDuplicates:true});
      if(saveError)throw new Error("Falha ao registrar candidato para revisão.");
      candidatesFound++;
      note(verdict.reason);
    }catch(error){
      failures++;
      const message=error instanceof Error?error.message:"";
      if(/Limite de chamadas FACEIT|FACEIT recusou a chave|A FACEIT recusou/i.test(message)){
        quotaBlocked=true;note("faceit_access_or_quota");break;
      }
      note(message.includes("registrar candidato")?"candidate_storage_error":
        message.includes("vincular identidade")?"verified_link_error":
        "provider_or_database_error");
    }
  }
  const nextOffset=(offset+(quotaBlocked?
    Math.max(0,scanned-1):rows.length))%count;
  const {error:logError}=await db.from("data_sync_logs").insert({
    source_id:"faceit",job_type:"candidate_discovery",
    started_at:checkedAt,finished_at:new Date().toISOString(),
    status:failures?"partial":"success",
    items_fetched:scanned,items_upserted:automaticallyVerified,
    error_message:failures?"Descoberta FACEIT parcial; confira as categorias.":null,
    details:{nextOffset,candidatesFound,automaticallyVerified,alreadyLinked,
      totalPandaPlayers:count,quotaBlocked,reasons},
  });
  if(logError)throw new Error("Falha ao registrar auditoria de candidatos FACEIT.");
  return {scanned,candidatesFound,automaticallyVerified,alreadyLinked,
    failures,nextOffset,checkedAt,reason:failures?
      "Descoberta incompleta; consulte auditoria sem credenciais.":null};
}
