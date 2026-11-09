import {lookupFaceitPlayerCandidate,lookupFaceitPlayerBySteam} from "../providers/faceit.server";
import {chooseFaceitBatch,takeUnlinkedFaceitPage} from "./ingestion-priority";
import {assessFaceitCandidate,autoLinkDecision,officialPandaSteamId,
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

/** Each scheduled call scans up to twelve PandaScore players. An official
 * SteamID64 match can be linked without nickname equivalence; otherwise
 * proposals remain unverified and cannot contaminate model training.
 */
export async function discoverFaceitPlayerCandidates(db:Db,opts:{
  regularLimit?:number;priorityLimit?:number;
}={}):Promise<FaceitDiscoverySummary>{
  const regularLimit=Math.max(1,Math.min(6,Math.trunc(opts.regularLimit??6)));
  const priorityLimit=Math.max(0,Math.min(6,Math.trunc(opts.priorityLimit??6)));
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
  // Query existing verified links once: already-linked players must NOT
  // consume FACEIT requests. PostgREST caps rows per response, so paginate.
  const linkedAll=new Set<string>();
  for(let page=0;page<10;page++){
    const {data,error}=await db.from("external_ids").select("entity_id")
      .eq("source_id","faceit").eq("entity_type","player")
      .order("entity_id",{ascending:true}).order("external_id",{ascending:true})
      .range(page*1000,page*1000+999);
    if(error)throw new Error("Falha ao consultar vínculos FACEIT já verificados.");
    for(const row of data??[])linkedAll.add(row.entity_id);
    if((data??[]).length<1000)break;
    if(page===9)throw new Error("Vínculos FACEIT excedem limite seguro de paginação.");
  }
  // Look ahead over already-linked rows; consume only the first six
  // UNLINKED players instead of wasting requests on verified accounts.
  const lookahead=Math.max(regularLimit,Math.min(96,regularLimit*12));
  const {data:players,error:pError}=await db.from("players")
    .select("id,nickname,country,source_url")
    .eq("source_id","pandascore").order("created_at",{ascending:true})
    .order("id",{ascending:true}).range(offset,offset+lookahead-1);
  if(pError)throw new Error("Falha ao consultar jogadores PandaScore.");
  const {selected:regularRows,consumed:regularConsumed}=
    takeUnlinkedFaceitPage((players??[]) as Row[],linkedAll,regularLimit);
  // Roster membership is sourced from PandaScore, not inferred by nickname.
  // The names below only prioritize ingestion, not identity verification.
  const {data:teams,error:tError}=await db.from("teams")
    .select("id").in("name",["FURIA","Spirit","Vitality","Natus Vincere"]);
  if(tError)throw new Error("Falha ao consultar equipes prioritárias FACEIT.");
  const {data:soon}=await db.from("matches").select("team1_id,team2_id").eq("status","upcoming")
    .lte("scheduled_at",new Date(Date.now()+7*86400_000).toISOString()).limit(400);
  const teamIds=[...new Set([...(teams??[]).map((t:any)=>t.id),
    ...(soon??[]).flatMap((m:any)=>[m.team1_id,m.team2_id]).filter(Boolean)])];
  let priorityPool:Row[]=[];
  if(teamIds.length){
    const playerIds:string[]=[];
    for(let i=0;i<teamIds.length;i+=100){
      const {data:rosters,error:rError}=await db.from("rosters")
        .select("player_id").in("team_id",teamIds.slice(i,i+100))
        .eq("source_id","pandascore").is("left_at",null).limit(1000);
      if(rError)throw new Error("Falha ao consultar elencos prioritários FACEIT.");
      playerIds.push(...(rosters??[]).map((x:any)=>x.player_id));
    }
    const uniq=[...new Set(playerIds)];
    for(let i=0;i<uniq.length;i+=100){
      const {data:priorities,error:priorityError}=await db.from("players")
        .select("id,nickname,country,source_url")
        .eq("source_id","pandascore").in("id",uniq.slice(i,i+100)).limit(1000);
      if(priorityError)throw new Error("Falha ao consultar titulares PandaScore.");
      priorityPool.push(...((priorities??[]) as Row[]));
    }
    priorityPool=priorityPool.filter(p=>!linkedAll.has(p.id));
    priorityPool.sort((x,y)=>x.id.localeCompare(y.id));
  }
  const prior=last&&typeof last==="object"&&Number.isInteger(last.nextPriorityOffset)?
    last.nextPriorityOffset:0;
  const {selected:rows,priority:priorityRows,offset:priorityOffset}=
    chooseFaceitBatch(priorityPool,regularRows,prior,priorityLimit);
  const ids=rows.map(p=>p.id);
  const [existing,candidateRecords]=await Promise.all([
    ids.length?db.from("external_ids").select("entity_id")
      .eq("source_id","faceit").eq("entity_type","player")
      .in("entity_id",ids):Promise.resolve({data:[],error:null}),
    ids.length?db.from("faceit_player_candidates").select("player_id")
      .in("player_id",ids).in("status",["pending","rejected"]):
      Promise.resolve({data:[],error:null}),
  ]);
  if(existing.error||candidateRecords.error)
    throw new Error("Falha ao verificar vínculos e candidatos existentes.");
  const linked=new Set((existing.data??[]).map((e:any)=>e.entity_id));
  const reviewed=new Set((candidateRecords.data??[]).map((e:any)=>e.player_id));
  let scanned=0,candidatesFound=0,automaticallyVerified=0;
  let alreadyLinked=0,failures=0,quotaBlocked=false;
  const reasons:Record<string,number>={};
  const note=(why:string)=>{reasons[why]=(reasons[why]??0)+1;};
  for(const p of rows){
    scanned++;
    if(linked.has(p.id)){alreadyLinked++;continue;}
    const sourceId=pandaId(p.source_url);
    if(!sourceId){note("missing_verified_pandascore_id");continue;}
    try{
      // First, try deterministic independent identifiers. FACEIT nickname
      // may be completely different from a player's competition nickname.
      // Pending or rejected nickname-only suggestions never override this proof.
      if(process.env.PANDASCORE_API_KEY&&
        process.env.PANDASCORE_BETTING_LICENSE_APPROVED==="true"){
        const response=await fetch("https://api.pandascore.co/players/"+
          encodeURIComponent(sourceId),{
          headers:{Authorization:"Bearer "+process.env.PANDASCORE_API_KEY,
            Accept:"application/json"},
          cache:"no-store",signal:AbortSignal.timeout(10_000),
        });
        if([401,403,429].includes(response.status)){
          quotaBlocked=true;
          failures++;
          note("pandascore_http_"+response.status);
          break;
        }
        if(response.ok){
          const officialSteam=officialPandaSteamId(
            await response.json(),sourceId,p.nickname);
          if(officialSteam){
            const faceitBySteam=await lookupFaceitPlayerBySteam(officialSteam);
            if(faceitBySteam){
              const {data:linkedNow,error:linkError}=await db.rpc(
                "link_faceit_by_official_steam",{
                  p_player_id:p.id,p_panda_external_id:sourceId,
                  p_faceit_id:faceitBySteam.id,
                  p_panda_steam:officialSteam,
                  p_faceit_steam:faceitBySteam.gamePlayerId,
                  p_panda_nickname:p.nickname,
                  p_faceit_nickname:faceitBySteam.nickname,
                  p_panda_country:p.country,
                  p_faceit_country:faceitBySteam.country,
                  p_faceit_url:faceitBySteam.sourceUrl,
                });
              if(linkError||linkedNow!==true)
                throw new Error("Falha ao vincular identidade Steam verificada.");
              automaticallyVerified++;
              note("official_steam_id_match");
              continue;
            }
            note("faceit_steam_not_found");
          }else note("no_official_steam_id_match");
        }else note("panda_profile_http_"+response.status);
      }
      // Unproven names remain unlinked. Skip re-querying a previously
      // reviewed nickname, but keep attempting future official Steam proof.
      if(reviewed.has(p.id)){note("already_reviewed_candidate");continue;}
      const faceit=await lookupFaceitPlayerCandidate(p.nickname);
      if(!faceit){note("faceit_not_found");continue;}
      const verdict=assessFaceitCandidate(p as PandaPlayerIdentity,faceit);
      if(!verdict.eligible){note(verdict.reason);continue;}
      // Owner-approved automatic link on strong multi-signal evidence.
      const auto=autoLinkDecision(p as PandaPlayerIdentity,faceit);
      if(auto.link){
        const {data:ok,error:autoErr}=await db.rpc("link_faceit_auto",{p_player_id:p.id,p_faceit_id:faceit.id,
          p_canonical_name:p.nickname,p_faceit_name:faceit.nickname,p_source_url:faceit.sourceUrl,p_evidence:auto.evidence});
        if(!autoErr&&ok===true){automaticallyVerified++;note("auto_strong_link");continue;}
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
  // Never skip an unverified identity on provider quota failure; otherwise
  // advance past both linked and unlinked players consumed from the window.
  const nextOffset=(offset+(quotaBlocked?0:regularConsumed))%count;
  const nextPriorityOffset=priorityPool.length?
    (priorityOffset+(quotaBlocked?Math.max(0,scanned-1):
      priorityRows.length))%priorityPool.length:0;
  const {error:logError}=await db.from("data_sync_logs").insert({
    source_id:"faceit",job_type:"candidate_discovery",
    started_at:checkedAt,finished_at:new Date().toISOString(),
    status:failures?"partial":"success",
    items_fetched:scanned,items_upserted:automaticallyVerified,
    error_message:failures?"Descoberta FACEIT parcial; confira as categorias.":null,
    details:{nextOffset,nextPriorityOffset,priorityPoolSize:priorityPool.length,
      candidatesFound,automaticallyVerified,alreadyLinked,
      totalPandaPlayers:count,linkedSkippedFromWindow:regularConsumed-regularRows.length,quotaBlocked,reasons},
  });
  if(logError)throw new Error("Falha ao registrar auditoria de candidatos FACEIT.");
  // The FACEIT source row showed "Aguardando configuração" while this job ran daily.
  const {faceitSourcePatch}=await import("./sync-observability");
  const {applySourcePatch}=await import("../data-source-status.server");
  await applySourcePatch(db,"faceit",faceitSourcePatch({scanned,failures,quotaBlocked,
    reason:failures?"Descoberta FACEIT parcial; confira as categorias.":null},new Date().toISOString()));
  return {scanned,candidatesFound,automaticallyVerified,alreadyLinked,
    failures,nextOffset,checkedAt,reason:failures?
      "Descoberta incompleta; consulte auditoria sem credenciais.":null};
}
