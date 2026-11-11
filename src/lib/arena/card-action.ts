/**
 * What a match card offers for the Prediction Arena. Pure and tested.
 * Openness comes ONLY from `arenaPickWindow` (the same rule the server and the
 * DB trigger `guard_arena_pick` enforce), so a card never offers a pick the
 * backend would refuse, and never hides one it would accept. The bot's pick and
 * its evidence level play no role. Since ledger v3 (owner, 2026-11-11) the fixture stays
 * open while it is live, and a fixture without a Polymarket odd offers no pick.
 */
import { arenaPickWindow, type ArenaPickableMatch } from "@/lib/arena/ledger-rules";

export type ArenaCardAction =
  | { kind: "open"; live: boolean }
  | { kind: "picked"; teamName: string }
  | { kind: "closed"; reason: string };

export function arenaCardAction(
  m: ArenaPickableMatch,
  now: number,
  myPickTeamName?: string | null,
  /** Ledger v3: `false` = the fixture has no Polymarket odd right now (the server refuses the pick). */
  hasOdd?: boolean,
): ArenaCardAction {
  if (myPickTeamName) return { kind: "picked", teamName: myPickTeamName };
  const w = arenaPickWindow(m, now);
  if (w.open && hasOdd === false) return { kind: "closed", reason: "Sem odd na Polymarket · sem palpite" };
  if (w.open) return { kind: "open", live: w.live };
  return { kind: "closed", reason: closedReason(m, now) };
}

/** Short card text; the match page shows the long `arenaPickWindow` reason. */
function closedReason(m: ArenaPickableMatch, now: number): string {
  switch (m.status) {
    case "finished":
      return "Encerrada · palpites fechados";
    case "cancelled":
      return "Cancelada · sem palpites";
    case "postponed":
      return "Remarcada · aguardando agenda oficial";
  }
  if (m.status !== "upcoming") return "Palpites indisponíveis";
  if (!m.team1_id || !m.team2_id || m.team1_id === m.team2_id) return "Equipes a definir";
  const at = m.scheduled_at ? Date.parse(m.scheduled_at) : NaN;
  if (!Number.isFinite(at)) return "Horário a confirmar";
  const f = (m.format ?? "").toUpperCase();
  if (f !== "BO1" && f !== "BO3" && f !== "BO5") return "Formato a confirmar";
  return "Palpites indisponíveis";
}

/**
 * Risk label when the 7x Bot pick is the market underdog. The bot's leans
 * have no calibrated probability, so a long price on its side is NOT value
 * or edge — it means the market disagrees. Null when there is nothing to warn.
 */
export function underdogPickNote(
  pickSide: "team1" | "team2" | null,
  odds: { odds1: number; odds2: number } | null,
  hasModelProbability: boolean,
): { short: string; long: string } | null {
  if (!pickSide || !odds) return null;
  const mine = pickSide === "team1" ? odds.odds1 : odds.odds2;
  const other = pickSide === "team1" ? odds.odds2 : odds.odds1;
  if (!(mine > 1) || !(other > 1) || mine <= other) return null;
  const implied = Math.round(((1 / mine) / (1 / mine + 1 / other)) * 100);
  return {
    short: "Mercado contra o palpite",
    long:
      `O mercado dá cerca de ${implied}% ao time do palpite (odd alta = azarão). ` +
      (hasModelProbability
        ? "Odd alta não é vantagem por si só."
        : "O 7x Bot não tem probabilidade calibrada aqui, então não há cálculo de valor ou edge."),
  };
}

/** User-facing message for a failed pick request (auth/network called out). */
export function arenaPickErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/unauthori[sz]ed|401|jwt|session|not authenticated/i.test(msg))
    return "Sua sessão expirou. Entre novamente para registrar o palpite.";
  if (e instanceof TypeError || /failed to fetch|network|load failed|fetch failed/i.test(msg))
    return "Sem conexão com o servidor. Nada foi registrado; tente de novo.";
  return msg || "Não foi possível registrar o palpite.";
}
