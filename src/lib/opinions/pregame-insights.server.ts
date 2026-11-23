import {buildPregameInsight,type HistoricResult,type PregameInsight,type RankedSnapshot} from "@/lib/engine/pregame";
import {teamIdChunks,verifiedPregameResults,historyBeforeKickoff,PREGAME_HISTORY_FROM} from "@/lib/engine/pregame-history";
import {SINGLE_MODEL} from "@/lib/engine/single-model";
import {effectiveFixtureStatus,pregamePickEligible,PREGAME_PICK_WINDOW_MS} from "@/lib/schedule-board";
import {assessPregame} from "@/lib/engine/transparent-assessment";
import {modelPassedHoldout} from "@/lib/engine/evidence-level";
import {prospectiveEloValidated} from "@/lib/engine/elo-prospective";
import {ODDSMAKER_BO3_VERSION,validateBo3Evidence} from "@/lib/engine/odds-maker-bo3";
import {verifiedRosterPairAt,type RosterObservation} from "@/lib/engine/verified-roster-evidence";
import {competitiveContext,withRecentAgenda,LOAD_WINDOW_MS,type AgendaRow} from "@/lib/engine/competitive-context";
import {redFlags,isRedFlagsReport,recheckFrozenRoster,seriesDurationMs} from "@/lib/engine/red-flags";
import {MAP_STATS_DAYS} from "@/lib/engine/map-stats";
import {teamKey} from "@/lib/team-key";
import {frozenBotPickFromOpinion} from "@/lib/frozen-bot-pick";
import {ledgerReading} from "@/lib/recorded-insights";
/** Recorded models that ARE the study's fixed Elo K=24 (consensus needs that exact first model). */
const CONSENSUS_ELO_VERSIONS=new Set(["elo-series-v1",ODDSMAKER_BO3_VERSION]);


import type {SupabaseClient} from "@supabase/supabase-js";
import type {Database} from "@/integrations/supabase/types";
type Db=SupabaseClient<Database>;
/** Shared pre-game analysis used by the Painel (as the signed-in viewer) and by
 * the cron recorder (service role). Same inputs -> same pick. */
