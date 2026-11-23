import { BOT_PICKS_PAUSED } from "./bot-pause";
/**
 * Publication state of ONE fixture (audit Z3, 2026-11-14): the single answer every surface gives to
 * "does the 7x have an official pick here and, if not, why?". Before, every gap read "Skippar" or
 * "Abstenção · evidência insuficiente", so a fixture still outside the recording window, a failed
 * odds read and a decided abstention looked the same, and the owner read a waiting fixture as
 * "the bot found no evidence". Only a RECORDED ledger pick is the official pick (R18); a model
 * candidate is never presented as one, and the side of a recorded abstention (kept in
 * `inputs.marketGate` for audit) never reaches this module.
 *
 * Pure and client-safe. The recorder's windows are mirrored here and pinned equal to
 * `pregame-opinions.server.ts` in publication-state.test.ts.
 */

/** = OPINION_RECORD_WINDOW_MS (p9): a fixture is recorded only from T-3h. */
export const PUBLICATION_RECORD_WINDOW_MS = 3 * 3600_000;
/** = OPINION_ABSTAIN_DEFER_MS (p8/p10): waits for an odd or a missing model input end at T-1h. */
export const PUBLICATION_DEADLINE_MS = 1 * 3600_000;
/** The recorder never writes in the last minute before kickoff (`gt(scheduled_at, now + 60 s)`). */
export const PUBLICATION_LAST_WRITE_MS = 60_000;

/** `unrecorded`: an abstention recorded before policy p10 (2026-11-13), whose row does not say whether a
 * model input was missing (`inputs.unavailable` absent): its reason is unknown, never "decided". */
export type AbstentionCause = "no_polymarket_odd" | "unavailable" | "decided" | "unrecorded";
/** What the fixture's ledger row says. No side: an abstention's model side is audit-only.
 * `superseded`: the fixture HAS a row, recorded with a team that has since been replaced; the recorder
 * never writes the fixture again (one row per match) and that row is never resolved (R16), so the
 * fixture is not "waiting" for anything (review of audit Z3, 2026-11-14). */
export type LedgerState =
  | { kind: "pick" }
  | { kind: "abstained"; cause: AbstentionCause; unavailable: string[] }
  | { kind: "superseded" };

const MODEL_INPUTS = new Set(["ml", "ensemble", "elo"]);

/** Ledger state of a row (server: full `inputs`; browser: the flattened `gateReason`/`unavailable`). */
export function ledgerStateFromRow(
  row: { picked_team_id: string | null; outcome?: string | null; inputs?: unknown } | null | undefined,
  countedPick: boolean,
): LedgerState | null {
  if (!row || row.outcome === "void") return null;
  if (countedPick) return { kind: "pick" };
  // A picked row that does not count (legacy tier, integrity failure) is not an official answer.
  if (row.picked_team_id) return null;
  const inputs = row.inputs && typeof row.inputs === "object" && !Array.isArray(row.inputs) ? row.inputs as Record<string, unknown> : {};
  const gate = inputs["marketGate"] && typeof inputs["marketGate"] === "object" ? (inputs["marketGate"] as Record<string, unknown>)["reason"] : inputs["gateReason"];
  const unavailable = Array.isArray(inputs["unavailable"])
    ? (inputs["unavailable"] as unknown[]).filter((x): x is string => typeof x === "string" && MODEL_INPUTS.has(x)) : [];
  const cause: AbstentionCause = gate === "no_polymarket_odd" ? "no_polymarket_odd" : unavailable.length ? "unavailable"
    : Array.isArray(inputs["unavailable"]) ? "decided" : "unrecorded";
  return { kind: "abstained", cause, unavailable };
}

export type PublicationState =
  | "pick"
  | "waiting_window"
  | "waiting_record"
  | "price_read_failed"
  | "abstained_no_odd"
  | "abstained_unavailable"
  | "abstained_decided"
  | "abstained_unrecorded"
  | "superseded"
  | "loading"
  | "unavailable"
  | "no_record"
  | "paused"
  | "not_applicable";

