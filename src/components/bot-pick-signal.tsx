import { Wifi, WifiOff } from "lucide-react";
import type { BotPickVisual } from "@/lib/bot-pick-presentation";

/** Same compact neon signal everywhere: cards, live list and ledger.
 * The icon represents a recorded model probability, NOT network connectivity
 * or a claim that the probability is calibrated.
 */
export function BotPickSignal({
  visual, compact = false, fallback = "—",
}:{
  visual: BotPickVisual | null | undefined;
  compact?: boolean;
  fallback?: string;
}) {
  if (!visual) return <span className="text-xs font-medium text-muted-foreground" title="Nenhuma equipe selecionada antes do jogo">{fallback}</span>;
  const valid = visual.percent !== null && Number.isFinite(visual.percent) &&
    visual.percent > 0 && visual.percent < 100;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2" title={visual.title}
      data-bot-signal={visual.kind}>
      <span className={
        "min-w-0 truncate font-display font-extrabold text-[#39FF88] " +
        "drop-shadow-[0_0_7px_rgba(57,255,136,0.35)] " +
        (compact ? "text-xs" : "text-sm")
      }>{visual.name}</span>
      {valid ? (
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-bold tabular-nums text-[#74FFB0]"
          aria-label={"Estimativa registrada: " + visual.percent!.toLocaleString("pt-BR") + " por cento"}>
          <Wifi className="size-3.5 shrink-0" aria-hidden="true"/>
          {visual.percent!.toLocaleString("pt-BR",{maximumFractionDigits:1})}%
        </span>
      ) : (
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground"
          title="Palpite registrado sem probabilidade numérica validada" aria-label="Probabilidade indisponível">
          <WifiOff className="size-3" aria-hidden="true"/>
          <span>Sem %</span>
        </span>
      )}
      <span className="sr-only">{visual.title}</span>
    </span>
  );
}
