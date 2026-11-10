import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {RefreshCw,BrainCircuit} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {SectionTitle} from "@/components/status";
import {getTrainingDiagnostics} from "@/lib/training-diagnostics.functions";

const date=(v:string)=>new Intl.DateTimeFormat("pt-BR",{
  timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",
  hour:"2-digit",minute:"2-digit",
}).format(new Date(v));
const decimal=(n:number|null)=>n===null?"—":n.toFixed(4);

export function TrainingReadinessPanel(){
  const fetchDiagnostics=useServerFn(getTrainingDiagnostics);
  const q=useQuery({
    queryKey:["training_diagnostics_v1"],
    queryFn:()=>fetchDiagnostics(),
    staleTime:90_000,refetchInterval:5*60_000,
    refetchIntervalInBackground:false,retry:1,
  });
  const d=q.data;
  return <section className="mb-10">
    <SectionTitle eyebrow="Inteligência verificável" title="Treinamento e elegibilidade do bot"
      right={<Button variant="outline" size="sm" disabled={q.isFetching}
        onClick={()=>void q.refetch()}>
        <RefreshCw className={q.isFetching?"animate-spin":""}/>Verificar
      </Button>}/>
    <Card className="space-y-4 p-5">
      <p className="text-sm text-muted-foreground">
        Treino automatizado Elo + regressão logística com resultados reais e teste cronológico.
        Nenhuma odd entra no modelo. Palpites estatísticos independem de mercados disponíveis.
        Odds verificadas são usadas apenas em comparações separadas.
      </p>
      {q.isError&&<p className="text-sm text-destructive">
        Diagnóstico indisponível: não é possível comprovar a prontidão do bot nesta consulta.
      </p>}
      {!d&&!q.isError&&<p className="text-sm text-muted-foreground">
        Consultando treinamento e liquidez dos próximos jogos…
      </p>}
      {d&&<>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Resultados válidos",String(d.validResults)],
            ["Teste retroativo cronológico",String(d.walkForwardSamples)],
            ["Mercados verificados",String(d.candidates.filter(m=>m.marketVerified).length)],
            ["Palpites do bot",String(d.botPicksRegistered)],
          ].map(([label,value])=><div key={label} className="rounded-lg border bg-muted/20 p-3">
            <p className="font-mono text-xl font-bold tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>)}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={d.model.eligible?"success":"warning"}>
            <BrainCircuit className="mr-1 size-3"/>
            {d.model.eligible?"Modelo logístico validado":"Modelo logístico ainda não aprovado"}
          </Badge>
          <Badge variant="muted">Treino: {d.model.trainSize} séries</Badge>
          <Badge variant="muted">Holdout: {d.model.holdoutSize} séries</Badge>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Brier fora da amostra: <strong>{decimal(d.model.brier)}</strong> ·
          Elo de referência: <strong>{decimal(d.model.baselineBrier)}</strong> ·
          Log Loss: <strong>{decimal(d.model.logLoss)}</strong>.
          Valores menores são melhores. Ausência de validação não é acerto de 0%.
          {d.model.trainedThrough?" Último resultado considerado: "+date(d.model.trainedThrough)+".":""}
        </p>
        <p className="text-xs text-muted-foreground">
          Acurácia no teste cronológico: <strong>{d.model.accuracy===null?"—":(d.model.accuracy*100).toFixed(1).replace(".", ",")+"%"}</strong> ·
          Elo de referência: <strong>{d.model.baselineAccuracy===null?"—":(d.model.baselineAccuracy*100).toFixed(1).replace(".", ",")+"%"}</strong>.
          Isso mede o teste estatístico, não o win rate de palpites realmente registrados.
        </p>
        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-xs">Experimento Elo: teste cronológico lacrado</strong>
            <Badge variant={d.challenger.evidencePassed?"success":"muted"}>
              {d.challenger.evidencePassed?"Melhora comprovada":"Não aprovado para produção"}
            </Badge>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Comparando K=12, 24 e 36. Seleção apenas na validação:
            {" "}{d.challenger.validationCount} partidas. Teste posterior reservado:
            {" "}{d.challenger.testCount} partidas. Melhor parâmetro da validação:
            {" "}K={d.challenger.chosenK}.
          </p>
          <p className="text-xs text-muted-foreground">
            Brier no teste: concorrente <strong>{decimal(d.challenger.testBrier)}</strong>
            {" "}· Elo K=24 <strong>{decimal(d.challenger.baselineTestBrier)}</strong>.
            Acurácia: concorrente{" "}
            <strong>{d.challenger.testAccuracy===null?"—":
              (d.challenger.testAccuracy*100).toFixed(1).replace(".", ",")+"%"}</strong>
            {" "}· Elo{" "}
            <strong>{d.challenger.baselineTestAccuracy===null?"—":
              (d.challenger.baselineTestAccuracy*100).toFixed(1).replace(".", ",")+"%"}</strong>.
          </p>
          <p className="text-xs text-muted-foreground">{d.challenger.reason}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {d.challenger.byFormat.filter(x=>x.format!=="other").map(x=>
              <div key={x.format} className="rounded-md bg-muted/20 p-2 text-xs">
                <strong>{x.format}</strong>
                <p className="mt-1 text-muted-foreground">{x.count} séries no teste</p>
                <p className="mt-1 tabular-nums">
                  Concorrente: {x.challengerAccuracy===null?"—":
                    (x.challengerAccuracy*100).toFixed(1).replace(".", ",")+"%"}
                </p>
                <p className="tabular-nums">
                  Elo: {x.baselineAccuracy===null?"—":
                    (x.baselineAccuracy*100).toFixed(1).replace(".", ",")+"%"}
                </p>
              </div>)}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Comparação somente de pesquisa. Nenhum parâmetro troca automaticamente
            o modelo ativo nem altera palpites antigos. As melhorias precisam
            superar também o intervalo de incerteza do teste final.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Verificados {d.futureChecked} confrontos futuros nesta amostra. Gamma:
          {d.marketCoverage.matched} correspondências para {d.marketCoverage.requested} jogos,
          {d.marketCoverage.withBooks} com livros de ofertas disponíveis.
          {d.marketError&&<span className="text-warning"> {d.marketError}</span>}
        </p>
        {d.candidates.length===0?<p className="text-sm text-muted-foreground">
          Nenhum confronto futuro na janela de quatro dias.
        </p>:<div tabIndex={0} role="region" aria-label="Tabela de prontidão do treino" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <table className="w-full text-left text-xs">
            <thead className="border-b text-muted-foreground">
              <tr><th className="py-2 pr-3">Partida</th>
                <th className="py-2 pr-3">Jogos anteriores</th>
                <th className="py-2 pr-3">Mercado</th>
                <th className="py-2">Motivo da decisão</th></tr>
            </thead>
            <tbody>
              {d.candidates.slice(0,24).map(m=><tr key={m.id} className="border-b last:border-0">
                <td className="py-3 pr-3">
                  <p className="font-medium">{m.team1} vs {m.team2}</p>
                  <p className="text-muted-foreground">{m.format??"Formato pendente"} · {date(m.scheduledAt)}</p>
                </td>
                <td className="py-3 pr-3 font-mono tabular-nums">
                  {m.team1Games} / {m.team2Games}
                </td>
                <td className="py-3 pr-3">
                  {m.marketVerified&&m.marketUrl?
                    <a className="text-primary underline-offset-4 hover:underline"
                      href={m.marketUrl} target="_blank" rel="noopener noreferrer">
                      Verificado
                    </a>:<span className="text-muted-foreground">Não verificado</span>}
                </td>
                <td className="py-3">
                  <Badge variant={m.gate==="ready"?"success":"muted"}>{m.reason}</Badge>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        <p className="text-xs text-muted-foreground">
          Exibindo até 24 confrontos de {d.futureChecked} avaliados. Verificação em
          {date(d.checkedAt)}. Previsões registradas: {d.predictionsRegistered}.
          Os dados podem estar sujeitos a atraso do provedor e a cotas de API.
        </p>
      </>}
    </Card>
  </section>;
}
