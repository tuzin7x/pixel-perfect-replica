import { useEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { anomalyLabels } from "@/features/terminal/lib/terminal-anomalies";
import { terminalMoney, terminalNumber, terminalWalletName } from "@/lib/pro-terminal-view";
import { WALLET_MOVEMENT_SCORE_VERSION } from "@/features/terminal/lib/wallet-alert-evidence";
import { PublicWalletPositionContext } from "./public-wallet-position-context";
import { MatchLink, WalletLink, terminalDate } from "./terminal-shared";

export type InvestigationAlert = {
  id: string;
  condition_id: string;
  match_id: string | null;
  wallet_id: string | null;
  anomaly_type: string;
  score: unknown;
  detected_at: string;
  details: unknown;
  wallet: { address: string; alias: string | null } | null;
};
export type InvestigationMatch = { id: string; name: string };
export type InvestigationMatchState = "verified" | "unlinked" | "conflict" | "unavailable";

const components = {
  volume: "Volume",
  concentration: "Concentração",
  timing: "Relação temporal com eventos",
  odds: "Desvio de preço",
};
const alternatives: Record<string, string[]> = {
  large_trade: [
    "Execução de uma ordem de maior porte ou rebalanceamento de exposição.",
    "Hedge ou arbitragem entre mercados podem produzir operações grandes.",
  ],
  repeated_activity: [
    "Uma ordem pode gerar vários preenchimentos.",
    "Ajustes de posição ou execução programada podem produzir repetição.",
  ],
  position_change: [
    "Redução de exposição ou hedge podem alterar o saldo observado.",
    "Histórico incompleto ou transferências podem impedir reconstruir a posição real.",
  ],
  price_deviation: [
    "Informação pública ou mudanças de liquidez podem deslocar o preço.",
    "Spreads e poucas operações podem ampliar a variação observada.",
  ],
  timing_suspicion: [
    "Operações podem coincidir com informação pública ou rotinas de execução.",
    "Sem horário e fonte do evento, não se estabelece causalidade ou vantagem informacional.",
  ],
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const nonnegative = (value: unknown) => {
  const parsed = terminalNumber(value);
  return parsed != null && parsed >= 0 ? parsed : null;
};
const signedShareValue = (value: unknown): number | null => {
  const number = terminalNumber(value);
  return number != null && Number.isFinite(number) && Math.abs(number) <= 1e12 ? number : null;
};
const signedSharesLabel = (value: number) =>
  `${value > 0 ? "+" : ""}${value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}`;
const scoreValue = (value: unknown) => {
  const parsed = terminalNumber(value);
  return parsed != null && parsed >= 0 && parsed <= 100 ? parsed : null;
};

/** Investigation of one already loaded row. No reader, request or review writer. */
export function AnomalyInvestigation({
  recordId,
  alert,
  match,
  matchState,
  marketName,
  marketOutcomes,
  sourceUnavailable,
  limited,
  timezone,
  onClose,
}: {
  recordId: string;
  alert: InvestigationAlert | null;
  match: InvestigationMatch | null;
  matchState: InvestigationMatchState;
  marketName?: string | null;
  marketOutcomes?: readonly [string, string] | null;
  sourceUnavailable: boolean;
  limited: boolean;
  timezone: string;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, [recordId]);
  const details = object(alert?.details);
  const recordedComponents = object(details.components);
  const score = scoreValue(alert?.score);
  const version =
    typeof details.scoreVersion === "string" && details.scoreVersion.trim()
      ? details.scoreVersion.trim()
      : null;
  const isMovementScore = version === WALLET_MOVEMENT_SCORE_VERSION;
  const count = nonnegative(details.tradeCount);
  const tradeCount = count != null && Number.isSafeInteger(count) ? count : null;
  const volume = nonnegative(details.totalVolume);
  const first = typeof details.firstTradeAt === "string" ? details.firstTradeAt : null;
  const last = typeof details.lastTradeAt === "string" ? details.lastTradeAt : null;
  const validWindow =
    first != null &&
    last != null &&
    Number.isFinite(Date.parse(first)) &&
    Date.parse(last) >= Date.parse(first);
  const hashes = Array.isArray(details.transactionHashes)
    ? [
        ...new Set(
          details.transactionHashes
            .filter(
              (hash): hash is string => typeof hash === "string" && /^0x[0-9a-f]{64}$/i.test(hash),
            )
            .map((hash) => hash.toLowerCase()),
        ),
      ]
    : [];
  const soldOutcome = typeof details.soldOutcome === "string" && details.soldOutcome.trim()
    ? details.soldOutcome.trim() : null;
  const boughtOutcome = typeof details.boughtOutcome === "string" && details.boughtOutcome.trim()
    ? details.boughtOutcome.trim() : null;
  const soldIndex = typeof details.soldOutcomeIndex === "number" &&
    Number.isSafeInteger(details.soldOutcomeIndex) && details.soldOutcomeIndex >= 0
    ? details.soldOutcomeIndex : null;
  const boughtIndex = typeof details.boughtOutcomeIndex === "number" &&
    Number.isSafeInteger(details.boughtOutcomeIndex) && details.boughtOutcomeIndex >= 0
    ? details.boughtOutcomeIndex : null;
  const intervalSeconds = nonnegative(details.intervalSeconds);
  const beforeSold = signedShareValue(details.observedSoldBeforeShares);
  const afterSold = signedShareValue(details.observedSoldAfterShares);
  const beforeBought = signedShareValue(details.observedBoughtBeforeShares);
  const afterBought = signedShareValue(details.observedBoughtAfterShares);
  const hasObservedBalances = [beforeSold, afterSold, beforeBought, afterBought]
    .every((v) => v != null);
  const recordedPriorInventorySupportsSale =
    beforeSold != null && nonnegative(details.soldShares) != null &&
    beforeSold >= nonnegative(details.soldShares)!;
  const isSideSwitch = isMovementScore && details.movementKind === "side-switch" &&
    soldIndex != null && boughtIndex != null && soldIndex !== boughtIndex &&
    typeof details.soldAt === "string" && Number.isFinite(Date.parse(details.soldAt)) &&
    typeof details.boughtAt === "string" && Number.isFinite(Date.parse(details.boughtAt));
  const componentCount = Object.keys(components).filter(
    (key) => scoreValue(recordedComponents[key]) != null,
  ).length;
  const wallet =
    !sourceUnavailable &&
    alert?.wallet_id &&
    alert.wallet &&
    /^0x[0-9a-f]{40}$/i.test(alert.wallet.address)
      ? alert.wallet
      : null;
  const hypotheses = alternatives[alert?.anomaly_type ?? ""] ?? [
    "Mudanças de liquidez e execução de ordens podem produzir atividade atípica.",
    "A coleta parcial pode ocultar o contexto anterior e outras operações.",
  ];
  return (
    <Card
      ref={panel}
      role="region"
      aria-labelledby="anomaly-investigation-title"
      tabIndex={-1}
      className="space-y-4 p-4 outline-offset-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="anomaly-investigation-title" className="font-semibold">
          Investigação do alerta
        </h3>
        <Button variant="outline" size="sm" onClick={onClose}>
          Fechar investigação
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Anomaly Lab · leitura do registro individual já carregado. Até 200 alertas recentes não
        resolvidos.{limited ? " Há registros anteriores fora deste recorte." : ""}
      </p>
      <p className="break-all font-mono text-xs">ID do registro: {recordId}</p>
      {sourceUnavailable && (
        <p role="alert">
          O registro não está disponível na consulta atual. Dados anteriores, quando presentes, não
          confirmam associações nesta leitura.
        </p>
      )}
      {!alert ? (
        <p>Registro fora do recorte carregado. Atualize o Radar ou selecione outro alerta.</p>
      ) : (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Tipo armazenado</dt>
              <dd>
                {anomalyLabels[alert.anomaly_type] ?? "Tipo não reconhecido"} ·{" "}
                <code>{alert.anomaly_type}</code>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Detectado em</dt>
              <dd>{terminalDate(alert.detected_at, timezone)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Pontuação armazenada</dt>
              <dd>{score == null ? "Não informada ou inválida" : `${score}/100`}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Versão do score</dt>
              <dd>{version ?? "Não registrada"}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-muted-foreground">Condição do registro</dt>
              <dd className="break-all font-mono text-xs">
                {alert.condition_id || "Não informada"}
              </dd>
              {!/^0x[0-9a-f]{64}$/i.test(alert.condition_id) && (
                <p>Identificador de condição inválido.</p>
              )}
            </div>
            <div>
              <dt className="text-muted-foreground">Partida</dt>
              <dd>
                {matchState === "verified" && match ? (
                  <MatchLink id={match.id}>{match.name}</MatchLink>
                ) : matchState === "conflict" ? (
                  "Conflito na associação à partida"
                ) : matchState === "unavailable" ? (
                  "Consulta de vínculos indisponível"
                ) : (
                  "Sem vínculo confirmado"
                )}
              </dd>
            </div>
            {marketName && matchState === "verified" && (
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-muted-foreground">Mercado verificado da Polymarket</dt>
                <dd className="break-words font-medium">{marketName}</dd>
                {marketOutcomes && (
                  <p className="text-xs text-muted-foreground">
                    Resultados: {marketOutcomes[0]} / {marketOutcomes[1]}
                  </p>
                )}
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">Carteira</dt>
              <dd>
                {wallet ? (
                  <WalletLink address={wallet.address}>{terminalWalletName(wallet)}</WalletLink>
                ) : (
                  "Sem vínculo confirmado"
                )}
              </dd>
              {wallet && <p className="break-all font-mono text-xs">{wallet.address}</p>}
            </div>
          </dl>
          {!version && (
            <p className="text-xs text-muted-foreground">
              Sem versão registrada, este painel não reproduz nem valida o critério histórico da
              pontuação.
            </p>
          )}
          <section className="space-y-2">
            <h4 className="font-semibold">Evidência e cobertura do registro</h4>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Operações informadas</dt>
                <dd>{tradeCount ?? "Não informadas"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Volume informado em USD</dt>
                <dd>{terminalMoney(volume)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Janela informada</dt>
                <dd>
                  {validWindow
                    ? `${terminalDate(first, timezone)} a ${terminalDate(last, timezone)}`
                    : "Não informada ou inconsistente"}
                </dd>
              </div>
            </dl>
            {isMovementScore ? (
              <p className="text-xs text-muted-foreground">
                A pontuação monetária compara {terminalMoney(nonnegative(details.movementUsd))} com
                a referência de {terminalMoney(nonnegative(details.referenceUsd))}. A raridade
                estatística não foi medida neste registro.
              </p>
            ) : (
              <>
                <p className="text-sm">Componentes registrados: {componentCount}/4.</p>
                <dl className="grid gap-2 text-xs sm:grid-cols-2">
                  {Object.entries(components).map(([key, label]) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        {scoreValue(recordedComponents[key]) == null
                          ? "Não informado"
                          : `${scoreValue(recordedComponents[key])}/100`}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-xs text-muted-foreground">
                  O painel mostra os campos armazenados da pontuação individual e a cobertura
                  registrada.
                </p>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {details.evidenceScope === "current_provider_window"
                ? "A janela devolvida pelo provedor não comprova histórico completo."
                : details.evidenceScope === "observed_persisted_five_minute_window"
                  ? "Sequência reconstruída de registros persistidos em até 5 minutos. Isso não comprova inventário total ou cobertura completa."
                  : "Escopo e completude da coleta não comprovados nos campos carregados."}
            </p>
            {details.providerPageTruncated === true && (
              <p className="text-xs text-muted-foreground">
                O provedor indicou operações fora da página coletada.
              </p>
            )}
            {details.overlappingWindowsPossible === true && (
              <p className="text-xs text-muted-foreground">
                O registro indica possíveis janelas sobrepostas. Alertas distintos podem reutilizar
                operações e não são evidências independentes.
              </p>
            )}
            {hashes.length ? (
              <details>
                <summary className="cursor-pointer text-sm">
                  {hashes.length} referência(s) de transação registrada(s)
                </summary>
                <ul className="space-y-1 pt-2 font-mono text-xs">
                  {hashes.map((hash) => (
                    <li key={hash} className="break-all">
                      {hash}
                    </li>
                  ))}
                </ul>
                <p className="pt-2 text-xs text-muted-foreground">
                  Uma transação pode reunir vários preenchimentos. Esta lista não comprova a
                  cobertura de todos eles.
                </p>
              </details>
            ) : (
              <p className="text-xs text-muted-foreground">
                Sem hashes de transação válidos entre os campos carregados.
              </p>
            )}
          </section>
          {isSideSwitch && (
            <section aria-label="Troca de lado observada" className="space-y-3 rounded-xl border border-red-500/40 bg-red-500/[0.07] p-4">
              <h4 className="font-semibold">Troca de resultado observada na carteira</h4>
              <p className="text-xs text-muted-foreground">
                A sequência abaixo descreve operações registradas no mesmo mercado.
                Não comprova que a carteira encerrou toda a posição anterior.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-rose-500/30 bg-background/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-300">1 · Vendeu</p>
                  <p className="mt-1 font-semibold">
                    {soldOutcome ?? (soldIndex != null ? `Resultado ${soldIndex}` : "Resultado não identificado")}
                  </p>
                  <p className="mt-1 text-lg font-bold tabular-nums">{terminalMoney(nonnegative(details.soldUsd))}</p>
                  {nonnegative(details.soldShares) != null && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {"Redução observada"}:{" "}
                      {nonnegative(details.soldShares)!.toLocaleString("pt-BR")} cotas
                    </p>
                  )}
                  {nonnegative(details.soldWeightedPrice) != null &&
                    nonnegative(details.soldWeightedPrice)! > 0 &&
                    nonnegative(details.soldWeightedPrice)! < 1 && (
                      <p className="text-xs text-muted-foreground">
                        Preço médio ponderado:{" "}
                        {(nonnegative(details.soldWeightedPrice)! * 100).toFixed(2)}¢
                      </p>
                    )}
                  <p className="text-xs text-muted-foreground">
                    {typeof details.soldAt === "string" ? terminalDate(details.soldAt, timezone) : "Horário não informado"}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-500/30 bg-background/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">2 · Comprou</p>
                  <p className="mt-1 font-semibold">
                    {boughtOutcome ?? (boughtIndex != null ? `Resultado ${boughtIndex}` : "Resultado não identificado")}
                  </p>
                  <p className="mt-1 text-lg font-bold tabular-nums">{terminalMoney(nonnegative(details.boughtUsd))}</p>
                  {nonnegative(details.boughtShares) != null && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {"Aumento observado"}:{" "}
                      {nonnegative(details.boughtShares)!.toLocaleString("pt-BR")} cotas
                    </p>
                  )}
                  {nonnegative(details.boughtWeightedPrice) != null &&
                    nonnegative(details.boughtWeightedPrice)! > 0 &&
                    nonnegative(details.boughtWeightedPrice)! < 1 && (
                      <p className="text-xs text-muted-foreground">
                        Preço médio ponderado:{" "}
                        {(nonnegative(details.boughtWeightedPrice)! * 100).toFixed(2)}¢
                      </p>
                    )}
                  <p className="text-xs text-muted-foreground">
                    {typeof details.boughtAt === "string" ? terminalDate(details.boughtAt, timezone) : "Horário não informado"}
                  </p>
                </div>
              </div>
              {hasObservedBalances && (
                <div className="rounded-lg border border-border/70 bg-background/60 p-3 text-xs">
                  <p className="font-semibold">Exposição líquida observada somente no recorte</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <p>
                      {soldOutcome || "Resultado vendido"}:{" "}
                      <span className="font-mono">{signedSharesLabel(beforeSold!)}</span>
                      {" → "}
                      <span className="font-mono">{signedSharesLabel(afterSold!)}</span>
                      {" cotas"}
                    </p>
                    <p>
                      {boughtOutcome || "Resultado comprado"}:{" "}
                      <span className="font-mono">{signedSharesLabel(beforeBought!)}</span>
                      {" → "}
                      <span className="font-mono">{signedSharesLabel(afterBought!)}</span>
                      {" cotas"}
                    </p>
                  </div>
                  <p className="mt-2 text-muted-foreground">
                    {recordedPriorInventorySupportsSale
                      ? "Há compras anteriores suficientes no recorte para cobrir a quantidade vendida, mas a posição total continua não verificada."
                      : "Histórico anterior insuficiente para comprovar a origem das cotas vendidas."}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    O saldo mostrado considera apenas as operações presentes nesta janela.
                    Valores negativos indicam possível histórico anterior ausente, não uma posição vendida comprovada.
                  </p>
                </div>
              )}
              {wallet && (
                <PublicWalletPositionContext
                  wallet={wallet.address}
                  conditionId={alert.condition_id}
                  soldIndex={soldIndex!}
                  boughtIndex={boughtIndex!}
                  timezone={timezone}
                />
              )}
              <p className="text-xs text-muted-foreground">
                Intervalo entre venda e compra: {intervalSeconds == null ? "não verificado" : `${intervalSeconds.toFixed(0)} segundos`}.
                {details.evidenceScope === "observed_persisted_five_minute_window"
                  ? " Operações vinculadas de páginas distintas do histórico gravado."
                  : " Sequência observada em recorte limitado."}
              </p>
            </section>
          )}
          <section className="space-y-2">
            <h4 className="font-semibold">Explicações alternativas a verificar</h4>
            <p className="text-xs text-muted-foreground">
              Hipóteses ainda sem confirmação neste registro.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {hypotheses.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </section>
          <p className="text-xs text-muted-foreground">
            Não há dados de revisão nos campos carregados. Atividade atípica não comprova
            manipulação, informação privilegiada ou resultado futuro.
          </p>
        </>
      )}
    </Card>
  );
}
