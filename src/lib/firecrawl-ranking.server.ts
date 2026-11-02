import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Json } from "@/integrations/supabase/types";
import {
  RANKING_MONITOR_ID, jobType, kindFromRankingUrl,
  parseRankingSnapshot, rankingMovements, safelyReplacesPrevious,
  type RankingKind, type RankingSnapshot,
} from "@/lib/firecrawl-ranking";

const obj = (value:unknown):Record<string,unknown>|null =>
  value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : null;

export function verifyFirecrawlSignature(raw:string, header:string|null, secret:string|undefined):boolean {
  if (!secret || secret.length<16 || !header || !/^sha256=[a-f0-9]{64}$/i.test(header)) return false;
  const expected=createHmac("sha256",secret).update(raw,"utf8").digest();
  const received=Buffer.from(header.slice(7),"hex");
  return received.length===expected.length && timingSafeEqual(received,expected);
}

/**
 * Record that a Firecrawl delivery passed HMAC authentication.
 * It contains only event metadata, never HLTV page contents.
 * An authenticated webhook receipt is NOT a successful ranking import.
 */
export async function recordVerifiedFirecrawlWebhook(raw:string,event:Record<string,unknown>){
  const eventType=event.type;
  if(eventType!=="monitor.page"&&eventType!=="monitor.check.completed")return false;
  const declaredMonitor=typeof event.monitorId==="string"?event.monitorId:null;
  if(declaredMonitor && declaredMonitor!==(process.env["FIRECRAWL_RANKING_MONITOR_ID"]||RANKING_MONITOR_ID))
    return false;
  const digest=createHash("sha256").update("cs2-firecrawl-webhook:"+raw).digest();
  digest[6]=(digest[6]!&15)|64;
  digest[8]=(digest[8]!&63)|128;
  const hex=digest.subarray(0,16).toString("hex");
  const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),
    hex.slice(16,20),hex.slice(20)].join("-");
  const data=obj(event.data);
  const summary=obj(event.summary)??obj(data?.summary);
  const checkId=typeof event.id==="string"&&event.id.length<90?event.id:null;
  const count=(value:unknown)=>typeof value==="number"&&Number.isInteger(value)&&
    value>=0&&value<=10000?value:null;
  const details:Json={
    eventType,
    monitorId:declaredMonitor,
    checkId,
    verifiedSignature:true,
    pageEvents:Array.isArray(event.data)?event.data.length:null,
    pagesSame:count(summary?.same),
    pagesChanged:count(summary?.changed),
    pagesNew:count(summary?.new),
    pagesError:count(summary?.error),
  };
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {error}=await supabaseAdmin.from("data_sync_logs").upsert({
    id,source_id:"firecrawl",job_type:"ranking_webhook_receipt",
    status:"success",started_at:new Date().toISOString(),finished_at:new Date().toISOString(),
    items_fetched:0,items_upserted:0,error_message:null,details,
  },{onConflict:"id",ignoreDuplicates:true});
  if(error)throw new Error("Não foi possível registrar a autenticação do webhook.");
  // A signed monitor receipt proves transport/authentication, not permission
  // to reuse HLTV data and not a successful ranking import. Keep the source
  // connection status separate from its zero-import ranking snapshots.
  const {error:sourceError}=await supabaseAdmin.from("data_sources").update({
    status:"connected",
    enabled:true,
    last_sync_at:new Date().toISOString(),
    last_error:null,
  }).eq("id","firecrawl");
  if(sourceError)throw new Error("Não foi possível atualizar o status do webhook Firecrawl.");
  return true;
}

/** A technical switch, not proof of a legal agreement. Disabled by default. */
export function firecrawlRankingsAuthorized():boolean {
  return process.env["HLTV_RANKING_REUSE_APPROVED"]==="true";
}

function recordId(checkId:string,kind:RankingKind):string {
  const b=createHash("sha256").update("cs2-ranking:"+checkId+":"+kind).digest();
  b[6]=(b[6]!&15)|64;
  b[8]=(b[8]!&63)|128;
  const s=b.subarray(0,16).toString("hex");
  return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join("-");
}

export async function persistRankedPage(
  page:unknown, checkId:unknown, monitorId:unknown,
):Promise<"saved"|"skipped"|"duplicate"> {
  if (!firecrawlRankingsAuthorized()) return "skipped";
  if (monitorId !== (process.env["FIRECRAWL_RANKING_MONITOR_ID"] || RANKING_MONITOR_ID)) return "skipped";
  if (typeof checkId!=="string" || !/^[a-f0-9-]{32,40}$/i.test(checkId)) return "skipped";
  const p=obj(page);
  const kind=kindFromRankingUrl(p?.url);
  if (!p || !kind || !["new","changed"].includes(String(p.status))) return "skipped";
  if (p.error || p.isMeaningful===false && p.status==="changed" ||
      p.statusCode && p.statusCode!==200) return "skipped";
  const snapshot=parseRankingSnapshot(obj(p.snapshot)?.json,p.url);
  if (!snapshot) return "skipped";
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  const id=recordId(checkId,kind);
  const {data:oldId,error:knownError}=await db.from("data_sync_logs")
    .select("id").eq("id",id).maybeSingle();
  if (knownError) throw new Error("Falha ao verificar duplicações da Firecrawl.");
  if (oldId) return "duplicate";
  const {data:previousRows,error:previousError}=await db.from("data_sync_logs")
    .select("details").eq("source_id","firecrawl").eq("status","success")
    .eq("job_type",jobType[kind]).order("started_at",{ascending:false}).limit(1);
  if (previousError) throw new Error("Falha ao conferir o ranking anterior.");
  const previous=previousRows?.[0] ? parseStoredSnapshot(previousRows[0].details) : null;
  if (!safelyReplacesPrevious(snapshot,previous)) return "skipped";
  const changed=rankingMovements(snapshot,previous);
  const created=typeof p.createdAt==="string" && Number.isFinite(Date.parse(p.createdAt))
    && Date.parse(p.createdAt)<=Date.now()+3600_000 && Date.parse(p.createdAt)>Date.parse("2025-01-01")
    ?p.createdAt:new Date().toISOString();
  const details:Json = {
    checkId,monitorId,snapshot:JSON.parse(JSON.stringify(snapshot)) as Json,
    changes:changed.slice(0,80).map(c=>({
      name:c.name,position:c.position,previousPosition:c.previousPosition,
      positionChange:c.positionChange,points:c.points,pointsChange:c.pointsChange,newEntry:c.newEntry,
    })),
    validated:true,
  };
  const {error}=await db.from("data_sync_logs").insert({
    id,source_id:"firecrawl",job_type:jobType[kind],status:"success",
    started_at:created,finished_at:new Date().toISOString(),
    items_fetched:snapshot.teams.length,items_upserted:snapshot.teams.length,
    details,error_message:null,
  });
  if (error) {
    if (error.code==="23505") return "duplicate";
    throw new Error("Falha ao gravar ranking validado.");
  }
  await db.from("data_sources").update({
    status:"connected",enabled:true,last_sync_at:new Date().toISOString(),last_error:null,
  }).eq("id","firecrawl");
  return "saved";
}

