import { Wifi, WifiOff } from "lucide-react";
import type { BotPickVisual } from "@/lib/bot-pick-presentation";
import { PUBLICATION_LABEL, publicationTitleForLabel } from "@/lib/publication-state";

const PUBLICATION_TEXTS = new Set<string>(Object.values(PUBLICATION_LABEL));
const NEUTRAL_TITLE = "Nenhuma equipe selecionada antes do jogo";
/** The bot cell without a pick shows the fixture's publication state (audit Z3): loading, failed,
 * waiting for the window or the record, and each kind of recorded abstention read differently, so a
 * game is never "skipped" by mistake (designer review round 6). Unknown text falls back to "Skippar". */
export function pendingFallback(pickPending: string | null | undefined): string | undefined {
  return pickPending && PUBLICATION_TEXTS.has(pickPending) ? pickPending : undefined;
}

/** Same compact neon signal everywhere: cards, live list and ledger.
 * The icon represents a recorded model probability, NOT network connectivity
 * or a claim that the probability is calibrated.
 */
export function BotPickSignal({
  visual, compact = false, fallback, fill = false,
}:{
  visual: BotPickVisual | null | undefined;
  compact?: boolean;
  /** The publication state's short text (`pendingFallback`) or another caller label. Without one the
   * cell reads "Skippar" with a neutral title: the history lists and the catalog cards that land here
   * know nothing about the cause, so they never claim one (review of audit Z3). */
  fallback?: string | undefined;
  /** Use the full available column width while keeping probability visible. */
  fill?: boolean;
}) {
  if (!visual) return <span className="text-xs font-medium text-muted-foreground"
    title={fallback === undefined ? NEUTRAL_TITLE : publicationTitleForLabel(fallback) ?? fallback}>{fallback ?? "Skippar"}</span>;
  // One pick per fixture, one look (owner-requested 2026-11-06): whatever tier
  // or model produced it, the card shows just "the 7x pick" in the same style.
  const valid = visual.percent !== null && Number.isFinite(visual.percent) &&
    visual.percent > 0 && visual.percent < 100;
  return (
    <span className={"inline-flex min-w-0 max-w-full flex-col items-start gap-0.5 " + (fill ? "w-full" : "")} title={visual.title}
      data-bot-signal={visual.kind}>
      <span className={"inline-flex min-w-0 max-w-full items-center gap-1.5 " + (fill ? "w-full" : "")}><span className={
        "min-w-0 truncate font-display font-extrabold text-[#39FF88] drop-shadow-[0_0_7px_rgba(57,255,136,0.35)] " +
        // 16px/800 everywhere (designer v1): the pick team and its % are the heaviest text of
        // the card, above the kickoff time (14px/600) and the "Palpitar" button (14px/600).
        (fill ? "flex-1 " : "") + "text-base leading-tight"
      } title={visual.name}>{visual.name}</span>
      {valid ? (
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-base font-extrabold leading-tight tabular-nums text-[#74FFB0]"
          aria-label={"Estimativa registrada: " + visual.percent!.toLocaleString("pt-BR") + " por cento"}>
          <Wifi className="size-4 shrink-0" aria-hidden="true"/>
          {visual.percent!.toLocaleString("pt-BR",{maximumFractionDigits:1})}%
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"
          title="Sem probabilidade registrada pelo modelo" aria-label="Sem probabilidade registrada">
          <WifiOff className="size-3" aria-hidden="true"/>
          <span>—</span>
        </span>
      )}
      </span>
      <span className={"block max-w-full text-[9px] font-medium " + (visual.kind === "lean" ? "text-muted-foreground " : "text-success ") + (fill ? "w-full truncate" : "")}>
        {visual.kind === "lean" ? "Palpite 7x · inclinação (baixa confiança)" : "Palpite Qualificado por 7x"}</span>
      <span className="sr-only">{visual.title}</span>
    </span>
  );
}
