import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {getPolymarketQuotesForFixtures,getPolymarketCs2Catalog} from "./polymarket/market-data.server";
import type {LocalFixture} from "./polymarket/market-data";
import {effectiveFixtureStatus,scheduleState} from "./schedule-board";

const UUID=/^[a-f0-9]{8}-[a-f0-9-]{27,36}$/i;
/**
 * Authenticated read-only market data. Browser never contacts a paid API,
 * carries an API key, places orders or sends a wallet transaction.
 * All visitors share process-local TTL caches for Gamma and CLOB requests.
 */
export const getPolymarketCs2Odds=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds?:string[]})=>{
    const ids=input?.matchIds??[];
    if(!Array.isArray(ids)||ids.length>80||ids.some(id=>
      typeof id!=="string"||!UUID.test(id)))
      throw new Error("Lista de partidas inválida.");
    return {matchIds:[...new Set(ids)]};
  })
  .handler(async({context,data})=>{
    // Display only (recording reads getPolymarketQuotesForFixtures directly, never this cache, R33): one Gamma/CLOB
    // read per id-set every 15 s serves every viewer (owner 2026-11-23: the match page waited ~2.5 s per visit).
    const {sharedCached}=await import("@/lib/shared-cache.server");
    const ids=[...data.matchIds].sort().join(",");
    return sharedCached(`pm-cs2-odds-v1:${ids||"board"}`,{ttlMs:15_000,staleMs:30_000,memoryOnly:data.matchIds.length>1},async()=>{
    const now=Date.now();
    let query=context.supabase.from("matches")
      .select("id,status,scheduled_at,fetched_at,live_updated_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .in("status",["upcoming","live","postponed"])
      .gte("scheduled_at",new Date(now-8*3600_000).toISOString())
      .lte("scheduled_at",new Date(now+4*86400_000).toISOString())
      .order("scheduled_at",{ascending:true})
      .limit(data.matchIds.length?80:300);
    if(data.matchIds.length)query=query.in("id",data.matchIds);
    const {data:matches,error}=await query;
    if(error)throw new Error("Não foi possível carregar os confrontos de CS2.");
    const fixtures:LocalFixture[]=(matches??[]).flatMap(m=>{
      const status=effectiveFixtureStatus(m,now);
      if(status)return [{id:m.id,status,scheduledAt:m.scheduled_at,format:m.format,
        team1Name:m.team1?.name??"",team2Name:m.team2?.name??""}];
      // Postponed with a time we can no longer vouch for: still linkable for
      // DISPLAY ("em verificação"), never a live claim, never a stake gate.
      if(scheduleState(m,now)==="verifying")return [{id:m.id,status:"upcoming" as const,
        verifying:true,scheduledAt:m.scheduled_at,format:m.format,
        team1Name:m.team1?.name??"",team2Name:m.team2?.name??""}];
      return [];
    });
    return getPolymarketQuotesForFixtures(fixtures,{withUnlinked:!data.matchIds.length});
    });
  });

/**
 * Official discovery-only schedule. Gamma shows many CS2 markets absent
 * from PandaScore. Do NOT imply that a listed event has executable odds
 * or that the three bots made a statistically validated pick.
 */
export const getPolymarketMarketCatalog=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async()=>getPolymarketCs2Catalog());

export type OddsPickRef={
  matchId:string;pickedTeamName:string|null;recordedAt:string;kind:string;
  evidenceLevel:number;probability1:number|null;outcome:string;
  referenceOdds:number|null;referenceOddsCapturedAt:string|null;
};
export type OddsFinishedRow={
  matchId:string;team1:string;team2:string;tournament:string|null;format:string|null;
  scheduledAt:string|null;score:string|null;winnerName:string|null;status:string;
  pick:OddsPickRef|null;
};
export type OddsPageContext={
  picks:Record<string,OddsPickRef>;
  fixtureInfo:Record<string,{tournament:string|null;scheduledAt:string|null;status:string}>;
  finished:OddsFinishedRow[];
};
/**
 * Registered pre-game picks (immutable ledger) and recent official results
 * for the Odds page. Reads only tables signed-in users already read (RLS).
 * The reference price shown is the one RECORDED before kickoff, never the
 * current market price.
 */