export async function computePregameInsights(db:Db,data:{matchIds:string[];includeNews:boolean},nowArg?:number,
  opts:{readTimeoutMs?:number}={}){
  // Painel path: every caller-client read gets an abort timeout, so a saturated
  // database fails this group fast (the Painel keeps the other group and the
  // picks already shown) instead of holding a PostgREST connection. The
  // consensus history keeps the raw client: its failure would change a tier.
  const context={supabase:opts.readTimeoutMs?withReadTimeout(db,opts.readTimeoutMs):db};
    const now=nowArg??Date.now();
    const empty={insights:{} as Record<string,PregameInsight>,
      updatedAt:new Date(now).toISOString(),historicGamesUsed:0};
    if(!data.matchIds.length)return empty;
    const {data:upcoming,error:matchError}=await context.supabase.from("matches")
      .select("id,status,scheduled_at,fetched_at,live_updated_at,format,is_lan,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(tier,name),stage")
      .in("id",data.matchIds)
      .in("status",["upcoming","live","postponed"]);
    // Live matches can exceed the old 8-hour display window; their stored
    // pregame opinions remain visible until the provider closes the match.
    if(matchError)throw new Error("Falha ao identificar os próximos confrontos.");
    // The pick uses pre-kickoff evidence only, so status transitions
    // (rescheduled, awaiting the official start, stale check, live) never
    // erase it. Status only labels the card; it is not a gate on the pick.
    const fixtures=(upcoming??[]).flatMap(m=>{
      if((!pregamePickEligible(m,now)&&m.status!=="live")||
        !m.team1_id||!m.team2_id)return [];
      const status=effectiveFixtureStatus(m,now)??(m.status==="live"?"live":"upcoming");
      return [{...m,status}];
    });
    if(!fixtures.length)return empty;
    // Read the persisted T-24h pregame opinion. This is the original choice,
    // not a recalculation using live results, live odds or a current ranking.
    const frozenRows=new Map<string,any>();
    for(let i=0;i<fixtures.length;i+=40){
      const {data:stored,error:frozenError}=await context.supabase
        .from("pregame_opinions")
        .select("match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at,kind,basis,outcome,inputs")
        .in("match_id",fixtures.slice(i,i+40).map(m=>m.id));
      if(frozenError)throw new Error("Falha ao consultar opiniões pré-jogo congeladas.");
      for(const o of stored??[])frozenRows.set(o.match_id,o);
    }
    const teamIds=[...new Set(fixtures.flatMap(m=>
      [m.team1_id,m.team2_id].filter((id):id is string=>!!id)))];
    const teams=teamIdChunks(teamIds,8);
    const rawResults:HistoricResult[]=[];
    // Each chunk searches both match sides, not a capped global ranking list.
    // Limit only the number of old matches per eight teams. This is enough to
    // reconstruct last 10 form games and recent H2H without loading the whole
    // historical archive into every visitor's browser.
    for(let i=0;i<teams.length;i+=4){
      const results=await Promise.all(teams.slice(i,i+4).map(async ids=>{
        const joined=ids.join(",");
        const {data:history,error}=await context.supabase.from("matches")
          .select("id,status,format,team1_id,team2_id,team1_score,team2_score,scheduled_at")
          .eq("status","finished")
          .gte("scheduled_at",PREGAME_HISTORY_FROM)
          .lt("scheduled_at",new Date(now).toISOString())
          .or("team1_id.in.("+joined+"),team2_id.in.("+joined+")")
          .order("scheduled_at",{ascending:false})
          .limit(500);
        if(error)throw new Error("Falha ao consultar os resultados históricos confirmados.");
        return (history??[]).map(m=>({
          id:m.id,status:m.status,scheduledAt:m.scheduled_at,
          team1Id:m.team1_id,team2Id:m.team2_id,
          team1Score:m.team1_score,team2Score:m.team2_score,format:m.format,
        } satisfies HistoricResult));
      }));
      for(const group of results)rawResults.push(...group);
    }
    const history=verifiedPregameResults(rawResults,now);

    // Numeric models must have been recorded before the fixture. This read
    // does not run training or produce invented percentages.
    // A global 100-row LIMIT silently discarded older (but still upcoming)
    // fixtures when the number of recorded forecasts grew. Page by fixture
    // chunks instead. Never mix a missing prediction with a fabricated one.
    const models:Array<Pick<Database["public"]["Tables"]["predictions"]["Row"],
      "match_id"|"created_at"|"model_version_id"|"team1_win_prob"|"is_pre_match"|"data_quality"|"inputs_snapshot">>=[];
    const ids=fixtures.map(m=>m.id);
    const modelFields="match_id,created_at,model_version_id,team1_win_prob,is_pre_match,data_quality,inputs_snapshot";
    for(let i=0;i<ids.length;i+=40){
      for(let from=0;from<5000;from+=500){
        const {data,error}=await context.supabase.from("predictions")
          .select(modelFields)
          .in("match_id",ids.slice(i,i+40))
          .eq("is_pre_match",true)
          .order("created_at",{ascending:false})
          .order("match_id",{ascending:true})
          .range(from,from+499);
        if(error)throw new Error("Falha ao consultar os palpites registrados.");
        models.push(...(data??[]));
        if(!data||data.length<500)break;
        if(from===4500)throw new Error("Histórico de modelos maior que o limite auditável.");
      }
    }
    const {data:versions,error:versionsError}=await context.supabase
      .from("model_versions").select("id,status").eq("status","active");
    if(versionsError)throw new Error("Não foi possível conferir aprovação dos modelos.");
    const approved=new Set((versions??[]).map(m=>m.id));
    const byMatch=new Map<string,NonNullable<typeof models>[number]>();
    for(const saved of models??[])if(approved.has(saved.model_version_id)&&!byMatch.has(saved.match_id))
      byMatch.set(saved.match_id,saved);

    // Official dated Valve ranking is a second independent input. Failure
    // leaves historical form intact and should not block the prediction panel.
    let ranking:RankedSnapshot|null=null;
    try{
      const {latestValveRanking}=await import("@/lib/valve-ranking.server");
      const current=await latestValveRanking();
      ranking={publishedOn:current.publishedOn,
        sourceUrl:current.sourceUrl,
        teams:current.teams.map(t=>({name:t.name,position:t.position,points:t.points}))};
    }catch{ /* Historical results are sufficient for a qualitative analysis. */ }

    // Motor v2: opponent names -> dated Valve rank (strength of schedule),
    // roster sizes and source availability. Cheap batched reads only.
    const {buildCoverageMatrix}=await import("@/lib/engine/evidence-coverage");
    const {rankingKey}=await import("@/lib/engine/pregame");
    const rankByKey=new Map((ranking?.teams??[]).map(t=>[rankingKey(t.name),t.position]));
    const allTeamIds=[...new Set(history.flatMap(h=>[h.team1Id,h.team2Id]).filter((x):x is string=>!!x).concat(teamIds))];
    const teamRank=new Map<string,number|null>();
    // Names are memoised per isolate for 15 min (coverage rank only, perf incident 2026-11-09).
    const {dossierTeamNames,dossierMapRows,dossierKeyOf,dossierPlayerRows}=await import("@/lib/dossier-memo.server");
    for(const [id,name] of await dossierTeamNames(context.supabase,allTeamIds))
      teamRank.set(id,rankByKey.get(rankingKey(name))??null);
    const rankOf=(id:string)=>teamRank.get(id)??null;
    const rosterCount=new Map<string,number>();
    {
      const {data:roster}=await context.supabase.from("rosters").select("team_id,fetched_at")
        .in("team_id",teamIds).is("left_at",null).eq("is_standin",false);
      for(const r of roster??[]){
        rosterCount.set(r.team_id,(rosterCount.get(r.team_id)??0)+1);
      }
    }
    // player_statistics rows are admin/server-only (migration 0010_restrict_internal_reads); only the
    // aggregate row count feeds the coverage matrix, read with server access
    // so the Painel and the recorded opinion see the same evidence.
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const rosterSnapshots:RosterObservation[]=[];
    // Teams whose observation history was read in full (red flags say "unknown" otherwise).
    const rosterLoaded=new Set<string>();
    // Timestamped source observations are server-side and cannot be substituted
    // by an undated, mutable roster count. Fetch in bounded team chunks.
    for(let i=0;i<teamIds.length;i+=70){
      const {data:observations,error:observationError}=await supabaseAdmin
        .from("pandascore_roster_observations")
        .select("team_id,player_ids,observed_at")
        .in("team_id",teamIds.slice(i,i+70))
        .lte("observed_at",new Date(now).toISOString())
        .order("observed_at",{ascending:false}).limit(1000);
      if(observationError)throw new Error("Falha ao conferir observações oficiais dos elencos.");
      // If source history is truncated, fail closed on roster evidence.
      if((observations??[]).length>=1000)continue;
      rosterSnapshots.push(...(observations??[]));
      for(const id of teamIds.slice(i,i+70))rosterLoaded.add(id);
    }
    // Nicknames of the players in those observations (display only: "Escalação mudou" names who left/joined).
    const playerNames=new Map<string,string>();
    try{
      const ids=[...new Set(rosterSnapshots.flatMap(r=>Array.isArray(r.player_ids)?(r.player_ids as unknown[]).filter((v):v is string=>typeof v==="string"):[]))];
      for(let i=0;i<ids.length;i+=200){
        const {data}=await supabaseAdmin.from("players").select("id,nickname").in("id",ids.slice(i,i+200));
        for(const p of data??[])if(p.nickname)playerNames.set(p.id,p.nickname);
      }
    }catch{ /* names are optional: the flag falls back to counts */ }
    const playerName=(id:string)=>playerNames.get(id)??null;
    const kicks=fixtures.map(m=>Date.parse(m.scheduled_at??"")).filter(Number.isFinite);
    const minKick=Math.min(...kicks),maxKick=Math.max(...kicks);
    // Agenda (any status except cancelled) around the fixtures: the displayed
    // rest factor counts games SCHEDULED in the 24h before kickoff, the displayed
    // 48h load those of the 48h before it, and the red flags look for games
    // closer than a series lasts. A date leaks no result.
    const agenda:AgendaRow[]=[];let agendaLoaded=kicks.length>0;
    for(let i=0;i<teams.length&&agendaLoaded;i+=4){
      const pages=await Promise.all(teams.slice(i,i+4).map(async ids=>{
        const joined=ids.join(",");
        const {data:rows,error}=await context.supabase.from("matches")
          .select("id,status,format,team1_id,team2_id,scheduled_at")
          .neq("status","cancelled")
          .gte("scheduled_at",new Date(minKick-LOAD_WINDOW_MS).toISOString())
          .lte("scheduled_at",new Date(maxKick+seriesDurationMs("BO5")).toISOString())
          .or("team1_id.in.("+joined+"),team2_id.in.("+joined+")")
          .order("scheduled_at",{ascending:true}).limit(1000);
        if(error||(rows??[]).length>=1000)return null;
        return (rows??[]).map(r=>({id:r.id,status:r.status,format:r.format,team1Id:r.team1_id,team2Id:r.team2_id,scheduledAt:r.scheduled_at}));
      }));
      for(const pg of pages){if(!pg){agendaLoaded=false;break;}agenda.push(...pg);}
    }
    const agendaById=[...new Map(agenda.map(a=>[a.id,a])).values()];
    // Liquipedia maps per team up to kickoff (signed-in readable results, one
    // team identity via loadLiquipediaKeyOf). Failure = "não encontrado".
    // The window and the alias table are read once per isolate every ~12 min and
    // filtered here (dossier-memo.server.ts; display/coverage only, perf incident
    // 2026-11-09: this read ran with OFFSET pages on every dossier call).
    let mapRowsLp:{a:string;b:string;at:number}[]|null=null;
    if(kicks.length)try{
      const keyOf=await dossierKeyOf(context.supabase);
      mapRowsLp=await dossierMapRows(context.supabase,minKick-MAP_STATS_DAYS*86400_000,Math.min(now,maxKick),keyOf);
    }catch{mapRowsLp=null;}
    // LAN / online: PandaScore `is_lan` when set, else the Liquipedia infobox
    // `|type=` of the linked tournament page (admin-only plumbing, service role,
    // identical for every viewer). Missing = "não encontrado".
    const venueByTournament=new Map<string,{type:"offline"|"online"|"hybrid";title:string;readAt:string|null}>();
    try{
      const names=[...new Set(fixtures.filter(m=>m.is_lan==null).map(m=>(m as any).tournament?.name).filter((x):x is string=>!!x))];
      if(names.length){
        const adm:any=supabaseAdmin;
        const {data:rawLinks}=await adm.from("liquipedia_tournament_links").select("pandascore_name,liquipedia_title").in("pandascore_name",names.slice(0,200)).not("liquipedia_title","is",null);
        // A link written by an older rule that fails the current one (edition
        // number, e.g. "#13" -> "Series 2") is ignored: "não encontrado", never another event's venue.
        const {titleAncestors,venuePageOf,linkStillValid}=await import("@/lib/providers/liquipedia-tournaments");
        const links=((rawLinks??[]) as any[]).filter((l)=>linkStillValid(l.pandascore_name,l.liquipedia_title));
        const titles:string[]=[...new Set<string>(links.map((l:any)=>String(l.liquipedia_title)))];
        if(titles.length){
          // A linked subpage ("/Playoffs") has no infobox: fall back to its stored
          // parent page, else the nearest year-bearing ancestor title (venueTypeOf).
          const want=[...new Set(titles.flatMap(t=>[t,...titleAncestors(t)]))].slice(0,400);
          const cols="title,event_type,parent_title,last_fetched_at";
          const {data:pages,error}=await adm.from("liquipedia_map_pages").select(cols).in("title",want);
          if(!error){
            const byTitle=new Map<string,{event_type:string|null;parent_title:string|null;last_fetched_at:string|null}>((pages??[]).map((p:any)=>[p.title,p]));
            const parents=[...new Set([...byTitle.values()].map(p=>p.parent_title).filter((t):t is string=>!!t&&!byTitle.has(t)))];
            if(parents.length){
              const {data:more}=await adm.from("liquipedia_map_pages").select(cols).in("title",parents.slice(0,200));
              for(const p of more??[])byTitle.set(p.title,p);
            }
            for(const l of links){
              // The page that gave the type also gives the date shown next to it.
              const v=venuePageOf(l.liquipedia_title,byTitle);
              if(v)venueByTournament.set(l.pandascore_name,{type:v.type,title:l.liquipedia_title,
                readAt:byTitle.get(v.title)?.last_fetched_at??null});
            }
          }
        }
      }
    }catch{ /* venue stays "não encontrado" */ }
    // Exact count of an admin-only table, memoised 15 min (coverage text only).
    const playerRows=await dossierPlayerRows(supabaseAdmin);
    // Second, independent rating model for the "Alta confiança" consensus.
    // Any failure just disables consensus picks (never blocks the Painel).
    // p12 (one model): the V6 input is off, so its history read (up to 20 000 finished matches, 5 s cap,
    // inside the recording budget) is skipped instead of being read and thrown away (Caçador de Bugs 2026-11-17).
    const v6At=SINGLE_MODEL?null:await consensusProbabilities(db,fixtures,now).catch(()=>null);
    // p6: Elo-based picks use the evaluated champion's own number (shadow
    // elo-series-v1/k24 recorded before the pick), else the registered prediction.
    const championRows=await championShadowFor(fixtures).catch(()=>new Map<string,any>());
    const {championEloSource}=await import("@/lib/engine/champion-elo");
    const insights:Record<string,PregameInsight>={};
    for(const match of fixtures){
      const kickoff=match.scheduled_at?Date.parse(match.scheduled_at):NaN;
      if(!Number.isFinite(kickoff))continue;
      // Every live analysis uses PRE-kickoff evidence only, and excludes
      // results within 24 hours of the fixture to prevent result leakage.
      // A market quote may update in-play, but this baseline never does.
      // Frozen at kickoff: after the planned start nothing newer is used.
      const recorded=byMatch.get(match.id);
      const frozenAt=recorded?.created_at?Date.parse(recorded.created_at):NaN;
      // A saved model must not be corroborated by games/rosters discovered
      // after that model was frozen. This also protects live analysis.
      const baselineAt=Math.min(now,kickoff-1,
        Number.isFinite(frozenAt)&&frozenAt<kickoff?frozenAt:Infinity);
      const historyCutoff=Number.isFinite(frozenAt)&&frozenAt<kickoff
          ?baselineAt-24*3600_000:baselineAt;
      const historyAsOf=historyBeforeKickoff(history,kickoff,historyCutoff);
      const savedInput=(recorded?.inputs_snapshot&&
        typeof recorded.inputs_snapshot==="object"&&
        !Array.isArray(recorded.inputs_snapshot)
        ?recorded.inputs_snapshot:{}) as Record<string,unknown>;
      const originalKick=typeof savedInput["fixtureScheduledAt"]==="string"?
        Date.parse(savedInput["fixtureScheduledAt"]):NaN;
      const pregameIntegrity=Boolean(recorded?.is_pre_match&&
        Number.isFinite(originalKick)&&Number.isFinite(frozenAt)&&
        frozenAt<originalKick&&frozenAt<kickoff&&frozenAt<=now&&
        savedInput["team1Id"]===match.team1_id&&
        savedInput["team2Id"]===match.team2_id);
      const registered=pregameIntegrity&&recorded&&
        Number.isFinite(Number(recorded.team1_win_prob))&&
        Number(recorded.team1_win_prob)>0&&Number(recorded.team1_win_prob)<1
        ?{team1Probability:Number(recorded.team1_win_prob),sufficientData:true,
          modelName:recorded.model_version_id,recordedAt:recorded.created_at}
        :null;
      // Only the fixed Elo K=24 versions ARE the champion; side and thresholds
      // are unchanged, only the number's source (policy p6).
      const eloSource=registered&&CONSENSUS_ELO_VERSIONS.has(recorded?.model_version_id??"")
        ?championEloSource({p1:registered.team1Probability,version:registered.modelName,recordedAt:registered.recordedAt},
          championRows.get(match.id),kickoff,now)
        :null;
      const prediction=registered&&eloSource
        ?{...registered,team1Probability:eloSource.p1,recordedAt:eloSource.recordedAt}
        :registered;
      const insight=buildPregameInsight({
        match:{id:match.id,status:"upcoming",
          scheduledAt:match.scheduled_at,format:match.format,
          team1Id:match.team1_id,team2Id:match.team2_id,
          team1Name:match.team1?.name??null,team2Name:match.team2?.name??null},
        history:historyAsOf,ranking,model:prediction,now:baselineAt,
      });
      // Displayed rest/load: as-of results + the agenda of the 24h before kickoff.
      const calendarHistory=historyAsOf.map(h=>({
        id:h.id,team1Id:h.team1Id,team2Id:h.team2Id,
        scheduledAt:h.scheduledAt,team1Score:h.team1Score,team2Score:h.team2Score,
        status:h.status,
      }));
      const calendarFixture={
        id:match.id,team1Id:match.team1_id??"",team2Id:match.team2_id??"",
        scheduledAt:match.scheduled_at??"",
      };
      const calendar=competitiveContext(withRecentAgenda(calendarHistory,agendaLoaded?agendaById:[],kickoff),calendarFixture);
      // 48h load next to rest (the ensemble's load48h window): the 24h-embargoed
      // results miss the 24-48h band next to a recorded model, so the agenda of
      // the 48h before kickoff fills it (dates only, never a score). Display only.
      const load48=competitiveContext(withRecentAgenda(calendarHistory,agendaLoaded?agendaById:[],kickoff,LOAD_WINDOW_MS),calendarFixture);
      calendar.team1.last48h=load48.team1.last48h??0;
      calendar.team2.last48h=load48.team2.last48h??0;
      insight.calendarContext=calendar;
      insight.eloSource=eloSource;
      {
        const {matchImportance}=await import("@/lib/engine/match-importance");
        insight.matchImportance=matchImportance((match as any).stage??null,(match as any).tournament?.tier??null,match.format);
      }
      // Red flags (display/audit only, never change the pick): as of now, never after kickoff.
      // A recorded pick shows the flags frozen with it; a report frozen under an older rule has
      // only its roster check re-read with the current rule, as of the same moment.
      const frozenFlags=(frozenRows.get(match.id)?.inputs as any)?.redFlags;
      insight.redFlags=isRedFlagsReport(frozenFlags)?recheckFrozenRoster(frozenFlags,rosterSnapshots,id=>rosterLoaded.has(id),playerName):redFlags({
        matchId:match.id,team1Id:match.team1_id!,team2Id:match.team2_id!,kickoff,format:match.format,
        asOf:Math.min(now,kickoff-1),observations:rosterSnapshots,rosterLoaded:id=>rosterLoaded.has(id),
        schedule:agendaById,scheduleLoaded:agendaLoaded,importance:insight.matchImportance??null,
        importanceReadAt:match.fetched_at??null,playerName,
      });
      const latestObs=(teamId:string)=>rosterSnapshots.filter(r=>r.team_id===teamId&&Date.parse(r.observed_at)<=baselineAt)
        .map(r=>r.observed_at).sort().at(-1)??null;
      const mapsOf=(name:string|null|undefined)=>{
        if(!mapRowsLp||!name)return {n:null as number|null,latest:null as number|null};
        const k=teamKey(name),from=kickoff-MAP_STATS_DAYS*86400_000;
        const own=mapRowsLp.filter(r=>(r.a===k||r.b===k)&&r.at<baselineAt&&r.at>=from);
        return {n:own.length,latest:own.length?Math.max(...own.map(r=>r.at)):null};
      };
      const maps1=mapsOf(match.team1?.name),maps2=mapsOf(match.team2?.name);
      const lpVenue=venueByTournament.get((match as any).tournament?.name??"");
      insight.venue=match.is_lan!=null
        ?{type:match.is_lan?"offline":"online",source:"PandaScore",liquipediaTitle:null,observedAt:match.fetched_at??null}
        :lpVenue?{type:lpVenue.type,source:"Liquipedia · infobox do torneio (CC BY-SA 3.0)",liquipediaTitle:lpVenue.title,observedAt:lpVenue.readAt}
        :{type:null,source:"PandaScore / Liquipedia",liquipediaTitle:null,observedAt:null};
      const mapsLatest=[maps1.latest,maps2.latest].filter((x):x is number=>x!==null);
      // Recorded model behind the % (p6: the champion shadow row when it is the source).
      const modelRecord=prediction?{version:eloSource?.version??prediction.modelName,
        recordedAt:eloSource?.recordedAt??prediction.recordedAt??null}:null;
      insight.evidenceDates={
        formUntil:new Date(Math.min(historyCutoff,kickoff)).toISOString(),
        rosterObservedAt1:latestObs(match.team1_id!),rosterObservedAt2:latestObs(match.team2_id!),
        maps1:maps1.n,maps2:maps2.n,mapsLatest:mapsLatest.length?new Date(Math.max(...mapsLatest)).toISOString():null,
        agendaIncluded:agendaLoaded,
        computedAt:new Date(now).toISOString(),fixtureReadAt:match.fetched_at??null,
        modelVersion:modelRecord?.version??null,modelRecordedAt:modelRecord?.recordedAt??null,
      };
      // p12 (owner, 2026-11-15): one model; the V6 consensus input is off.
      insight.consensusP1=!SINGLE_MODEL&&prediction&&CONSENSUS_ELO_VERSIONS.has(recorded?.model_version_id??"")&&v6At
        ?v6At(baselineAt,match.id):null;
      const quality=(prediction&&recorded?.data_quality&&typeof recorded.data_quality==="object"
        ?recorded.data_quality:{}) as Record<string,unknown>;
      const enriched=recorded?.model_version_id==="cs2-enriched-evidence-v2";
      const oddsMaker=recorded?.model_version_id===ODDSMAKER_BO3_VERSION;
      // Approval of the model behind the forecast, evaluated once and used by the coverage (shown apart
      // from the forecast's existence, audit Z4) and by the assessment (unchanged rule).
      const modelValidated=Boolean(prediction)&&(
          oddsMaker
            ?validateBo3Evidence({
              method:quality["oddsMakerMethod"],
              format:quality["oddsMakerFormat"],
              testCount:quality["oddsMakerTestCount"],
              correct:quality["oddsMakerCorrect"],
              testBrier:quality["oddsMakerTestBrier"],
            },match.format)
            :recorded?.model_version_id==="elo-series-v1"
            ?prospectiveEloValidated({
              n:quality["eloProspectiveCount"],decided:quality["eloProspectiveDecided"],
              brier:quality["eloProspectiveBrier"],
              wilsonLower:quality["eloProspectiveWilsonLower"],
            })
            :modelPassedHoldout(
              enriched?quality["enrichmentHoldoutSize"]:quality["learningHoldoutSize"]??null,
              enriched?quality["enrichmentBrier"]:quality["learningHoldoutBrier"]??null)
        );
      const modelGap=prediction?null:!recorded?"no_prediction" as const:!pregameIntegrity?"integrity_failed" as const:"invalid_probability" as const;
      insight.modelGap=modelGap;
      insight.coverage=buildCoverageMatrix({
        team1Id:match.team1_id!,team2Id:match.team2_id!,
        team1Name:match.team1?.name??"Equipe A",team2Name:match.team2?.name??"Equipe B",
        format:match.format,kickoff,history:historyAsOf,rankOf,
        rank1:insight.rank1?.position??null,rank2:insight.rank2?.position??null,rankingDate:insight.rankingDate,
        h2h:insight.h2h,rosterPlayers1:rosterCount.get(match.team1_id!)??0,rosterPlayers2:rosterCount.get(match.team2_id!)??0,
        rosterObservedAt1:insight.evidenceDates.rosterObservedAt1,rosterObservedAt2:insight.evidenceDates.rosterObservedAt2,
        restHours1:calendar.team1.hoursSincePrevious,restHours2:calendar.team2.hoursSincePrevious,
        load48h1:agendaLoaded?calendar.team1.last48h??null:null,load48h2:agendaLoaded?calendar.team2.last48h??null:null,
        recordedModel:Boolean(prediction),modelApproved:prediction?modelValidated:null,modelGap,
        modelVersion:modelRecord?.version??null,modelRecordedAt:modelRecord?.recordedAt??null,
        mapResults1:maps1.n,mapResults2:maps2.n,mapsObservedAt:insight.evidenceDates.mapsLatest,
        playerStatRows:playerRows??0,venue:insight.venue.type,venueSource:insight.venue.type?insight.venue.source:null,
        venueObservedAt:insight.venue.observedAt??null,
      });
      const rosterVerified=verifiedRosterPairAt(
        rosterSnapshots,match.team1_id!,match.team2_id!,baselineAt);
      const estimate=assessPregame(insight,match.team1?.name??"Equipe A",match.team2?.name??"Equipe B",{
        // All qualification evidence must predate the original saved forecast.
        asOf:baselineAt,rostersVerified:rosterVerified,
        modelValidated,
      });
      insight.assessment=estimate;
      insight.isLiveAnalysis=match.status==="live";
      insight.recordedPregameModel=Boolean(prediction&&pregameIntegrity);
      insight.frozenBotPick=frozenBotPickFromOpinion(
        frozenRows.get(match.id)??null,
        {id:match.id,team1_id:match.team1_id,team2_id:match.team2_id},now,
      );
      // Audit Z3: the publication state's ledger part (pick / abstention and its cause), read with the
      // same identity and clock rules as the pick (`ledgerReading`, shared with the browser).
      insight.ledgerState=ledgerReading(frozenRows.get(match.id)??null,
        {id:match.id,team1_id:match.team1_id,team2_id:match.team2_id},now)?.state??null;
      // Do not let a VRS-only heuristic masquerade as a data-driven pick.
      const ai=estimate.botViews.find(b=>b.mode==="ai");
      const side=ai?.side??null;
      insight.pickTeamId=side==="team1"?match.team1_id:side==="team2"?match.team2_id:null;
      insight.pickTeamName=side==="team1"?match.team1?.name??null:
        side==="team2"?match.team2?.name??null:null;
      const tentativeTeam=estimate.researchSide==="team1"?match.team1?.name:
        estimate.researchSide==="team2"?match.team2?.name:null;
      insight.title=insight.pickTeamName?"Palpite fundamentado: "+insight.pickTeamName:
        tentativeTeam?"Tendência experimental: "+tentativeTeam:
        "Skippar";
      insight.reason=estimate.summary;
      // Remove a ranking-only claim from the case for choosing a winner.
      // Results and verified head-to-head, not prestige, are the rationale.
      insight.strengths=side?[
        (match.team1?.name??"Equipe A")+": "+insight.form1.wins+" vitórias em "+insight.form1.played+" partidas recentes registradas.",
        (match.team2?.name??"Equipe B")+": "+insight.form2.wins+" vitórias em "+insight.form2.played+" partidas recentes registradas.",
        ...(insight.h2h.total>=2?["H2H registrado: "+insight.h2h.team1Wins+" a "+insight.h2h.team2Wins+
          " em "+insight.h2h.total+" séries."]:[]),
      ]:[];
      insight.risks=[
        "Jogos recentes não revelam automaticamente a qualidade do elenco atual ou o mapa selecionado.",
        "Substituições, vetos, desempenho dos jogadores e alterações de preparação exigem fontes confirmadas.",
        ...(estimate.kind!=="recorded_model"?[
          estimate.kind==="preliminary"
            ?"Estimativa preliminar com 1–2 séries: sem percentual, não validada nem calibrada."
            :"Índice exploratório não calibrado; não é estatística de acerto comprovado."]:[]),
      ];
      if(calendar.hasScheduleEvidence){
        insight.evidence.push(...calendar.evidence);
        insight.risks.push(...calendar.uncertainties);
      }
      // Audit Z4: "Modelo validado" only for an approved model; an abstention names its real cause.
      insight.confidenceLabel=!side
        ? tentativeTeam?"Leitura experimental · sem validação"
          :estimate.kind==="recorded_model"?"Abstenção · nenhum lado passou os limites":"Sem previsão registrada · modelo indisponível"
        : estimate.kind==="recorded_model"?(estimate.validatedModel?"Modelo validado":"Modelo registrado · não validado"):
          "Exploratório · não calibrado";
      if(estimate.kind!=="recorded_model"){
        insight.type=side?"form":"balanced";
        insight.probability1=null;
      }
      // News is NOT part of the dossier: the match page asks `getMatchNews` (free
      // Liquipedia source, display only). `includeNews` is kept in the signature
      // for its callers and does nothing here (no paid search, no external request).
      insights[match.id]=insight;
    }
    // p12 (owner, 2026-11-15): ONE bot, ONE model (engine/single-model.ts). The ML forecast and the ensemble
    // agreement gate below never reach a pick any more; they are not even read.
    if(!SINGLE_MODEL){
    // ML model forecasts (recorded before kickoff by the GitHub Actions pipeline).
    try{
      const ml=await mlForecastsFor(Object.keys(insights));
      for(const [id,f] of ml)if(insights[id])insights[id]!.mlForecast=f;
    }catch{ /* ML is optional: the Painel never fails because of it. */ }
    // Agreement gate: an Elo-based pick needs the calibrated ensemble recorded
    // before kickoff to back the same side (engine/agreement-gate.ts). Same
    // rule for the Painel and the recorder, so a shown pick is the recorded one.
    try{
      const ens=await ensembleForecastsFor(Object.keys(insights));
      const {agreementGate}=await import("@/lib/engine/agreement-gate");
      for(const [id,insight] of Object.entries(insights)){
        const p1=ens.get(id)??null;
        insight.ensembleP1=p1;
        const a=insight.assessment;
        const ai=a?.botViews.find(v=>v.mode==="ai");
        const d=agreementGate(ai?.side??null,ai?.basis??null,p1);
        if(!d.keep&&ai&&a){
          ai.side=null;ai.basis="hypothesis";
          ai.evidence=[d.reason!,...ai.evidence].slice(0,14);
          insight.pickTeamId=null;insight.pickTeamName=null;
          insight.title="Skippar";
          insight.confidenceLabel="Abstenção · modelos discordam";
          // The summary was written before the gate and named the removed side (review of audit Z3).
          insight.reason="7x Intelligence AI: sem palpite recomendado. "+d.reason!;
          insight.strengths=[];
          insight.risks=[d.reason!,...insight.risks];
        }
        insight.agreementGate={removed:!d.keep,ensembleSide:d.ensembleSide,reason:d.reason};
      }
    }catch{ /* without the gate data the pick stays as computed */ }
    }
    return {insights,updatedAt:new Date(now).toISOString(),
      historicGamesUsed:history.length};
}

