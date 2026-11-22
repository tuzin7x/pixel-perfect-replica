import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/**
 * Authenticated pregame dossier. The historical sample is assembled from
 * already-imported 2026 results in the CS2 database, including matches which
 * finished minutes ago. NEVER call a paid match API for each page impression.
 * Returned output is small (one explanation per requested upcoming fixture).
 */
export const getPregameInsights=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds:string[];includeNews?:boolean})=>{
    const ids=input?.matchIds;
    if(!Array.isArray(ids)||ids.length>60||
      ids.some(id=>typeof id!=="string"||
        !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id))) {
      throw new Error("Lista de confrontos inválida.");
    }
    // `includeNews` is accepted for old clients and ignored: the news block has its
    // own request (`getMatchNews`, free Liquipedia source) and never bypasses the caches.
    return {matchIds:[...new Set(ids)],includeNews:false};
  })
  .handler(async({context,data}):Promise<InsightsResult>=>{
    const {computePregameInsights}=await import("@/lib/opinions/pregame-insights.server");
    // Shared short-lived cache: every signed-in user sees the same board, and the
    // dossier only reads signed-in-readable tables (admin-only plumbing is read
    // with the service role, identical for everyone), so one computation per
    // id-set per INSIGHT_CACHE_MS serves all viewers.
    const key=[...data.matchIds].sort().join(",");
    const hit=INSIGHT_CACHE.get(key);
    if(hit&&Date.now()-hit.at<INSIGHT_CACHE_MS)return hit.value;
    const pending=INSIGHT_INFLIGHT.get(key);
    if(pending)return pending;
    const run=(async()=>{
      // Second level shared by every worker isolate: per-fixture rows in
      // pregame_insight_cache (service role only, read after the caller is
      // authenticated). Only fixtures without a fresh row are computed
      // (performance review 2026-11-09: the Workers Cache API never hit here).
      const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
      const cached=await readInsightCache(supabaseAdmin,data.matchIds,Date.now());
      const missing=data.matchIds.filter(id=>!cached.rows.has(id));
      if(!missing.length)return mergeInsights(cached,null);
      const value=await computePregameInsights(context.supabase,{...data,matchIds:missing},undefined,{readTimeoutMs:DOSSIER_READ_TIMEOUT_MS});
      // The table write (upsert of up to 60 payloads: 414 ms mean, 5,4 s max
      // in pg_stat_statements) is off the response path: the Worker keeps it
      // alive with waitUntil (src/server.ts runs every request, server
      // functions included, inside runWithWorkerContext). Without a Worker
      // context (local dev) it is awaited as before. Best effort either way.
      const write=writeInsightCache(supabaseAdmin,missing,value);
      const waitUntil=await responseWaitUntil();
      if(waitUntil)waitUntil(write);else await write;
      return mergeInsights(cached,value);
    })().then(value=>{
      INSIGHT_CACHE.set(key,{at:Date.now(),value});
      if(INSIGHT_CACHE.size>200){const oldest=[...INSIGHT_CACHE].sort((a,b)=>a[1].at-b[1].at)[0];if(oldest)INSIGHT_CACHE.delete(oldest[0]);}
      return value;
    }).finally(()=>INSIGHT_INFLIGHT.delete(key));
    INSIGHT_INFLIGHT.set(key,run);
    return run;
  });

/**
 * News context of ONE fixture, apart from its dossier (performance review round 2,
 * 2026-11-09): the match page used to request the dossier with `includeNews`,
 * which bypassed both dossier caches and waited for the external search. The
 * page now takes the cached dossier and fills `teamNews`/`newsAlerts` when
 * this answer arrives. Same rule as the dossier: only fixtures that get a
 * pre-game reading (eligible or live, both teams known). News never feeds a
 * pick, a tier or a gate; it is display-only context.
 *
 * Source since 2026-11-10 (Analista Esportivo v1): the dated media entries that
 * Liquipedia tournament pages list next to a team icon (`liquipedia_media_links`,
 * filled by the map collector with zero new requests). The paid web search is
 * no longer called: this handler makes NO external request.
 */
export const getMatchNews=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchId:string})=>{
    if(typeof input?.matchId!=="string"||!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(input.matchId))
      throw new Error("Confronto inválido.");
    return {matchId:input.matchId};
  })
  .handler(async({context,data}):Promise<MatchNews|null>=>{
    const {data:m,error}=await context.supabase.from("matches")
      .select("id,status,scheduled_at,fetched_at,live_updated_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name,short_name),team2:teams!matches_team2_id_fkey(name,short_name)")
      .eq("id",data.matchId).in("status",["upcoming","live","postponed"]).maybeSingle();
    if(error)throw new Error("Falha ao identificar o confronto.");
    const {pregamePickEligible}=await import("@/lib/schedule-board");
    if(!m||(!pregamePickEligible(m as any,Date.now())&&m.status!=="live")||!m.team1_id||!m.team2_id)return null;
    const team1=(m as any).team1?.name??"",team2=(m as any).team2?.name??"";
    const kickoffMs=m.scheduled_at?Date.parse(m.scheduled_at):NaN;
    if(!team1||!team2||!Number.isFinite(kickoffMs))return null;
    // Identical for every viewer (service-role plumbing read after auth): one read
    // per fixture and kickoff per NEWS_CACHE_MS in this isolate. Failures are not kept.
    const key=[m.id,m.team1_id,m.team2_id,m.scheduled_at].join("|");
    const hit=NEWS_CACHE.get(key);
    if(hit&&Date.now()-hit.at<NEWS_CACHE_MS)return hit.value;
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {loadTeamNews}=await import("@/lib/team-news.server");
    const {dossierKeyOf}=await import("@/lib/dossier-memo.server");
    const teamNews=await loadTeamNews(supabaseAdmin,await dossierKeyOf(context.supabase),{
      team1Id:m.team1_id,team2Id:m.team2_id,team1Name:team1,team2Name:team2,
      team1Short:(m as any).team1?.short_name??null,team2Short:(m as any).team2?.short_name??null,kickoffMs});
    const {newsAlerts}=await import("@/lib/engine/news-alerts");
    const value:MatchNews={teamNews,newsAlerts:newsAlerts(teamNews.items.map(i=>({title:i.title,url:i.url})),team1,team2)};
    if(teamNews.status!=="error"){
      NEWS_CACHE.set(key,{at:Date.now(),value});
      if(NEWS_CACHE.size>300)NEWS_CACHE.delete(NEWS_CACHE.keys().next().value!);
    }
    return value;
  });
