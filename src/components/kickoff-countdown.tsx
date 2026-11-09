import {Timer} from "lucide-react";
import {formatCountdown} from "@/lib/schedule-board";
import {useNow} from "@/lib/use-now";

/**
 * Ticks once per second in its own component, so only this text re-renders.
 * Reaching zero NEVER means live: it waits for the provider's live signal.
 */
export function KickoffCountdown({kickoff,unconfirmedSource}:{
  kickoff:string|null;unconfirmedSource?:boolean;
}){
  const now=useNow(1000);
  const at=kickoff?Date.parse(kickoff):NaN;
  if(!Number.isFinite(at))return <span className="text-[11px] font-semibold text-warning">Horário a confirmar</span>;
  if(now===null)return <span className="font-mono text-[11px] text-muted-foreground">--:--</span>;
  const text=countdownLabel(at-now);
  return <span className="inline-flex items-center gap-1 text-[11px] font-semibold"
    title={unconfirmedSource?"Horário informado pelo mercado, sem confirmação da fonte oficial":undefined}>
    <Timer className="size-3.5 text-primary"/>
    {text?<span className="font-mono tabular-nums text-primary">T-{text}</span>:
      <span className="text-warning">Aguardando início oficial</span>}
  </span>;
}

/** >= 24h shows "5d 19h" (fits the fixed time column; "101:09:53" was cut, designer review
 * round 9); below 24h keeps the shared HH:MM:SS. Display only. */
export function countdownLabel(ms:number):string|null{
  if(ms>=24*3600_000){
    const d=Math.floor(ms/86400_000),h=Math.floor((ms%86400_000)/3600_000);
    return `${d}d ${String(h).padStart(2,"0")}h`;
  }
  return formatCountdown(ms);
}