/** Wraps a Supabase client so every `.from(t).select(...)` read carries an abort
 * timeout (PostgREST queue wait included, which `statement_timeout` does not
 * cover). Reads only: the dossier never writes through the caller client. */
export function withReadTimeout<T>(db:T,ms:number):T{
  return new Proxy(db as any,{get(target,prop,receiver){
    if(prop!=="from")return Reflect.get(target,prop,receiver);
    return (table:string)=>{
      const qb=target.from(table);
      return new Proxy(qb,{get(t,p){
        const v=t[p];
        if(typeof v!=="function")return v;
        if(p!=="select")return v.bind(t);
        return (...args:unknown[])=>{
          const b=v.apply(t,args);
          return typeof b?.abortSignal==="function"?b.abortSignal(AbortSignal.timeout(ms)):b;
        };
      }});
    };
  }}) as T;
}

const CONSENSUS_HISTORY_TTL_MS=15*60_000;
let consensusHistoryMemo:{at:number;rows:any[]}|null=null;
/** Finished history for the V6 consensus model, memoised per worker for 15 min
 * (a stale cache only means fewer results, never newer ones). Returns a lookup
 * (asOf, matchId) -> V6 team1 probability computed from results available at
 * asOf rounded DOWN to the hour (conservative, bounds the number of walks). */
