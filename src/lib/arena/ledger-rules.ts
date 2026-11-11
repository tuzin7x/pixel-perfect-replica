/**
 * Prediction Arena ledger v1 — pure rules (tested). Mirrors the DB trigger
 * `guard_arena_pick()` (migration 0014), which is the enforcement point;
 * these give instant feedback and drive settlement decisions.
 *
 * Units are VIRTUAL: no money, deposit, withdrawal or external bet exists.
 * v1 has no licensed odds source, so every pick is recorded "sem odds" and
 * no profit/ROI is computed.
 */
import { marketCell } from "@/lib/board-view";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import {
  officialWinner,
  pickSettlementDecision,
  type PickSettlementDecision,
  type SettlementMatch,
} from "@/lib/engine/settlement";

export const ARENA_LEDGER_VERSION = "arena-ledger-v3";
/** v3 (owner, 2026-11-11): a pick needs a real Polymarket odd read by the server at that moment
 * (no odd = no pick; the old fixed 2,00 is gone) and stays open while the series is LIVE. A
 * live pick is refused when the market already treats the series as decided. */
export const ARENA_LIVE_MIN_ODD = 1.05;
/** Quick-pick stake chips in virtual Coins; any whole amount 1..ARENA_MAX_STAKE up to the balance is accepted (migration 0032). */
export const ARENA_STAKES = [10, 50, 100, 500, 1000] as const;
export const ARENA_MAX_STAKE = 1_000_000;
export const ARENA_DAILY_LIMIT = 60;
export type ArenaOutcome = "pending" | "won" | "lost" | "void";

export type ArenaPickableMatch = {
  status: string;
  scheduled_at: string | null;
  format?: string | null;
  team1_id: string | null;
  team2_id: string | null;
};

/** Whether the fixture is still open for a pick at `now` (server repeats it). */
export function arenaPickWindow(
  m: ArenaPickableMatch | null | undefined,
  now = Date.now(),
): { open: true; live: boolean } | { open: false; reason: string } {
  if (!m) return { open: false, reason: "Partida não encontrada." };
  if (m.status !== "upcoming" && m.status !== "live")
    return {
      open: false,
      reason: m.status === "finished" ? "Partida encerrada: palpites fechados."
        : "Esta partida não está agendada nem ao vivo: palpites indisponíveis.",
    };
  const at = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
  if (!Number.isFinite(at))
    return { open: false, reason: "Sem horário oficial confirmado: palpites indisponíveis." };
  if (!m.team1_id || !m.team2_id || m.team1_id === m.team2_id)
    return { open: false, reason: "Equipes ainda não confirmadas." };
  const f = (m.format ?? "").toUpperCase();
  if (f !== "BO1" && f !== "BO3" && f !== "BO5")
    return { open: false, reason: "Formato da série não confirmado." };
  return { open: true, live: m.status === "live" || now >= at };
}

/** A pick recorded at or after the kickoff it snapshotted is a LIVE pick (ledger v3 only). */
export function arenaLivePick(p: { rules_version?: string | null; created_at: string; scheduled_at: string }): boolean {
  return p.rules_version === ARENA_LEDGER_VERSION && Date.parse(p.created_at) >= Date.parse(p.scheduled_at);
}

export function isValidIdempotencyKey(k: unknown): k is string {
  return typeof k === "string" && /^[A-Za-z0-9-]{16,64}$/.test(k);
}

export function isValidStake(s: unknown): s is number {
  return typeof s === "number" && Number.isInteger(s) && s >= 1 && s <= ARENA_MAX_STAKE;
}

/** A virtual pick only carries a real Polymarket price if the observation
 * is fresh, tradeable, linked to the exact fixture, and belongs to the chosen
 * team. Persist the ORIGINAL observation timestamp, never the insert time.
 * The database trigger independently checks the capture time and price.
 */
export function arenaMarketSnapshot(
  quote: QuoteResult | null | undefined,
  fixtureId: string,
  pickedTeamId: string,
  team1Id: string | null,
  team2Id: string | null,
  now: number,
): { odds: number | null; capturedAt: string | null } {
  const none = { odds: null, capturedAt: null };
  if (!quote || !team1Id || !team2Id || team1Id === team2Id ||
      (pickedTeamId !== team1Id && pickedTeamId !== team2Id) ||
      !quote.tradeable) return none;
  const capturedMs = Date.parse(quote.capturedAt);
  if (!Number.isFinite(capturedMs) || capturedMs > now + 5_000 ||
      now - capturedMs > 3 * 60_000) return none;
  const cell = marketCell(quote, fixtureId, now);
  if (cell.kind !== "odds") return none;
  const odd = pickedTeamId === team1Id ? cell.odds1 : cell.odds2;
  if (!Number.isFinite(odd) || odd <= 1 || odd > 100) return none;
  return { odds: odd, capturedAt: quote.capturedAt };
}