export function parseStoredSnapshot(value:unknown):RankingSnapshot|null {
  const data=obj(value), snap=obj(data?.snapshot);
  if (!snap || (snap.kind!=="hltv_world" && snap.kind!=="valve_vrs")) return null;
  // Do not trust stored JSON with no provenance, even when loaded from our DB.
  return parseRankingSnapshot({
    ranking_category:snap.kind==="hltv_world"?"HLTV World":"Valve VRS",
    ranking_publication_date:snap.publicationDate,
    source_url:snap.sourceUrl,
    teams:Array.isArray(snap.teams)?snap.teams.map(t=>{
      const item=obj(t);
      return {
        team_name:item?.name,ranking_position:item?.position,
        ranking_points:item?.points,ranking_movement:item?.movement,
        roster_players:item?.roster,
      };
    }):[],
  },snap.sourceUrl);
}

export async function readMonitoredRankingFeed(){
  const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
  if (!firecrawlRankingsAuthorized()) return {enabled:false,rankings:[] as Array<{
    snapshot:RankingSnapshot;checkedAt:string;
    changes:ReturnType<typeof rankingMovements>;
    history:Array<{checkedAt:string;publicationDate:string|null;teamsCount:number}>;
  }>};
  const {data,error}=await db.from("data_sync_logs")
    .select("job_type,started_at,details").eq("source_id","firecrawl").eq("status","success")
    .in("job_type",[jobType.hltv_world,jobType.valve_vrs])
    .order("started_at",{ascending:false}).limit(80);
  if(error)throw new Error("Falha ao carregar rankings monitorados.");
  const rankings=[] as Array<{
    snapshot:RankingSnapshot;checkedAt:string;
    changes:ReturnType<typeof rankingMovements>;
    history:Array<{checkedAt:string;publicationDate:string|null;teamsCount:number}>;
  }>;
  for(const kind of ["hltv_world","valve_vrs"] as const) {
    const rows=(data??[]).filter(r=>r.job_type===jobType[kind])
      .map(r=>({snapshot:parseStoredSnapshot(r.details),checkedAt:r.started_at}))
      .filter((r):r is {snapshot:RankingSnapshot;checkedAt:string}=>r.snapshot!==null);
    if (!rows.length) continue;
    rankings.push({
      snapshot:rows[0]!.snapshot,checkedAt:rows[0]!.checkedAt,
      changes:rankingMovements(rows[0]!.snapshot,rows[1]?.snapshot??null).slice(0,70),
      history:rows.slice(0,20).map(r=>({
        checkedAt:r.checkedAt,publicationDate:r.snapshot.publicationDate,teamsCount:r.snapshot.teams.length,
      })),
    });
  }
  return {enabled:true,rankings};
}

/** No extra monitor run: read existing checks via Firecrawl's read-only API. */
export async function importExistingFirecrawlCheck(checkId:string){
  if (!firecrawlRankingsAuthorized())
    throw new Error("A importação HLTV está desativada até confirmar autorização de coleta e republicação.");
  const key=process.env["FIRECRAWL_API_KEY"];
  if (!key) throw new Error("Configure FIRECRAWL_API_KEY nos Secrets do servidor.");
  if(!/^[a-f0-9-]{32,40}$/i.test(checkId)) throw new Error("Check ID inválido.");
  const monitorId=process.env["FIRECRAWL_RANKING_MONITOR_ID"] || RANKING_MONITOR_ID;
  const url="https://api.firecrawl.dev/v2/monitor/"+monitorId+"/checks/"+checkId+"?limit=25";
  const response=await fetch(url,{
    headers:{Authorization:"Bearer "+key,Accept:"application/json"},
    cache:"no-store",signal:AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error("Não foi possível ler a verificação Firecrawl (HTTP "+response.status+").");
  const result=obj(await response.json());
  const data=obj(result?.data);
  if(!data||data.monitorId!==monitorId||!Array.isArray(data.pages))
    throw new Error("Formato de resposta da verificação incompatível.");
  let saved=0,skipped=0;
  for(const page of data.pages.slice(0,25)) {
    const outcome=await persistRankedPage(page,checkId,monitorId);
    if(outcome==="saved")saved++;
    else skipped++;
  }
  return {saved,skipped,pages:data.pages.length};
}