async function consensusProbabilities(db:Db,fixtures:any[],now:number){
  const {finishedHistory,V6_COLS}=await import("@/lib/shadow-forecasts.server");
  const {v6ConsensusProbabilities}=await import("@/lib/engine/consensus");
  if(!consensusHistoryMemo||now-consensusHistoryMemo.at>CONSENSUS_HISTORY_TTL_MS||consensusHistoryMemo.at>now)
    // Bounded read: a slow DB only disables consensus for this call, never the settlement run.
    consensusHistoryMemo={at:now,rows:await finishedHistory(db as any,new Date(now).toISOString(),20_000,1000,V6_COLS,Date.now()+5_000)};
  const rows=consensusHistoryMemo.rows;
  const byHour=new Map<number,Map<string,number>>();
  return (asOf:number,matchId:string):number|null=>{
    const h=Math.floor(asOf/3600_000)*3600_000;
    let m=byHour.get(h);
    if(!m){m=v6ConsensusProbabilities(rows,fixtures,h);byHour.set(h,m);}
    return m.get(matchId)??null;
  };
}

/** Champion shadow rows (elo-series-v1/k24) per fixture, oriented to the
 * fixture's current team ids. Service role (shadow_forecasts is admin-only);
 * identical for every viewer, only the recorded number and time are used. */
