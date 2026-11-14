/**
 * The five axes of a fixture's reading, kept apart (audit Z4, 2026-11-14). The owner read "o bot não
 * palpita por falta de evidência" because coverage, integrity, the evidence of a choice, the statistical
 * edge and the publication state were folded into one "Skippar"/"evidência insuficiente" line. Each axis
 * here answers ONE question and never borrows another's words:
 *  1. coverage    - how many raw sources exist for the two teams (counts only, never a %-to-win);
 *  2. integrity   - is there a usable forecast recorded before kickoff, and is its model approved;
 *  3. choice      - the 0-3 evidence grade of a CHOSEN side (no side = not applicable, not "no data");
 *  4. edge        - what the recorded forecast says, against the pick limits; not evaluated without it;
 *  5. publication - the ledger / publication state (`publication-state.ts`).
 * Display only: nothing here chooses a side, a tier or a gate (R18, R25). Pure, client-safe.
 */
import type { PregameInsight } from "./engine/pregame";
import { MODERATE_MIN_SERIES } from "./engine/transparent-assessment";

export type EvidenceAxis = { id: "coverage" | "integrity" | "choice" | "edge" | "publication"; label: string; value: string };

const pct = (p: number) => (Math.round(p * 1000) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";

export function evidenceAxes(insight: PregameInsight, publication: string): EvidenceAxis[] {
  const c = insight.coverage;
  const available = c ? c.factors.filter(f => f.status === "available").length : 0;
  const coverage = c ? available + " de " + c.factors.length + " fontes disponíveis (" + c.coveragePct + "% de cobertura bruta)" : "não calculada";

  const a = insight.assessment;
  const modelFactor = c?.factors.find(f => f.id === "model");
  const integrity = a?.kind === "recorded_model"
    ? "previsão gravada antes do jogo · " + (a.validatedModel ? "modelo validado" : "modelo ainda não validado")
    : modelFactor?.status === "missing" ? modelFactor.detail.charAt(0).toLowerCase() + modelFactor.detail.slice(1)
    : "sem previsão registrada";

  const frozen = insight.frozenBotPick;
  const side = a?.botViews.find(v => v.mode === "ai")?.side ?? null;
  const choice = frozen?.basis ? "palpite registrado (congelado no ledger)"
    : side ? (a?.evidenceGrade?.label ?? "sem nível") + " para o candidato do modelo (não registrado)"
    // Review 2026-11-14: with a short history (R15, the cut of `assessPregame`) the missing side IS partly
    // a lack of team data, so the axis no longer claims the opposite next to "Histórico curto".
    : "sem lado escolhido: não se aplica (" + (Math.min(insight.form1.played, insight.form2.played) < MODERATE_MIN_SERIES
      ? "histórico curto: menos de " + MODERATE_MIN_SERIES + " séries de uma equipe" : "não é falta de fontes") + ")";

  const edge = frozen?.basis && frozen.percent != null ? pct(frozen.percent / 100) + " registrado para o lado do palpite"
    : a?.kind === "recorded_model" ? "previsão registrada: " + pct(Math.max(a.probability1, 1 - a.probability1)) +
      " para o lado mais provável (limites do palpite: 58%, 60% e 65%)"
    : "não avaliada: sem previsão registrada do modelo";

  return [
    { id: "coverage", label: "Cobertura", value: coverage },
    { id: "integrity", label: "Integridade", value: integrity },
    { id: "choice", label: "Evidência da escolha", value: choice },
    { id: "edge", label: "Vantagem estatística", value: edge },
    { id: "publication", label: "Publicação", value: publication },
  ];
}
