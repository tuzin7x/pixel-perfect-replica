/** Administrative research ingestion. Not called by feeds, settlement or models. */
import { LiquipediaProvider } from "./providers/liquipedia.server";
import { validLiquipediaId } from "./providers/liquipedia";
import type { NormalizedRosterHistory } from "./providers/types";
type Db = any;
const H = 3600_000;

export function liquipediaSnapshotPayload(s: NormalizedRosterHistory) {
  return { team_page_id: s.teamExternalId, page_title: s.pageTitle, revision_id: s.revisionId, revision_at: s.revisionAt,
    fetched_at: s.fetchedAt, source_url: s.sourceUrl, content_hash: s.contentHash, parser_version: s.parserVersion, parse_status: s.parseStatus,
    entries: s.entries.map(e => ({ entry_index: e.entryIndex, player_page_id: e.playerExternalId, player_title: e.playerTitle,
      role: e.role, roster_status: e.rosterStatus, joined_at: e.joined.date, joined_precision: e.joined.precision, joined_raw: e.joined.raw,
      left_at: e.left.date, left_precision: e.left.precision, left_raw: e.left.raw,
      inactive_at: e.inactive.date, inactive_precision: e.inactive.precision, inactive_raw: e.inactive.raw, date_issues: e.dateIssues })) };
}

/** Pages by actual returned count, including backends capped below 1000 rows. */
export async function liquipediaUpcomingTeams(db: Db, now: number, deadline: number): Promise<string[]> {
  const ids = new Set<string>();
  for (let from = 0; from < 1000;) {
    if (Date.now() >= deadline) throw new Error("Leitura de equipes Liquipedia adiada por tempo.");
    const { data, error } = await db.from("matches").select("id,team1_id,team2_id,scheduled_at")
      .eq("status", "upcoming").gt("scheduled_at", new Date(now).toISOString())
      .lte("scheduled_at", new Date(now + 48 * H).toISOString())
      .order("scheduled_at", { ascending: true }).order("id", { ascending: true }).range(from, Math.min(999, from + 199));
    if (error) throw new Error("Falha ao ler jogos das próximas 48h.");
    if (!data?.length) break;
    for (const row of data) for (const id of [row.team1_id, row.team2_id]) if (typeof id === "string" && id) ids.add(id);
    from += data.length;
    // Bound fixture discovery explicitly; ingestion itself is only two teams/run.
    if (from >= 1000) throw new Error("Agenda Liquipedia excede o limite de 1000 jogos; coleta adiada.");
  }
  return [...ids].sort();
}

export type LiquipediaResearchResult = {
  status: "success" | "partial" | "error" | "skipped";
  teamsEligible: number; teamsMapped: number; teamsCached: number; attemptedTeams: number;
  entriesStored: number; resolvedEntriesStored: number; playersCreated: number; unresolvedEntries: number; requests: number;
  issues: string[]; message: string;
};

