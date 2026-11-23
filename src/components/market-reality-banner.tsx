import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Scale } from "lucide-react";
import { getMarketReality } from "@/lib/market-reality.functions";
import { cn } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-error";

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(1).replace(".", ",")}%`);
const num = (x: number | null, d = 3) => (x === null ? "—" : x.toFixed(d).replace(".", ","));
/** Evidence-rule verdicts. */
const GATE_TEXT = { amostra: "· amostra insuficiente", passou: "· PASSOU", nao_passou: "· não passou" } as const;
const units = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2).replace(".", ",")}`;

/**
 * Always-visible reality check (agents' review 2026-11-09): the bot's hit rate
 * next to the hits the market already expected on the same picks, plus the
 * log loss of both. Hitting favourites is not an edge; beating the market is.
 */
export function MarketRealityBanner({ className, collapsible = false }: {
  className?: string;
  /** Painel (designer v1, P5): one expandable line on EVERY screen, so the highlights fit the
   * first screen on desktop too. Bot WinRate and /modelos keep the full text. */
  collapsible?: boolean;
}) {
  const fetch = useServerFn(getMarketReality);
  const q = useQuery({ queryKey: ["market_reality_v5"], queryFn: () => fetch(), staleTime: 10 * 60_000 });
  const r = q.data;
  // Reserve the space while loading (CLS); nothing once loaded without data. Phones: the loaded
  // banner is 157 px at 393 px wide (66 px moved the Bot WinRate tabs 91 px, CLS 0,057; round 2).
  // Painel (collapsible) on phones: 153 px at 393-430 px wide, 169 px at 360-375 px (118 px moved
  // the Painel 35-51 px; measured on the published site 2026-11-10).
  if (q.isError) return <QueryErrorNotice className={className} what="o placar do bot contra o mercado" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  if (!r) return q.isPending ? <div aria-hidden="true" className={cn(collapsible ? "h-[153px] sm:h-[118px] md:h-[78px]" : "h-[157px] md:h-[118px]", "rounded-xl border border-border/40 bg-card/30", className)} /> : null;
  if (r.n === 0) return null;
  // Verdict from the paired bootstrap IC95 of Δ log loss (bot − market), never the point estimate.
  const beats = r.verdict === "bot_melhor";
  const d = r.deltaLogLoss;
  const signed = (x: number) => (x > 0 ? "+" : "") + num(x);
  const verdict = beats ? "Bot à frente do mercado nestes jogos (IC95 inteiro abaixo de zero; ainda precisa de amostra maior)."
    : r.verdict === "mercado_melhor" ? "Neste recorte, o bot apresenta maior erro que o mercado (IC95 acima de zero). A taxa de acerto sozinha não valida superioridade preditiva."
    : "Ainda não há evidência estatística de que as previsões do bot superem o mercado.";
  const oneLine = (
    <>Bot {pct(r.hitRate)} × mercado esperava {pct(r.marketExpectedRate)} em {r.n} jogos
      {d ? <> · erro bot − mercado {signed(d.mean)} (IC95 {signed(d.lower)} a {signed(d.upper)}).</> : "."}</>
  );
  const longText = (
    <>
            Em {r.n} palpites com odd da Polymarket: bot acertou <b className="text-foreground">{pct(r.hitRate)}</b>
            {r.hitRateCi && <> (IC95 {pct(r.hitRateCi.lo)}–{pct(r.hitRateCi.hi)})</>}; o mercado já esperava{" "}
            <b className="text-foreground">{pct(r.marketExpectedRate)}</b>.{" "}
            {r.hitRateCi && r.marketExpectedRate !== null && r.marketExpectedRate >= r.hitRateCi.lo && r.marketExpectedRate <= r.hitRateCi.hi
              && <b className="text-foreground">Diferença dentro do acaso (n={r.n}): não prova vantagem. </b>}
            Erro (log loss, menor é melhor): bot{" "}
            <b className="text-foreground">{num(r.botLogLoss)}</b> · mercado <b className="text-foreground">{num(r.marketLogLoss)}</b>
            {d && <>; diferença bot − mercado <b className="text-foreground">{signed(d.mean)}</b> (IC95 {signed(d.lower)} a {signed(d.upper)}, bootstrap pareado{d.clustered ? " por dia" : ""}, n={d.n})</>}.
            {r.verdict === "amostra_insuficiente" && <> Amostra pequena (menos de 30 jogos): nada é concluído.</>}
            {r.closeSources && <> Preço do mercado = fechamento sem margem: último tick negociável antes do início real em {r.closeSources.tick} {r.closeSources.tick === 1 ? "jogo" : "jogos"}
              {r.closeSources.snapshot_t30 > 0 && <>; nos outros {r.closeSources.snapshot_t30}, sem tick no fim, vale o snapshot T-30 (reserva, não é fechamento)</>}.</>}
    </>
  );
  const paperText = (
    <>
            Avaliação simulada (preços antes do jogo, sem operação real): {r.paper.n} {r.paper.n === 1 ? "entrada válida" : "entradas válidas"}, {r.paper.wouldBet} {r.paper.wouldBet === 1 ? "selecionada" : "selecionadas"} pela regra experimental
            {r.paper.betsWithClv > 0 && <>; CLV de fechamento (ask → meio do livro) das entradas simuladas {pct(r.paper.betsMeanClv)} em {r.paper.betsWithClv}
              {r.paper.betsNetMeanClv !== null && <> ({pct(r.paper.betsNetMeanClv)} líquido da taxa da Polymarket)</>}</>}
            {r.paper.settledUnits !== null && <>; resultado das entradas simuladas resolvidas {units(r.paper.settledUnits)} u bruto
              {r.paper.settledUnitsNet !== null && <> · {units(r.paper.settledUnitsNet)} u líquido da taxa da Polymarket</>}</>}
            {r.paper.withClv > 0 && <>; de todas as entradas {pct(r.paper.meanClv)} em {r.paper.withClv}</>}.
            {r.paper.betsClvLo !== null && r.paper.betsClvHi !== null && <> (IC95 {pct(r.paper.betsClvLo)} a {pct(r.paper.betsClvHi)})</>}.
            {" "}Regra de evidência (série líquida da taxa da Polymarket; é a que decide): 150+ entradas simuladas válidas com CLV líquido e IC95 inteiro acima de zero ({r.paper.net.n}/150; {r.paper.net.entries} {r.paper.net.entries === 1 ? "marcada" : "marcadas"})
              {r.paper.net.n > 0 && <>, CLV líquido médio {pct(r.paper.net.meanClv)}{r.paper.net.lo !== null && r.paper.net.hi !== null && <> (IC95 {pct(r.paper.net.lo)} a {pct(r.paper.net.hi)})</>}</>}
              {" "}<b className="text-foreground">{GATE_TEXT[r.paper.gate]}</b>.
            {" "}Mesma regra na série bruta: {r.paper.betsWithClv}/150 ({r.paper.wouldBet} {r.paper.wouldBet === 1 ? "entrada registrada" : "entradas registradas"}){" "}
            <b className="text-foreground">{GATE_TEXT[r.paper.grossGate]}</b> (não decide).
            {r.paper.late.n > 0 && <>{" "}Comparação, fora da contagem: entrada tardia (T−90 a T−30 min) com {r.paper.late.n} entradas, {r.paper.late.wouldBet} selecionadas pela regra
              {r.paper.late.betsWithClv > 0 && <>, CLV médio {pct(r.paper.late.betsMeanClv)} em {r.paper.late.betsWithClv}
                {r.paper.late.betsNetMeanClv !== null && <> ({pct(r.paper.late.betsNetMeanClv)} líquido da taxa)</>}</>}.</>}
    </>
  );
  const detail = (
    <>
      <p className="text-muted-foreground">{longText}</p>
      <p className="text-xs text-muted-foreground">{paperText}</p>
    </>
  );
  const tone = beats ? "border-success/40 bg-success/5" : "border-warning/40 bg-warning/5";
  if (collapsible) {
    return (
      <details className={cn("group rounded-xl border p-3 text-sm", tone, className)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 [&::-webkit-details-marker]:hidden">
          <Scale className={cn("mt-0.5 size-4 shrink-0", beats ? "text-success" : "text-warning")} aria-hidden="true" />
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="block font-semibold">{verdict}</span>
            <span className="block text-xs text-muted-foreground">{oneLine}</span>
            <span className="block text-[11px] font-semibold text-warning">Operações na Polymarket são bloqueadas no Brasil (Anatel, 04/2026); as cotações aqui são somente referência.</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-foreground">
            <span className="hidden sm:inline group-open:hidden">Ver detalhes</span>
            <span className="hidden sm:group-open:inline">Fechar</span>
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </span>
        </summary>
        <div className="mt-2 space-y-1 border-t border-border/50 pt-2 pl-6">{detail}</div>
      </details>
    );
  }
  return (
    <div role="note" className={cn("rounded-xl border p-3 text-sm", tone, className)}>
      <div className="flex items-start gap-2">
        <Scale className={cn("mt-0.5 size-4 shrink-0", beats ? "text-success" : "text-warning")} aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">{verdict}</p>
          {/* Phones: one line; the detail stays on md+ (first game within one scroll). */}
          <p className="text-xs text-muted-foreground md:hidden">{oneLine}</p>
          <p className="hidden text-muted-foreground md:block">{longText}</p>
          <p className="hidden text-xs text-muted-foreground md:block">{paperText}</p>
          <p className="text-[11px] font-semibold text-warning">
            Operações na Polymarket são bloqueadas no Brasil (Anatel, 04/2026); as cotações aqui são somente referência.
          </p>
        </div>
      </div>
    </div>
  );
}
