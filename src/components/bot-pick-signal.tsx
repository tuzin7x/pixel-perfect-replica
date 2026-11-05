import { Wifi, WifiOff } from "lucide-react";
import type { BotPickVisual } from "@/lib/bot-pick-presentation";
import {pickProbabilityBand,PICK_PROBABILITY_BAND_LABELS} from "@/lib/engine/transparent-assessment";

/** Same compact neon signal everywhere: cards, live list and ledger.
 * The icon represents a recorded model probability, NOT network connectivity
 * or a claim that the probability is calibrated.
 */
export function BotPickSignal({
  visual, compact = false, fallback = "Skippar",
}:{
  visual: BotPickVisual | null | undefined;
  compact?: boolean;
  fallback?: string;
}) {
  if (!visual) return <span className="text-xs font-medium text-muted-foreground" title="Nenhuma equipe selecionada antes do jogo">{fallback}</span>;
  const official = visual.kind === "validated";
  const high = visual.kind === "consensus";
  const ml = visual.kind === "ml";
  const band = !official && (visual.kind === "moderate" || visual.kind === "frozen")
    ?pickProbabilityBand(visual.recordedProbability):null;
  const bandHint="Faixa da probabilidade pré-jogo gravada; não é nível de evidência ou validação do modelo.";
  const status = official ? "Palpite Qualificado por 7x" : high ? (visual.elite ? "ELITE · 2 MODELOS ≥70%" : "ALTA CONFIANÇA · 2 MODELOS") : ml ? "🧠 PALPITE ML" : visual.kind === "moderate"
    ?band?PICK_PROBABILITY_BAND_LABELS[band]:"PALPITE MODERADO"
    :visual.kind === "frozen" ? "REGISTRO PRÉ-JOGO" : "TENDÊNCIA EXPERIMENTAL";
  const valid = visual.percent !== null && Number.isFinite(visual.percent) &&
    visual.percent > 0 && visual.percent < 100;
  return (
    <span className="inline-flex min-w-0 max-w-full flex-col items-start gap-0.5" title={visual.title}
      data-bot-signal={visual.kind}>
      <span className="inline-flex min-w-0 items-center gap-2"><span className={
        "min-w-0 truncate font-display font-extrabold " +
        (official ? "text-[#39FF88] drop-shadow-[0_0_7px_rgba(57,255,136,0.35)] " : high ? "text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.55)] " : ml ? "text-fuchsia-300 drop-shadow-[0_0_8px_rgba(232,121,249,0.5)] " : "text-amber-400 ") +
        (compact ? "text-xs" : "text-sm")
      }>{visual.name}</span>
      {valid ? (
        <span className={"inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-bold tabular-nums " + (official ? "text-[#74FFB0]" : high ? "text-cyan-300" : ml ? "text-fuchsia-300" : "text-amber-400")}
          aria-label={"Estimativa registrada: " + visual.percent!.toLocaleString("pt-BR") + " por cento"}>
          <Wifi className="size-3.5 shrink-0" aria-hidden="true"/>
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
      {official ? <span className="block text-[9px] font-medium text-emerald-400/80" aria-label={status}>{status}</span> : high ? <span className="block text-[9px] font-bold tracking-wide text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.6)]" aria-label={status}>{visual.elite ? "⚡⚡" : "⚡"} {status}</span> : ml ? <span className="block text-[9px] font-bold tracking-wide text-fuchsia-300" aria-label={status}>{status}</span> : <span className="shrink-0 text-[9px] text-amber-400" aria-label={status} title={band?bandHint:undefined}>{status}</span>}
      {visual.kind === "frozen" && band && <span className="text-[9px] text-amber-400"
        title={bandHint}>
        {PICK_PROBABILITY_BAND_LABELS[band]}
      </span>}
      <span className="sr-only">{visual.title}</span>
    </span>
  );
}