export function publicationState(x: {
  /** `botPickVisual` returned the recorded ledger pick. */
  hasPick: boolean;
  /** Pregame fixture with both teams known (`pregamePickEligible`). */
  applicable: boolean;
  kickoffMs: number;
  now: number;
  /** The ledger state read with the fixture's reading (dossier and/or open opinions). */
  ledger: LedgerState | null | undefined;
  /** A reading of the fixture arrived (the dossier, or the ledger entry of the board). */
  read: boolean;
  /** That reading is still in flight. */
  loading: boolean;
  /** The odds read of this fixture failed (audit Z1); never an absence. */
  priceReadFailed?: boolean;
  /** Policy p14 pause; defaults to `BOT_PICKS_PAUSED` (tests of the other states pass false). */
  paused?: boolean;
}): PublicationState {
  if (x.hasPick) return "pick";
  if (!x.applicable) return "not_applicable";
  if (x.ledger?.kind === "abstained")
    return x.ledger.cause === "no_polymarket_odd" ? "abstained_no_odd" : x.ledger.cause === "unavailable" ? "abstained_unavailable"
      : x.ledger.cause === "unrecorded" ? "abstained_unrecorded" : "abstained_decided";
  if (x.ledger?.kind === "superseded") return "superseded";
  if (x.paused ?? BOT_PICKS_PAUSED) return "paused";
  if (!x.read) return x.loading ? "loading" : "unavailable";
  const left = x.kickoffMs - x.now;
  if (!Number.isFinite(left)) return "not_applicable";
  if (left <= PUBLICATION_LAST_WRITE_MS) return "no_record";
  if (left > PUBLICATION_RECORD_WINDOW_MS) return "waiting_window";
  if (x.priceReadFailed) return "price_read_failed";
  return "waiting_record";
}

/** Short pt-BR text of the bot cell (<= 22 characters: it shares the 360 px card line). */
export const PUBLICATION_LABEL: Record<Exclude<PublicationState, "pick">, string> = {
  waiting_window: "Aguardando janela",
  waiting_record: "Aguardando registro",
  price_read_failed: "Falha na leitura de odds",
  abstained_no_odd: "Sem odd · sem palpite",
  abstained_unavailable: "Modelo indisponível",
  abstained_decided: "Skippar",
  abstained_unrecorded: "Abstenção sem motivo",
  superseded: "Equipe trocada",
  loading: "Analisando histórico…",
  unavailable: "Análise indisponível",
  no_record: "Sem palpite registrado",
  paused: "Bot pausado",
  not_applicable: "—",
};

const INPUT_NAME: Record<string, string> = { ml: "ML", ensemble: "ensemble", elo: "Elo" };

/** Full pt-BR explanation (tooltip and match page). */
export function publicationTitle(state: Exclude<PublicationState, "pick">, ledger?: LedgerState | null): string {
  switch (state) {
    case "waiting_window": return "O bot registra o palpite a partir de 3 h antes do início. Ainda não é uma abstenção.";
    case "waiting_record": return "Dentro da janela de 3 h: o palpite é registrado quando houver odd verificada na Polymarket e todos os modelos; prazo: 1 h antes do início. Ainda não é uma abstenção.";
    case "price_read_failed": return "Falha temporária na leitura de odds da Polymarket; o bot tenta de novo no próximo ciclo. Não é uma abstenção.";
    case "abstained_no_odd": return "Abstenção registrada: sem odd verificada na Polymarket até 1 h antes. O bot só registra palpite com odd real.";
    case "abstained_unavailable": {
      const names = ledger?.kind === "abstained" ? ledger.unavailable.map(n => INPUT_NAME[n] ?? n) : [];
      return "Abstenção registrada com modelo indisponível" + (names.length ? " (" + names.join(", ") + ")" : "") + " até 1 h antes.";
    }
    // Rows before policy p10 do not say whether a model was missing: never claim they all were.
    case "abstained_decided": return "Abstenção registrada: nenhum lado passou os limites do palpite.";
    case "abstained_unrecorded": return "Abstenção registrada antes da política p10 (13/11): o registro não guarda se faltava algum modelo, então o motivo exato não é conhecido.";
    case "superseded": return "O registro pré-jogo deste confronto foi feito com outra equipe; ele não conta e o bot não registra o jogo de novo.";
    case "loading": return "Carregando a análise; não é uma abstenção.";
    case "unavailable": return "Não foi possível carregar a análise agora; não é uma abstenção.";
    case "no_record": return "Nenhum palpite foi registrado antes do início.";
    case "paused": return "O bot de palpites está pausado desde 23/11 (decisão do dono): nenhum palpite novo é registrado. Os palpites já registrados continuam valendo e são liquidados normalmente.";
    case "not_applicable": return "Sem leitura pré-jogo para este confronto.";
  }
}

/** Label -> title, for components that only receive the short text. */
export function publicationTitleForLabel(label: string): string | null {
  for (const [state, text] of Object.entries(PUBLICATION_LABEL)) if (text === label) return publicationTitle(state as Exclude<PublicationState, "pick">);
  return null;
}