async function championShadowFor(fixtures:readonly {id:string;team1_id:string|null;team2_id:string|null;format?:string|null;scheduled_at?:string|null;status?:string|null}[]){
  const out=new Map<string,{model_version:string;team1_prob:unknown;created_at:string}>();
  if(!fixtures.length)return out;
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {SHADOW_CHAMPION}=await import("@/lib/engine/shadow-forecast");
  const db:any=supabaseAdmin;
  const byId=new Map<string,any>();
  for(const f of fixtures)if(f.team1_id&&f.team2_id)byId.set(f.id,f);
  const ids=[...byId.keys()];
  for(let i=0;i<ids.length;i+=100){
    const {data,error}=await db.from("shadow_forecasts")
      .select(FORECAST_COLS)
      .eq("model_version",SHADOW_CHAMPION).in("match_id",ids.slice(i,i+100));
    if(error)throw error;
    for(const r of orientToFixture(await usableFor<any>(data??[],byId),byId))out.set(r.match_id,r as any);
  }
  return out;
}

const FORECAST_COLS="match_id,model_version,team1_id,team2_id,team1_prob,created_at,outcome,format,scheduled_at,data_cutoff_at";
/** Audit A5: lifecycle, format, kickoff (+-6 h rule) and times checked before orientation. */
async function usableFor<T extends {match_id:string}>(rows:readonly T[],fixtures:ReadonlyMap<string,any>):Promise<T[]>{
  const {forecastUsable}=await import("@/lib/engine/forecast-eligibility");
  return rows.filter(r=>{const f=fixtures.get(r.match_id);return !!f&&forecastUsable(r as any,f);});
}

