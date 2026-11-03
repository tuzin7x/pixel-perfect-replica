import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Card} from "@/components/ui/card";
import {getCoverageOverview} from "@/lib/coverage-overview.functions";

/** Motor v2: cobertura por tipo de fonte nos próximos jogos. */
export function CoverageAdminPanel(){
  const fetch=useServerFn(getCoverageOverview);
  const q=useQuery({queryKey:["coverage_overview_v2"],queryFn:()=>fetch(),staleTime:60_000,retry:0});
  const d=q.data;
  return <Card className="mb-8 p-4">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-bold">Motor de análise v2 · cobertura dos próximos jogos</h2>
      {d?.version&&<span className="font-mono text-[11px] text-muted-foreground">{d.version}</span>}
    </div>
    {q.isError&&<p className="text-xs text-destructive">Não foi possível ler a cobertura.</p>}
    {d&&!d.analysed&&<p className="text-xs text-muted-foreground">Nenhuma análise registrada ainda; a próxima sincronização gera as análises.</p>}
    {d&&d.analysed>0&&<>
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <p><span className="block font-mono text-xl font-bold">{d.analysed}</span>jogos analisados</p>
        <p><span className="block font-mono text-xl font-bold">{d.picked}</span>com palpite</p>
        <p><span className="block font-mono text-xl font-bold">{d.avgCoverage}%</span>cobertura média</p>
        <p><span className="block font-mono text-xl font-bold">{d.recorded}</span>palpites registrados</p>
      </div>
      <p className="mb-3 text-[11px] text-muted-foreground">Evidência: 0 barras {d.byLevel["0"]} · 1 barra {d.byLevel["1"]} · 2 barras {d.byLevel["2"]} · 3 barras {d.byLevel["3"]}</p>
      <ul className="space-y-1.5">{d.factors.map(f=>{const t=f.available+f.partial+f.missing||1;
        return <li key={f.id} className="text-[11px]">
          <div className="flex justify-between"><span>{f.label}</span><span className="font-mono text-muted-foreground">{Math.round(100*(f.available+.5*f.partial)/t)}%</span></div>
          <div className="mt-0.5 flex h-1.5 overflow-hidden rounded bg-muted">
            <span className="bg-success" style={{width:100*f.available/t+"%"}}/>
            <span className="bg-warning" style={{width:100*f.partial/t+"%"}}/>
          </div></li>;})}</ul>
    </>}
  </Card>;
}
