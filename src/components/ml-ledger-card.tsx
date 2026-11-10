import { useQuery } from "@tanstack/react-query";
import { QueryErrorNotice } from "@/components/query-error";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getMlLedger } from "@/lib/ml-ledger.functions";

const pct = (v: number | null) => (v === null ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%");

/** Real results of the ML model's pre-game forecasts (own group, never mixed with the bot ledger). */
export function MlLedgerCard() {
  const fetch = useServerFn(getMlLedger);
  const q = useQuery({ queryKey: ["ml_ledger_v1"], queryFn: () => fetch(), staleTime: 60_000 });
  const d = q.data;
  return (
    <section className="mb-5 rounded-xl border border-fuchsia-400/30 bg-card/85 p-4 md:p-5" aria-label="Palpites ML">
      <div className="flex items-center gap-2">
        <BrainCircuit className="size-5 text-fuchsia-300" aria-hidden="true" />
        <h2 className="text-[15px] font-bold">Palpites ML <span className="font-normal text-muted-foreground">(em teste, resultados reais)</span></h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Previsões do modelo de Machine Learning gravadas antes de cada jogo e conferidas pelo placar oficial. Palpite = 60% ou mais para um time. Separado do WinRate do bot.
      </p>
      {q.isPending && <p className="mt-3 text-sm text-muted-foreground" role="status">Carregando…</p>}
      {q.isError && <QueryErrorNotice className="mt-3" what="os palpites ML" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />}
      {d?.available && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {d.families.map((f) => (
            <div key={f.family} className="rounded-lg border border-border/60 p-3">
              <p className="text-sm font-semibold">{f.label}</p>
              <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{pct(f.winrate)}</p>
              <p className="text-xs text-muted-foreground">{f.won}V · {f.lost}D em {f.picks} palpites ({f.forecasts} previsões liquidadas)</p>
              {f.evolution.length >= 2 && (
                <div className="mt-2 h-28" aria-label={"Evolução do acerto real " + f.label}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={f.evolution} margin={{ top: 4, right: 6, bottom: 0, left: -18 }}>
                      <XAxis dataKey="day" tick={{ fontSize: 9 }} tickFormatter={(d: string) => d.slice(5)} />
                      <YAxis domain={[0.3, 1]} tick={{ fontSize: 9 }} tickFormatter={(v: number) => Math.round(v * 100) + "%"} />
                      <Tooltip formatter={(v: number) => (v * 100).toFixed(1).replace(".", ",") + "%"} labelFormatter={(d: string) => "Até " + d} />
                      <Line type="monotone" dataKey="winrate" stroke="#e879f9" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              <ul className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                {f.bands.map((b) => <li key={b.label}>{b.label}: {b.n ? `${b.won}/${b.n} · ${pct(b.winrate)}` : "—"}</li>)}
              </ul>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground sm:col-span-2">{d.pending} previsões aguardando o resultado oficial.</p>
        </div>
      )}
    </section>
  );
}