/** Family = the display version's family (champion if any, else the newest
 * LightGBM challenger of the newest pipeline revision). Per fixture, the FIRST
 * forecast recorded before kickoff by a version of that family AND of the shown
 * version's `params.rev` (policy p7, `currentRevVersions`, mirror of the family
 * record's `version_current`): daily retraining rotates versions, and taking the
 * newest gave several chances to cross 60% (policy p4); a pre-revision forecast
 * is excluded from the evaluation, so it never becomes the pick either. Shown
 * version without a rev -> no ML forecast. Service role (shadow_forecasts is
 * admin-only); only the recorded probability, version, rev and time leave the server. */
export async function mlForecastsFor(matchIds:string[]){
  const out=new Map<string,{version:string;p1:number;recordedAt:string;rev:string|null}>();
  if(!matchIds.length)return out;
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const db:any=supabaseAdmin;
  const {data:vs}=await db.from("ml_model_versions").select("version,family,status,created_at,metrics,params")
    .in("status",["champion","challenger"]).order("created_at",{ascending:false});
  const {mlDisplayVersion}=await import("@/lib/ml-platform.server");
  const shown=mlDisplayVersion(vs??[]);
  if(!shown)return out;
  const family=(vs??[]).find((v:any)=>v.version===shown)?.family;
  const {data:all}=family?await db.from("ml_model_versions").select("version,family,params").eq("family",family).limit(2000):{data:null};
  const {currentRevVersions,mlRevOf}=await import("@/lib/engine/ml-pick");
  const registry=[...(vs??[]),...(all??[])].map((v:any)=>({version:String(v.version),family:String(v.family),params:v.params??null}));
  const versions=currentRevVersions(registry,shown);
  if(!versions.length)return out;
  const rev=mlRevOf(registry.find(v=>v.version===shown));
  const rows:any[]=[];
  const fixtures=new Map<string,{team1_id:string;team2_id:string;format:string|null;scheduled_at:string|null;status:string|null}>();
  for(let i=0;i<matchIds.length;i+=100){
    const ids=matchIds.slice(i,i+100);
    const [{data},{data:ms}]=await Promise.all([
      db.from("shadow_forecasts").select(FORECAST_COLS).in("model_version",versions).in("match_id",ids),
      db.from("matches").select("id,team1_id,team2_id,format,scheduled_at,status").in("id",ids),
    ]);
    for(const m of ms??[])fixtures.set(m.id,m);
    rows.push(...await usableFor<any>(data??[],fixtures));
  }
  // Defensive: the query already filters by version; keep only current-revision rows anyway.
  const ok=new Set(versions);
  for(const [id,f] of firstFamilyForecast(orientToFixture(rows.filter(r=>ok.has(String(r.model_version))),fixtures)))out.set(id,{...f,rev});
  return out;
}