export type MatchNews={teamNews:import("@/lib/engine/team-news").TeamNews;
  newsAlerts:NonNullable<import("@/lib/engine/pregame").PregameInsight["newsAlerts"]>};
/** Match news freshness per isolate: the collector re-reads a page every 45 min at best. */
export const NEWS_CACHE_MS=5*60_000;
const NEWS_CACHE=new Map<string,{at:number;value:MatchNews}>();

/** Per-read abort timeout of the Painel dossier (DB incident 2026-11-09). Normal
 * reads take < 0,5 s; a read stuck behind a saturated pool fails this id-group
 * instead (the Painel keeps the other group and every pick already shown, and
 * a failed group is not cached). The pick recorder has no timeout. */
export const DOSSIER_READ_TIMEOUT_MS=6_000;

/** Dossier freshness, in memory and in pregame_insight_cache: the Painel's own
 * refetchInterval (180 s, performance review 2026-11-09). The news block is not part of it (`getMatchNews`). */
export const INSIGHT_CACHE_MS=180_000;

/** waitUntil of the current Worker request (ALS store, else the Nitro request). */
async function responseWaitUntil(){
  try{
    const {currentWaitUntil}=await import("@/lib/worker-context");
    let request:unknown;
    try{request=(await import("@tanstack/react-start/server")).getRequest();}catch{request=undefined;}
    return currentWaitUntil(request);
  }catch{return null;}
}
type InsightsResult=Awaited<ReturnType<typeof import("@/lib/opinions/pregame-insights.server").computePregameInsights>>;
const INSIGHT_CACHE=new Map<string,{at:number;value:InsightsResult}>();
const INSIGHT_INFLIGHT=new Map<string,Promise<InsightsResult>>();

/** Pure: JSON body of a dossier, or null when JSON would change it (non-finite numbers, Map/Set). */
export function cacheableJson(value:unknown):string|null{
  let ok=true;
  const body=JSON.stringify(value,(_k,v)=>{
    if(typeof v==="number"&&!Number.isFinite(v))ok=false;
    if(v instanceof Map||v instanceof Set)ok=false;
    return v;
  });
  return ok&&body!==undefined?body:null;
}
type CachedRows={rows:Map<string,{insight:unknown;historicGamesUsed:number}>;oldest:string|null};

/** Fresh (< INSIGHT_CACHE_MS) per-fixture rows; any failure means "nothing cached". */
async function readInsightCache(db:any,ids:string[],now:number):Promise<CachedRows>{
  const out:CachedRows={rows:new Map(),oldest:null};
  try{
    const {data}=await db.from("pregame_insight_cache").select("match_id,payload,computed_at")
      .in("match_id",ids).gt("computed_at",new Date(now-INSIGHT_CACHE_MS).toISOString());
    for(const r of data??[]){
      if(!r?.payload||typeof r.payload!=="object")continue;
      out.rows.set(r.match_id,{insight:r.payload.insight??null,historicGamesUsed:Number(r.payload.historicGamesUsed)||0});
      if(!out.oldest||r.computed_at<out.oldest)out.oldest=r.computed_at;
    }
  }catch{/* cache is best effort */}
  return out;
}

/** One row per computed fixture (also "no insight" ones, so they are not recomputed within INSIGHT_CACHE_MS). */
async function writeInsightCache(db:any,ids:string[],value:InsightsResult):Promise<void>{
  try{
    const insights=(value as any).insights??{};
    const rows=ids.flatMap(id=>{
      const body=cacheableJson({insight:insights[id]??null,historicGamesUsed:(value as any).historicGamesUsed??0});
      return body===null?[]:[{match_id:id,payload:JSON.parse(body),computed_at:new Date().toISOString()}];
    });
    if(rows.length)await db.from("pregame_insight_cache").upsert(rows,{onConflict:"match_id"});
  }catch{/* best effort */}
}

/** Pure: cached rows + freshly computed result -> the same shape computePregameInsights returns. */
export function mergeInsights(cached:CachedRows,computed:InsightsResult|null):InsightsResult{
  const insights:Record<string,unknown>={};
  for(const [id,r] of cached.rows)if(r.insight)insights[id]=r.insight;
  if(computed)Object.assign(insights,(computed as any).insights??{});
  const hist=Math.max(computed?(computed as any).historicGamesUsed??0:0,...[...cached.rows.values()].map(r=>r.historicGamesUsed));
  const updatedAt=[cached.oldest,computed?(computed as any).updatedAt:null].filter(Boolean).sort()[0]??new Date().toISOString();
  return {...(computed??{}),insights,updatedAt,historicGamesUsed:hist} as InsightsResult;
}
