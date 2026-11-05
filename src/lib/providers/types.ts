/**
 * Contrato comum dos provedores de dados de CS2.
 * Cada provedor é independente; o registro decide prioridade e disponibilidade.
 * Implementações rodam apenas no servidor (credenciais nunca vão ao navegador).
 */
import type { SeriesFormat } from "@/lib/engine/series";

export type ProviderCapability =
  | "upcoming_matches"
  | "results"
  | "teams"
  | "rosters"
  | "tournaments"
  | "team_stats"
  | "player_stats"
  | "rankings"
  | "live"
  | "web_pages";

export interface Provenance {
  sourceId: string;
  sourceUrl: string | null;
  fetchedAt: string; // ISO UTC
}

export interface NormalizedTeam extends Provenance {
  externalId: string;
  name: string;
  shortName: string | null;
  country: string | null;
  logoUrl: string | null;
}

export interface NormalizedMatch extends Provenance {
  externalId: string;
  tournament: { externalId: string; name: string; tier: string | null } | null;
  stage?: string | null; // Source-defined group/phase, separate from the competition title.
  team1: NormalizedTeam | null;
  team2: NormalizedTeam | null;
  scheduledAt: string | null; // ISO UTC
  format: SeriesFormat | null;
  status: "upcoming" | "live" | "finished" | "cancelled" | "postponed";
  team1Score: number | null;
  team2Score: number | null;
  isLan: boolean | null;
}

export interface CS2DataProvider {
  id: string;
  capabilities: ProviderCapability[];
  /** true apenas quando há código real de integração para este provedor. */
  implemented: boolean;
  fetchUpcomingMatches?(opts: { from: string; to: string }): Promise<NormalizedMatch[]>;
  fetchResults?(opts: { from: string; to: string }): Promise<NormalizedMatch[]>;
  /** Research history only; effective dates never imply historical availability. */
  fetchRosterHistory?(opts: { teamExternalId: string }): Promise<NormalizedRosterHistory>;
}

export type RosterHistoryDate = { date: string | null; precision: "day" | "month" | "year" | "unknown" | "ambiguous"; raw: string | null };
export type RosterHistoryEntry = {
  entryIndex: number; playerExternalId: string | null; playerTitle: string;
  role: string; rosterStatus: string;
  joined: RosterHistoryDate; left: RosterHistoryDate; inactive: RosterHistoryDate; dateIssues: string[];
};
export interface NormalizedRosterHistory extends Provenance {
  teamExternalId: string; pageTitle: string; revisionId: string; revisionAt: string;
  contentHash: string; parserVersion: string; parseStatus: "ok" | "empty" | "unsupported";
  entries: RosterHistoryEntry[];
}

export class ProviderNotImplementedError extends Error {
  constructor(providerId: string) {
    super(`O provedor "${providerId}" ainda não possui integração implementada.`);
    this.name = "ProviderNotImplementedError";
  }
}