/** Pure: each forecast's probability re-expressed for the fixture's CURRENT team1 (quant review
 * 2026-11-09: 8 ML rows had the teams swapped). Swapped -> 1 - p; teams that do not match -> dropped. */
export function orientToFixture<T extends {match_id:string;team1_id?:string|null;team2_id?:string|null;team1_prob:unknown}>(
  rows:readonly T[],fixtures:ReadonlyMap<string,{team1_id:string;team2_id:string}>):T[]{
  return rows.flatMap(r=>{
    const m=fixtures.get(r.match_id),p=Number(r.team1_prob);
    if(!m||!Number.isFinite(p))return [];
    if(r.team1_id===m.team1_id&&r.team2_id===m.team2_id)return [r];
    if(r.team1_id===m.team2_id&&r.team2_id===m.team1_id)return [{...r,team1_prob:1-p}];
    return [];
  });
}

/** Pure: earliest recorded forecast per fixture (ties: lexical version). */
export function firstFamilyForecast(rows:readonly {match_id:string;model_version:string;team1_prob:unknown;created_at:string}[]){
  const out=new Map<string,{version:string;p1:number;recordedAt:string}>();
  for(const r of rows){
    const cur=out.get(r.match_id);
    if(cur&&(cur.recordedAt<r.created_at||(cur.recordedAt===r.created_at&&cur.version<=r.model_version)))continue;
    const p1=Number(r.team1_prob);
    if(!Number.isFinite(p1))continue;
    out.set(r.match_id,{version:r.model_version,p1,recordedAt:r.created_at});
  }
  return out;
}