/** Settlement for a recorded arena pick; reuses the official-result rules. */
export function arenaSettlement(
  pick: {
    picked_team_id: string;
    scheduled_at: string;
    created_at: string;
    team1_id: string;
    team2_id: string;
    rules_version?: string | null;
  },
  match: SettlementMatch,
):
  | { action: "wait"; reason: string }
  | { action: "void"; reason: string }
  | { action: "settle"; outcome: "won" | "lost"; winnerTeamId: string } {
  // Ledger v3: a live pick belongs to the fixture itself, not to a kickoff time (the provider
  // rewrites the start while the series runs): same two teams + official result decide it.
  if (arenaLivePick(pick)) {
    if (match.status === "cancelled") return { action: "void", reason: "cancelled" };
    const a = pick.team1_id, b = pick.team2_id;
    if (!match.team1_id || !match.team2_id) return { action: "wait", reason: "no_result" };
    if (!((match.team1_id === a && match.team2_id === b) || (match.team1_id === b && match.team2_id === a)) ||
        ![a, b].includes(pick.picked_team_id))
      return { action: "void", reason: "team_reassigned" };
    if (match.status !== "finished") return { action: "wait", reason: "no_result" };
    const w = officialWinner(match);
    return w ? { action: "settle", winnerTeamId: w, outcome: w === pick.picked_team_id ? "won" : "lost" }
      : { action: "wait", reason: "no_result" };
  }
  // Older ledgers: a pick recorded at/after the official kickoff can never be scored.
  if (Date.parse(pick.created_at) >= Date.parse(pick.scheduled_at))
    return { action: "void", reason: "recorded_after_kickoff" };
  const d: PickSettlementDecision = pickSettlementDecision(
    {
      predicted_team_id: pick.picked_team_id,
      scheduled_at: pick.scheduled_at,
      created_at: pick.created_at,
      team1_id: pick.team1_id,
      team2_id: pick.team2_id,
    },
    match,
  );
  if (d.action !== "settle") return d;
  return {
    action: "settle",
    winnerTeamId: d.winnerTeamId,
    outcome: d.winnerTeamId === pick.picked_team_id ? "won" : "lost",
  };
}

const ERRORS: Record<string, string> = {
  arena_match_unknown: "Partida não encontrada.",
  arena_match_closed: "Esta partida não aceita mais palpites.",
  arena_cutoff_passed: "Palpites encerrados 5 minutos antes do início.",
  arena_no_odds: "Sem odd na Polymarket para este jogo agora: palpite indisponível. Tente de novo quando houver preço.",
  arena_market_decided: "O mercado já trata esta partida como decidida: palpite indisponível.",
  arena_match_teams_unknown: "Equipes ainda não confirmadas.",
  arena_match_format_unknown: "Formato da série não confirmado.",
  arena_team_not_in_match: "Essa equipe não está nesta partida.",
  arena_daily_limit: `Limite de ${ARENA_DAILY_LIMIT} palpites em 24 horas atingido.`,
  arena_pick_immutable: "Palpite registrado não pode ser alterado.",
  arena_insufficient_coins: "Coins insuficientes para essa aposta virtual.",
  arena_stake_invalid: "Aposte um número inteiro de Coins (mínimo 1).",
  arena_picks_one_per_match: "Você já registrou um palpite para esta partida.",
};

/** Maps DB errors to pt-BR without leaking internals. */
export function arenaPickErrorMessage(
  e: { message?: string; code?: string } | null | undefined,
): string {
  const msg = e?.message ?? "";
  for (const [k, v] of Object.entries(ERRORS)) if (msg.includes(k)) return v;
  if (e?.code === "42501" || /row-level security/i.test(msg))
    return "Sem permissão para registrar este palpite.";
  return "Não foi possível registrar o palpite. Tente novamente.";
}

export const OUTCOME_LABEL: Record<ArenaOutcome, string> = {
  pending: "Pendente",
  won: "Vitória",
  lost: "Derrota",
  void: "Anulado",
};
export const SETTLE_REASON_LABEL: Record<string, string> = {
  official_result: "Placar oficial",
  cancelled: "Partida cancelada",
  kickoff_changed: "Horário oficial mudou",
  team_reassigned: "Adversário trocado",
  recorded_after_kickoff: "Registrado após o início",
};
