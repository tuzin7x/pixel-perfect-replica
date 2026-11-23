import { useEffect, useState } from "react";
import { readLatencyTargetMin, writeLatencyTargetMin } from "./latency-strip";
import { friendlyCard } from "./terminal-friendly";

/** Seção 8: configurable latency target (per browser), compared with the measured source delay. */
export function LatencyTargetSetting() {
  const [v, setV] = useState(10);
  const [saved, setSaved] = useState(false);
  useEffect(() => setV(readLatencyTargetMin()), []);
  return (
    <section className={friendlyCard} aria-label="Meta de atraso">
      <h2 className="font-bold">Meta de atraso dos dados</h2>
      <p className="text-sm text-muted-foreground">A faixa de atraso das telas fica em destaque quando o atraso típico da fonte passa desta meta.</p>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); writeLatencyTargetMin(v); setSaved(true); }}>
        <label className="text-sm font-semibold">Minutos
          <input type="number" min={1} max={240} value={v} onChange={(e) => { setV(Number(e.target.value)); setSaved(false); }}
            className="mt-1 block w-28 rounded-lg border border-border bg-background px-2 py-2 text-sm" />
        </label>
        <button type="submit" className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold">Salvar</button>
        {saved && <span role="status" className="text-sm text-emerald-300">Salvo neste navegador.</span>}
      </form>
    </section>
  );
}
