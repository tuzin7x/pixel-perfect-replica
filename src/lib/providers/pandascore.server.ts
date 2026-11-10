import { normalizePandascoreMatches } from "./pandascore";
import { closedRowUnchanged, type ComparableMatchRow } from "./match-upsert-skip";
import { nextHistoricalPage } from "./history-pagination";
import { HISTORY_2026_PAGE_SIZE,HISTORY_2026_PAGES_PER_BATCH,HISTORY_2026_START,HISTORY_2027_START,selectRangeFromPandascorePage,next2026ArchivePage,archiveBoundaryAfterPage } from "./history-2026";
import { CS2_ARCHIVE_START,CS2_ARCHIVE_END,CS2_ARCHIVE_PAGES_PER_BATCH,nextCs2ArchivePage } from "./history-cs2";
import { slugify } from "./normalize";
import { pandaTournamentIdentity } from "./tournament-name";
import { looksLikeCompetitionStage } from "@/lib/match-heading";
import type { NormalizedMatch, NormalizedTeam } from "./types";

const SOURCE = "pandascore";

/** Keep all PandaScore access on the server. Never expose tokens in URL or logs. */
async function fetchMatches(status: "upcoming" | "running" | "past", token: string, timestamp: string, historical = false, pageStart = 1, pageCount?: number) {
  const output: NormalizedMatch[] = [];
  const totalPages=pageCount??(historical ? 6 : status === "past" ? 1 : 2);
  for (let page = pageStart; page < pageStart + totalPages; page++) {
    const url = new URL("https://api.pandascore.co/csgo/matches/" + status);
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", status === "past" && !historical ? "50" : "100");
    if (status === "past") {
      url.searchParams.set("sort", "-begin_at");
      // Past includes canceled/forfeit fixtures. Historical training needs
      // the official finished state, never an inferred final result.
      url.searchParams.set("filter[status]", "finished");
    }
    let response: Response;
    try {
      response = await fetch(url.toString(), {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error("PandaScore indisponível ou tempo de espera excedido.");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("PandaScore recusou a credencial ou o acesso contratado.");
    }
    if (response.status === 429) throw new Error("Limite de chamadas da PandaScore atingido.");
    if (!response.ok) throw new Error("Falha na PandaScore: HTTP " + response.status + ".");
    const data: unknown = await response.json();
    output.push(...normalizePandascoreMatches(data, timestamp));
    if (!Array.isArray(data) || data.length < 100) break;
  }
  return output;
}

/**
 * Backfill every 2026 PandaScore fixture from newest to oldest, regardless
 * of league, team, ranking or tier. Deliberately no team/league filters.
 * One small durable batch per scheduled run, so the archive can resume
 * if the job is interrupted or the provider enforces a rate limit.
 */
type ArchiveRange={start:number;end:number;pages:number};
const RANGE_2026:ArchiveRange={start:HISTORY_2026_START,end:HISTORY_2027_START,pages:HISTORY_2026_PAGES_PER_BATCH};
const RANGE_CS2:ArchiveRange={start:CS2_ARCHIVE_START,end:CS2_ARCHIVE_END,pages:CS2_ARCHIVE_PAGES_PER_BATCH};
async function fetch2026ArchiveBatch(token:string,at:string,startPage:number,startingStreak=0,range:ArchiveRange=RANGE_2026){
  const output:NormalizedMatch[]=[];
  let lastPage=startPage-1;
  let pagesFetched=0,sourceRows=0,missingYearDate=0;
  let olderOnlyPages=startingStreak;
  let oldestSeen:string|null=null,complete=false;
  for(let page=startPage;page<startPage+range.pages;page++){
    const url=new URL("https://api.pandascore.co/csgo/matches/past");
    url.searchParams.set("page",String(page));
    url.searchParams.set("per_page",String(HISTORY_2026_PAGE_SIZE));
    url.searchParams.set("sort","-begin_at");
    url.searchParams.set("filter[status]","finished");
    let response:Response;
    try {
      response=await fetch(url,{
        headers:{Authorization:"Bearer "+token,Accept:"application/json"},
        cache:"no-store",signal:AbortSignal.timeout(20000),
      });
    }catch{throw new Error("PandaScore indisponível durante a importação de 2026.");}
    if(response.status===401||response.status===403)
      throw new Error("Plano ou credencial PandaScore não autorizou a consulta histórica.");
    if(response.status===429)
      throw new Error("Limite PandaScore atingido, importação histórica pausada sem perder checkpoint.");
    if(!response.ok)throw new Error("PandaScore histórico HTTP "+response.status);
    const raw:unknown=await response.json();
    if(!Array.isArray(raw))throw new Error("Resposta histórica inválida.");
    // A page can contain a mix of Dec/Jan on the 2026 boundary; filter
    // by each match kickoff, rather than filtering out the entire page.
    const normalized=normalizePandascoreMatches(raw,at);
    const selection=selectRangeFromPandascorePage(raw,normalized,range.start,range.end);
    output.push(...selection.matches);
    pagesFetched++;
    sourceRows+=selection.examined;
    missingYearDate+=selection.missingDate;
    if(selection.oldest && (!oldestSeen||selection.oldest<oldestSeen))
      oldestSeen=selection.oldest;
    lastPage=page;
    const boundary=archiveBoundaryAfterPage(olderOnlyPages,selection,raw.length);
    olderOnlyPages=boundary.olderOnlyPages;
    if(boundary.complete){
      complete=true;
      break;
    }
  }
  return {
    matches:output,lastPage,complete,pagesFetched,sourceRows,
    missingYearDate,oldestSeen,olderOnlyPages,
  };
}

async function entityId(db: any, type: "team" | "match", externalId: string): Promise<string | null> {
  const { data, error } = await db.from("external_ids").select("entity_id")
    .eq("entity_type", type).eq("source_id", SOURCE).eq("external_id", externalId).maybeSingle();
  if (error) throw new Error("Falha na consulta dos IDs externos.");
  return data?.entity_id || null;
}

async function link(db: any, type: "team" | "match", externalId: string, id: string) {
  const { error } = await db.from("external_ids").upsert({
    source_id: SOURCE, entity_type: type, external_id: externalId, entity_id: id,
  }, { onConflict: "source_id,entity_type,external_id" });
  if (error) throw new Error("Falha ao registrar ID externo.");
}

async function persistTeam(db: any, team: NormalizedTeam | null) {
  if (!team) return null;
  const values = {
    name: team.name, short_name: team.shortName,
    logo_url: team.logoUrl, country: team.country,
    source_id: SOURCE, source_url: team.sourceUrl, fetched_at: team.fetchedAt,
  };
  const known = await entityId(db, "team", team.externalId);
  if (known) {
    const { error } = await db.from("teams").update(values).eq("id", known);
    if (error) throw new Error("Falha ao atualizar equipe.");
    return known;
  }
  const slug = slugify(team.name);
  if (!slug) return null;
  const { data, error } = await db.from("teams").upsert({ slug, ...values }, {
    onConflict: "slug",
  }).select("id").single();
  if (error || !data?.id) throw new Error("Falha ao salvar equipe.");
  await link(db, "team", team.externalId, data.id);
  return data.id as string;
}

async function persistTournament(db: any, match: NormalizedMatch) {
  if (!match.tournament) return null;
  const { data, error } = await db.from("tournaments").upsert({
    slug: "pandascore-" + match.tournament.externalId,
    name: match.tournament.name,
    // Omit an unknown tier so the upsert never erases a known one.
    ...(match.tournament.tier ? { tier: match.tournament.tier } : {}),
    source_id: SOURCE,
    source_url: "https://api.pandascore.co/tournaments/" + encodeURIComponent(match.tournament.externalId),
    fetched_at: match.fetchedAt,
  }, { onConflict: "slug" }).select("id").single();
  if (error || !data?.id) throw new Error("Falha ao salvar torneio.");
  return data.id as string;
}

/** Updates real fixtures in PostgreSQL, idempotent by provider IDs. */
export async function syncPandascoreSchedule(mode: "full" | "live" | "history" | "history_daily" | "history_2026" | "history_cs2" = "full") {
  const isArchive = mode === "history_2026" || mode === "history_cs2";
  const token = process.env.PANDASCORE_API_KEY;
  if (!token) throw new Error("Configure PANDASCORE_API_KEY em Settings > Secrets.");
  if (process.env.PANDASCORE_BETTING_LICENSE_APPROVED !== "true") {
    throw new Error("Antes de importar, confirme licença PandaScore para uso ligado a apostas e configure PANDASCORE_BETTING_LICENSE_APPROVED=true.");
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const fetchedAt = new Date().toISOString();
  // Continue from the last successfully saved daily page, rather than
  // revisiting the same twelve pages forever. The checkpoint is stored
  // alongside the job result, so no new table or shared secret is needed.
  let dailyPage = 1;
  if (mode === "history_daily") {
    const { data: lastHistory, error: cursorError } = await supabaseAdmin
      .from("data_sync_logs")
      .select("details")
      .eq("source_id", SOURCE)
      .eq("job_type", "scheduled_history")
      .eq("status", "success")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (cursorError) throw new Error("Falha ao consultar o checkpoint do histórico.");
    dailyPage = nextHistoricalPage(lastHistory);
  }
  // The 2026 archival cursor is independent of the generic historical
  // training cursor. Completed archives must NOT silently restart at page 1.
  let archivePage:number|null=1;
  let archiveLastPage:number|null=null;
  let archiveExhausted=false,archiveOlderStreak=0;
  if(isArchive){
    const cursor=async(jobType:string)=>{
      const {data,error}=await supabaseAdmin.from("data_sync_logs")
        .select("details")
        .eq("source_id",SOURCE).eq("job_type",jobType)
        .eq("status","success").order("started_at",{ascending:false})
        .limit(1).maybeSingle();
      if(error)throw new Error("Falha ao consultar checkpoint do histórico.");
      return data;
    };
    const last=await cursor(mode==="history_cs2"?"scheduled_history_cs2":"scheduled_history_2026");
    archivePage=mode==="history_cs2"
      ?nextCs2ArchivePage(last)
      :next2026ArchivePage(last);
    const prevDetails=last?.details && typeof last.details==="object"
      ?last.details as Record<string,unknown>:{};
    archiveOlderStreak=typeof prevDetails.historyOldYearStreak==="number"
      && Number.isInteger(prevDetails.historyOldYearStreak)
      ?Math.max(0,prevDetails.historyOldYearStreak):0;
    if(archivePage===null){
      const details=last?.details && typeof last.details==="object"
        ?last.details as Record<string,unknown>:{};
      archiveLastPage=typeof details.historyPage==="number"?details.historyPage:null;
      archiveExhausted=true;
    }
  }
  const archive=isArchive&&archivePage!==null
    ?await fetch2026ArchiveBatch(token,fetchedAt,archivePage,archiveOlderStreak,mode==="history_cs2"?RANGE_CS2:RANGE_2026)
    :null;
  const [upcoming,running,past]=await Promise.all([
    mode==="full" ? fetchMatches("upcoming",token,fetchedAt):Promise.resolve([]),
    mode==="full"||mode==="live" ? fetchMatches("running",token,fetchedAt):Promise.resolve([]),
    isArchive ? Promise.resolve(archive?.matches??[])
      :mode==="history_daily" ? fetchMatches("past",token,fetchedAt,true,dailyPage,1)
      :fetchMatches("past",token,fetchedAt,mode==="history"),
  ]);
  const archiveMetadata=isArchive?{
    historyPage:archive?.lastPage??archiveLastPage,
    historyExhausted:archive?.complete??archiveExhausted,
    historyPagesFetched:archive?.pagesFetched??0,
    historySourceRows:archive?.sourceRows??0,
    historyUndated:archive?.missingYearDate??0,
    historyOldestSeen:archive?.oldestSeen??null,
    historyBoundaryConfirmed:archive?.complete??archiveExhausted,
    historyOldYearStreak:archive?.olderOnlyPages??archiveOlderStreak,
  }:null;
  // Report training-quality coverage separately from rows fetched/imported.
  // A match without start time, two opponents and a decisive series result
  // cannot be used for Elo even when PandaScore returns it successfully.
  const historyEligible = past.filter(m=>
    m.status==="finished" && m.scheduledAt!==null &&
    m.team1!==null && m.team2!==null && m.team1.externalId!==m.team2.externalId &&
    m.team1Score!==null && m.team2Score!==null &&
    m.team1Score!==m.team2Score).length;
  const historyMissingDate=past.filter(m=>m.status==="finished"&&!m.scheduledAt).length;
  const historyMissingScore=past.filter(m=>m.status==="finished" &&
    (m.team1Score===null||m.team2Score===null||m.team1Score===m.team2Score)).length;
  const historyMissingTeams=past.filter(m=>m.status==="finished" &&
    (!m.team1||!m.team2||m.team1.externalId===m.team2.externalId)).length;
  const historyQuality={
    historyEligible,historyMissingDate,historyMissingScore,historyMissingTeams,
  };
  const deduped = new Map<string, NormalizedMatch>();
  // A recent official finish beats a delayed running/upcoming snapshot.
  for (const match of [...upcoming, ...running, ...past]) deduped.set(match.externalId, match);
  // Consultas e gravações em lotes: evita centenas de operações individuais.
  const fixtures = [...deduped.values()];
  const historyPage = archiveMetadata?.historyPage ??
    (mode === "history_daily" ? dailyPage : null);
  const historyExhausted = archiveMetadata?.historyExhausted ??
    (mode === "history_daily" && past.length < 100);
  if (fixtures.length === 0) return {
    fetched: 0, imported: 0, historyPage, historyExhausted,
    ...historyQuality,...archiveMetadata,
  };

  const batches = <T>(items: T[], size = 100): T[][] => {
    const parts: T[][] = [];
    for (let i = 0; i < items.length; i += size) parts.push(items.slice(i, i + size));
    return parts;
  };

  const allTeams = new Map<string, NormalizedTeam>();
  const allTournaments = new Map<string, NonNullable<NormalizedMatch["tournament"]>>();
  for (const match of fixtures) {
    if (match.team1) allTeams.set(match.team1.externalId, match.team1);
    if (match.team2) allTeams.set(match.team2.externalId, match.team2);
    if (match.tournament) allTournaments.set(match.tournament.externalId, match.tournament);
  }

  // Preserve existing entity IDs, including teams that may have changed names.
  const teamIdByExternal = new Map<string, string>();
  for (const chunk of batches([...allTeams.keys()])) {
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", SOURCE).eq("entity_type", "team").in("external_id", chunk);
    if (error) throw new Error("Falha ao carregar IDs de equipes.");
    for (const item of data ?? []) teamIdByExternal.set(item.external_id, item.entity_id);
  }

  const existingTeamSlugById = new Map<string, string>();
  const knownTeamIds = [...new Set(teamIdByExternal.values())];
  for (const chunk of batches(knownTeamIds)) {
    const { data, error } = await supabaseAdmin.from("teams")
      .select("id,slug").in("id", chunk);
    if (error) throw new Error("Falha ao carregar equipes existentes.");
    for (const item of data ?? []) existingTeamSlugById.set(item.id, item.slug);
  }

  const newTeamRows = new Map<string, {
    slug: string; name: string; short_name: string | null;
    logo_url: string | null; country: string | null;
    source_id: string; source_url: string | null; fetched_at: string;
  }>();
  const existingTeamRows = new Map<string, {
    id: string; slug: string; name: string; short_name: string | null;
    logo_url: string | null; country: string | null;
    source_id: string; source_url: string | null; fetched_at: string;
  }>();
  const desiredSlug = new Map<string, string>();
  for (const team of allTeams.values()) {
    const slug = slugify(team.name);
    if (!slug) continue;
    const row = {
      slug, name: team.name, short_name: team.shortName,
      logo_url: team.logoUrl, country: team.country,
      source_id: SOURCE, source_url: team.sourceUrl, fetched_at: fetchedAt,
    };
    const known = teamIdByExternal.get(team.externalId);
    if (known && existingTeamSlugById.has(known)) {
      existingTeamRows.set(known, { ...row, id: known, slug: existingTeamSlugById.get(known)! });
    } else {
      newTeamRows.set(slug, row);
      desiredSlug.set(team.externalId, slug);
    }
  }
  // Historical records may carry old names, acronyms and logos. Link them
  // by PandaScore external ID but never let old snapshots overwrite the
  // currently displayed team identity.
  if(mode!=="history_daily"&&mode!=="history"&&!isArchive){
    for (const chunk of batches([...existingTeamRows.values()])) {
      const { error } = await supabaseAdmin.from("teams").upsert(chunk, { onConflict: "id" });
      if (error) throw new Error("Falha ao atualizar equipes em lote.");
    }
  }
  const idBySlug = new Map<string, string>();
  for (const chunk of batches([...newTeamRows.values()])) {
    const { data, error } = await supabaseAdmin.from("teams")
      .upsert(chunk, { onConflict: "slug" }).select("id,slug");
    if (error) throw new Error("Falha ao salvar equipes em lote.");
    for (const row of data ?? []) idBySlug.set(row.slug, row.id);
  }

  const teamLinks: { source_id: string; entity_type: string; external_id: string; entity_id: string }[] = [];
  for (const team of allTeams.values()) {
    if (teamIdByExternal.has(team.externalId) && existingTeamSlugById.has(teamIdByExternal.get(team.externalId)!)) continue;
    const slug = desiredSlug.get(team.externalId);
    const id = slug ? idBySlug.get(slug) : undefined;
    if (!id) continue;
    teamIdByExternal.set(team.externalId, id);
    teamLinks.push({ source_id: SOURCE, entity_type: "team", external_id: team.externalId, entity_id: id });
  }
  for (const chunk of batches(teamLinks)) {
    const { error } = await supabaseAdmin.from("external_ids")
      .upsert(chunk, { onConflict: "source_id,entity_type,external_id" });
    if (error) throw new Error("Falha ao vincular IDs de equipes.");
  }

  const tournamentIds = new Map<string, string>();
  const tournamentRows = [...allTournaments.values()].map((t) => ({
    slug: "pandascore-" + t.externalId,
    name: t.name,
    tier: t.tier,
    source_id: SOURCE,
    source_url: "https://api.pandascore.co/tournaments/" + encodeURIComponent(t.externalId),
    fetched_at: fetchedAt,
  }));
  // Re-imported PandaScore fixtures sometimes lack serie/league details.
  // Never downgrade a previously resolved event title back to "Group A".
  // Same for the tier: a payload without tier must not erase a known one.
  const previouslyResolved = new Map<string, string>();
  const previousTier = new Map<string, string>();
  for (const chunk of batches(tournamentRows.map(t => t.slug))) {
    const { data, error } = await supabaseAdmin.from("tournaments")
      .select("slug,name,tier").in("slug",chunk);
    if (error) throw new Error("Falha ao proteger nomes de campeonatos já identificados.");
    for (const t of data ?? []) {
      if (t.name && !looksLikeCompetitionStage(t.name))
        previouslyResolved.set(t.slug,t.name);
      if (t.tier) previousTier.set(t.slug,t.tier);
    }
  }
  for (const row of tournamentRows) {
    if (looksLikeCompetitionStage(row.name) && previouslyResolved.has(row.slug))
      row.name=previouslyResolved.get(row.slug)!;
    if (!row.tier && previousTier.has(row.slug)) row.tier=previousTier.get(row.slug)!;
  }
  for (const chunk of batches(tournamentRows)) {
    const { data, error } = await supabaseAdmin.from("tournaments")
      .upsert(chunk, { onConflict: "slug" }).select("id,slug");
    if (error) throw new Error("Falha ao salvar torneios em lote.");
    for (const t of data ?? []) tournamentIds.set(t.slug.slice("pandascore-".length), t.id);
  }

  const matchIdByExternal = new Map<string, string>();
  for (const chunk of batches(fixtures.map((m) => m.externalId))) {
    const { data, error } = await supabaseAdmin.from("external_ids")
      .select("external_id,entity_id")
      .eq("source_id", SOURCE).eq("entity_type", "match").in("external_id", chunk);
    if (error) throw new Error("Falha ao carregar IDs de partidas.");
    for (const item of data ?? []) matchIdByExternal.set(item.external_id, item.entity_id);
  }

  const matchRows = fixtures.map((m) => ({
    id: matchIdByExternal.get(m.externalId) ?? crypto.randomUUID(),
    team1_id: m.team1 ? teamIdByExternal.get(m.team1.externalId) ?? null : null,
    team2_id: m.team2 ? teamIdByExternal.get(m.team2.externalId) ?? null : null,
    tournament_id: m.tournament ? tournamentIds.get(m.tournament.externalId) ?? null : null,
    status: m.status, scheduled_at: m.scheduledAt, format: m.format,
    stage: m.stage ?? null,
    team1_score: m.team1Score, team2_score: m.team2Score,
    source_id: SOURCE, source_url: m.sourceUrl, fetched_at: fetchedAt,
    is_lan: m.isLan, live_updated_at: m.status === "live" ? fetchedAt : null,
  }));
  // A late provider snapshot must never revive a match already confirmed finished.
  const existingIds=matchRows.filter(m=>matchIdByExternal.size>0).map(m=>m.id);
  // Stored kickoff before this write, for the append-only schedule history (migration 0071).
  const storedSchedule=new Map<string,{status:string;scheduled_at:string|null}>();
  // Closed fixtures stored identical to this import are not rewritten (match-upsert-skip.ts).
  const unchangedClosed=new Set<string>();
  for (const chunk of batches(existingIds)) {
    const {data,error}=await supabaseAdmin.from("matches")
      .select("id,status,scheduled_at,team1_score,team2_score,team1_id,team2_id,tournament_id,format,stage,is_lan,source_url").in("id",chunk);
    if(error)throw new Error("Falha ao conferir resultados anteriores.");
    const stored=new Map((data??[]).map(m=>[m.id,m]));
    for(const m of data??[])storedSchedule.set(m.id,{status:m.status,scheduled_at:m.scheduled_at});
    for(const row of matchRows){
      const prev=stored.get(row.id);
      if(!prev)continue;
      // Do not overwrite a finished/forfeit result or restore an old start
      // time when PandaScore briefly serves a stale not_started response.
      if ((["finished","cancelled"].includes(prev.status) &&
            !["finished","cancelled"].includes(row.status)) ||
          (prev.status==="postponed" && row.status==="upcoming")) {
        row.status=prev.status as typeof row.status;
        row.team1_score=prev.status==="postponed"?null:prev.team1_score;
        row.team2_score=prev.status==="postponed"?null:prev.team2_score;
        row.live_updated_at=null;
        if(prev.status==="postponed")row.scheduled_at=prev.scheduled_at;
      }
      if(closedRowUnchanged(prev as ComparableMatchRow,row as ComparableMatchRow))unchangedClosed.add(row.id);
    }
  }
  // Match UUIDs are retained from external_ids on later imports.
  for (const chunk of batches(matchRows.filter(m=>!unchangedClosed.has(m.id)))) {
    const { error } = await supabaseAdmin.from("matches").upsert(chunk, { onConflict: "id" });
    if (error) throw new Error("Falha ao salvar partidas em lote.");
  }
  const {scheduleChangeRows}=await import("@/lib/engine/schedule-changes");
  const {recordScheduleChanges}=await import("@/lib/schedule-changes.server");
  // matchRows carry source_url and fetched_at, copied into each change row (migration 0150).
  const scheduleChanges=await recordScheduleChanges(supabaseAdmin,scheduleChangeRows(storedSchedule,matchRows));

  const matchLinks = fixtures.map((m, i) => ({
    source_id: SOURCE, entity_type: "match",
    external_id: m.externalId, entity_id: matchRows[i]!.id,
  }));
  for (const chunk of batches(matchLinks)) {
    const { error } = await supabaseAdmin.from("external_ids")
      .upsert(chunk, { onConflict: "source_id,entity_type,external_id" });
    if (error) throw new Error("Falha ao vincular IDs das partidas.");
  }
  return { fetched: fixtures.length, imported: matchRows.length, historyPage, historyExhausted,
    ...historyQuality,...archiveMetadata,scheduleChanges };
}