/** Calibrated ensemble team1 probability per fixture (shadow, recorded before
 * kickoff), oriented to the fixture's CURRENT team1. Service role, numbers only. */
async function ensembleForecastsFor(matchIds:string[]){
  const out=new Map<string,number>();
  if(!matchIds.length)return out;
  const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
  const {SHADOW_ENSEMBLE_VERSION}=await import("@/lib/engine/shadow-forecast");
  const db:any=supabaseAdmin;
  for(let i=0;i<matchIds.length;i+=100){
    const ids=matchIds.slice(i,i+100);
    const [{data:rows},{data:ms}]=await Promise.all([
      db.from("shadow_forecasts").select(FORECAST_COLS)
        .eq("model_version",SHADOW_ENSEMBLE_VERSION).in("match_id",ids),
      db.from("matches").select("id,team1_id,team2_id,format,scheduled_at,status").in("id",ids),
    ]);
    const m=new Map<string,any>((ms??[]).map((x:any)=>[x.id,x]));
    for(const r of await usableFor<any>(rows??[],m)){
      const f=m.get(r.match_id);const p=Number(r.team1_prob);
      if(!f||!Number.isFinite(p)||r.created_at>=r.scheduled_at)continue;
      if(r.team1_id===f.team1_id&&r.team2_id===f.team2_id)out.set(r.match_id,p);
      else if(r.team1_id===f.team2_id&&r.team2_id===f.team1_id)out.set(r.match_id,1-p);
    }
  }
  return out;
}