export const getOddsPageContext=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchIds:string[]})=>{
    const ids=input?.matchIds??[];
    if(!Array.isArray(ids)||ids.length>200||ids.some(id=>typeof id!=="string"||!UUID.test(id)))
      throw new Error("Lista de partidas inválida.");
    return {matchIds:[...new Set(ids)]};
  })
  .handler(async({context,data}):Promise<OddsPageContext>=>{
    const db=context.supabase as any;
    const now=Date.now();
    const [active,done]=await Promise.all([
      data.matchIds.length?db.from("matches")
        .select("id,status,scheduled_at,tournament:tournaments(name)").in("id",data.matchIds):{data:[],error:null},
      db.from("matches")
        .select("id,status,format,scheduled_at,team1_score,team2_score,winner_team_id,team1:teams!matches_team1_id_fkey(id,name),team2:teams!matches_team2_id_fkey(id,name),tournament:tournaments(name)")
        .in("status",["finished","cancelled"])
        .gte("scheduled_at",new Date(now-48*3600_000).toISOString())
        .lte("scheduled_at",new Date(now).toISOString())
        .order("scheduled_at",{ascending:false}).limit(60),
    ]);
    if(active.error||done.error)throw new Error("Não foi possível carregar partidas.");
    const finishedRows=(done.data??[]) as any[];
    const ids=[...new Set([...data.matchIds,...finishedRows.map(m=>m.id)])];
    const {data:ops,error}=ids.length?await db.from("pregame_opinions")
      .select("match_id,picked_team_id,recorded_at,kind,evidence_level,inputs,outcome,reference_odds,reference_odds_captured_at,team1_id,team2_id")
      .in("match_id",ids):{data:[],error:null};
    if(error)throw new Error("Não foi possível ler os palpites registrados.");
    const teamIds=[...new Set<string>((ops??[]).map((o:any)=>o.picked_team_id).filter(Boolean))];
    const {data:teams}=teamIds.length?await db.from("teams").select("id,name").in("id",teamIds):{data:[]};
    const name=new Map<string,string>((teams??[]).map((t:any)=>[t.id,t.name]));
    const picks:Record<string,OddsPickRef>={};
    for(const o of ops??[]){
      const p1=o.kind==="recorded_model"&&typeof o.inputs?.probability1==="number"&&
        Number.isFinite(o.inputs.probability1)?o.inputs.probability1:null;
      picks[o.match_id]={matchId:o.match_id,
        pickedTeamName:o.picked_team_id?name.get(o.picked_team_id)??null:null,
        recordedAt:o.recorded_at,kind:o.kind,evidenceLevel:Number(o.evidence_level)||0,
        // probability1 refers to team1 of the opinion; convert to the PICKED side.
        probability1:p1===null?null:(o.picked_team_id===o.team1_id?p1:o.picked_team_id===o.team2_id?1-p1:null),
        outcome:o.outcome,
        referenceOdds:o.reference_odds===null?null:Number(o.reference_odds),
        referenceOddsCapturedAt:o.reference_odds_captured_at};
    }
    const fixtureInfo:OddsPageContext["fixtureInfo"]={};
    for(const m of active.data??[])fixtureInfo[m.id]={tournament:m.tournament?.name??null,
      scheduledAt:m.scheduled_at,status:m.status};
    return {picks,fixtureInfo,finished:finishedRows.map(m=>({
      matchId:m.id,team1:m.team1?.name??"A definir",team2:m.team2?.name??"A definir",
      tournament:m.tournament?.name??null,format:m.format,scheduledAt:m.scheduled_at,status:m.status,
      score:m.status==="finished"&&Number.isInteger(m.team1_score)&&Number.isInteger(m.team2_score)?
        m.team1_score+" : "+m.team2_score:null,
      winnerName:m.winner_team_id?(m.winner_team_id===m.team1?.id?m.team1?.name:m.winner_team_id===m.team2?.id?m.team2?.name:null)??null:null,
      pick:picks[m.id]??null,
    }))};
  });