export async function runLiquipediaRosterResearch(db: Db, triggeredBy: string): Promise<LiquipediaResearchResult> {
  const now = Date.now(), deadline = now + 20_000;
  const result: LiquipediaResearchResult = { status: "success", teamsEligible: 0, teamsMapped: 0, teamsCached: 0,
    attemptedTeams: 0, entriesStored: 0, resolvedEntriesStored: 0, playersCreated: 0, unresolvedEntries: 0, requests: 0, issues: [], message: "" };
  const { data: lease, error: leaseError } = await db.rpc("start_liquipedia_roster_job", { p_triggered_by: triggeredBy });
  if (leaseError || !lease || typeof lease.acquired !== "boolean") throw new Error("Liquipedia ainda não está pronta para pesquisa no servidor.");
  if (!lease.acquired) return { ...result, status: "skipped", message: "Já existe uma pesquisa Liquipedia em andamento." };
  let provider: LiquipediaProvider | null = null;
  try {
    provider = new LiquipediaProvider(db, { deadline, maxRequests: 4,
      ...(process.env.LIQUIPEDIA_USER_AGENT ? { userAgent: process.env.LIQUIPEDIA_USER_AGENT } : {}) });
    const ids = await liquipediaUpcomingTeams(db, now, deadline);
    result.teamsEligible = ids.length;
    const links: any[] = [], caches: any[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const batch = ids.slice(i, i + 200);
      for (let from = 0;;) {
        if (Date.now() >= deadline) throw new Error("Pesquisa Liquipedia adiada por limite de tempo.");
        const { data, error } = await db.from("external_ids").select("entity_id,external_id")
          .eq("source_id", "liquipedia").eq("entity_type", "team").in("entity_id", batch)
          .order("id", { ascending: true }).range(from, from + 199);
        if (error) throw new Error("Falha ao ler vínculos Liquipedia revisados.");
        if (!data?.length) break;
        links.push(...data); from += data.length;
        if (links.length > 4000) throw new Error("Vínculos Liquipedia excedem o limite de leitura.");
      }
    }
    const byTeam = new Map<string, Set<string>>();
    const byPage = new Map<string, Set<string>>();
    for (const link of links) {
      const pages = byTeam.get(link.entity_id) ?? new Set<string>(); pages.add(link.external_id); byTeam.set(link.entity_id, pages);
      const teams = byPage.get(link.external_id) ?? new Set<string>(); teams.add(link.entity_id); byPage.set(link.external_id, teams);
    }
    const mapped = [...byTeam].flatMap(([teamId, pages]) => {
      const pageId = [...pages][0];
      return pages.size === 1 && pageId && validLiquipediaId(pageId) && byPage.get(pageId)?.size === 1 ? [{ teamId, pageId }] : [];
    });
    result.teamsMapped = mapped.length;
    for (let i = 0; i < mapped.length; i += 200) {
      const batch = mapped.slice(i, i + 200).map(t => t.pageId);
      for (let from = 0; from < batch.length;) {
        if (Date.now() >= deadline) throw new Error("Pesquisa Liquipedia adiada por limite de tempo.");
        const { data, error } = await db.from("liquipedia_roster_cache").select("team_page_id,team_id,last_checked_at,next_fetch_at")
          .in("team_page_id", batch).order("team_page_id", { ascending: true }).range(from, from + 199);
        if (error) throw new Error("Cache Liquipedia indisponível.");
        if (!data?.length) break;
        caches.push(...data); from += data.length;
      }
    }
    const cache = new Map(caches.map(c => [String(c.team_page_id), c]));
    const todo = mapped.filter(t => {
      const c = cache.get(t.pageId);
      if (c && c.team_id !== t.teamId) throw new Error("Conflito entre cache e identidade Liquipedia.");
      if (c && Date.parse(c.next_fetch_at) > now) { result.teamsCached++; return false; }
      return true;
    }).sort((a, b) => Date.parse(cache.get(a.pageId)?.last_checked_at ?? "1970-01-01") -
      Date.parse(cache.get(b.pageId)?.last_checked_at ?? "1970-01-01") || a.teamId.localeCompare(b.teamId)).slice(0, 2);
    for (const team of todo) {
      result.attemptedTeams++;
      const snapshot = await provider.fetchRosterHistory({ teamExternalId: team.pageId });
      if (Date.now() >= deadline) throw new Error("Pesquisa Liquipedia adiada antes da gravação por limite de tempo.");
      const { data, error } = await db.rpc("store_liquipedia_roster_snapshot", {
        p_job_token: lease.token, p_team_id: team.teamId, p_snapshot: liquipediaSnapshotPayload(snapshot),
      });
      if (error || !data?.snapshot_id) throw new Error("Falha ao gravar revisão Liquipedia atomicamente.");
      result.entriesStored += Number(data.entries_inserted ?? 0);
      result.resolvedEntriesStored += Math.max(0, Number(data.entries_inserted ?? 0) - Number(data.unmapped_players ?? 0));
      result.playersCreated += Number(data.players_created ?? 0);
      result.unresolvedEntries += Number(data.unmapped_players ?? 0);
      if (snapshot.parseStatus === "unsupported") result.issues.push("Formato de elenco não suportado; nenhuma passagem inferida.");
    }
    result.message = !mapped.length ? "Nenhuma equipe das próximas 48h possui vínculo Liquipedia revisado; nenhuma chamada enviada." :
      !todo.length ? "Históricos Liquipedia disponíveis em cache; nenhuma chamada enviada." :
      `Pesquisa Liquipedia: ${result.entriesStored} passagens registradas; ${result.unresolvedEntries} sem identidade de jogador resolvida.`;
    if (result.issues.length) result.status = "partial";
  } catch (error) {
    result.status = result.entriesStored ? "partial" : "error";
    result.message = error instanceof Error ? error.message.slice(0, 180) : "Falha na pesquisa Liquipedia.";
    result.issues.push(result.message);
  } finally {
    result.requests = provider?.requests ?? 0;
    const { data, error } = await db.rpc("finish_liquipedia_roster_job", {
      p_token: lease.token, p_status: result.status, p_details: { ...result, scope: "upcoming_48h_research_only", modelUsed: false },
      p_error: result.issues.join("; ").slice(0, 1000) || null,
    });
    if (error || data?.finished !== true || data.status === "error") {
      result.status = "error"; result.message = "Pesquisa Liquipedia não foi concluída; consulte o registro administrativo.";
    }
  }
  return result;
}
