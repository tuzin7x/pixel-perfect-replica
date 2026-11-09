import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SectionTitle } from "@/components/status";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { PolymarketCatalogGame } from "@/lib/polymarket/market-catalog";
import type { CatalogGameAnalysis } from "@/lib/polymarket-catalog-analyses.functions";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { getCatalogPrimaryPick } from "@/lib/polymarket/catalog-primary-pick";
import { dayKey, formatDateTime } from "@/lib/format";
import { KickoffCountdown } from "@/components/kickoff-countdown";
import { MetricCell, PickCardBody } from "@/components/pick-card";
import { AdaptiveRow } from "@/components/match-row";
import { modelCell } from "@/lib/board-view";
import { pickDisplay } from "@/lib/pick-display";
import { EvidenceBars } from "@/components/evidence-bars";

export function CatalogMatchCard({
  game,
  report,
  loading,
  researchError,
  tz,
  layout = "card",
}: {
  game: PolymarketCatalogGame;
  layout?: "card" | "row" | "schedule";
  report: CatalogGameAnalysis | undefined;
  loading: boolean;
  researchError: boolean;
  tz: string;
}) {
  const pick = getCatalogPrimaryPick(report);
  const chosen = pick ? (pick.team === "team1" ? game.team1 : game.team2) : null;
  const assessment = report?.assessment;
  const speculative = assessment?.botViews.find((v) => v.mode === "ai")?.basis === "hypothesis";
  const date = game.startedBySchedule
    ? "Início previsto já passou"
    : formatDateTime(game.gameStartTime, tz);
  const display = pickDisplay(assessment);
  // Gamma-only fixtures are not linked to an official CS2 match, therefore
  // they never receive a certified pick. Verified form can still be described
  // as a neutral pregame research direction with no model percentage.
  const researchSide = !pick && !game.startedBySchedule &&
    report?.status === "analyzed" && assessment?.researchBasis === "verified_form"
      ? display.researchSide : null;
  const researchName = researchSide === "team1" ? game.team1 :
    researchSide === "team2" ? game.team2 : null;
  const researchPending = researchName
    ? "Tendência: " + researchName + " · só forma, não validada"
    : "Sem palpite: dados insuficientes";
  const botVisual = pick && chosen ? {
    name:chosen, percent:pick.percent, kind:"validated" as const,
    title:"Leitura independente de modelo; partida ainda sem vínculo oficial.",
  } : researchName ? {
    name:researchName, percent:null, kind:"experimental" as const,
    title:"Tendência de forma sem jogo oficial vinculado nem probabilidade calibrada.",
  } : null;
  const tier = pick
    ? pick.exploratory
      ? assessment?.kind === "preliminary"
        ? "preliminary"
        : "exploratory"
      : "model"
    : "none";
  const rowModel = modelCell(assessment, speculative || !pick ? null : pick.team);
  return (
    <Dialog>
      {layout !== "card" ? (
        <AdaptiveRow
          variant={layout === "schedule" ? "schedule" : "live"}
          time={new Intl.DateTimeFormat("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: tz,
          }).format(new Date(game.gameStartTime))}
          tournament={game.tournament}
          format={game.format}
          badges={
            <Badge
              variant="warning"
              className="text-[10px]"
              title="Jogo listado só no catálogo Gamma da Polymarket, sem fixture confirmado pela fonte oficial"
            >
              SÓ POLYMARKET
            </Badge>
          }
          team1={{ name: game.team1 }}
          team2={{ name: game.team2 }}
          score={null}
          when={date}
          timer={<KickoffCountdown kickoff={game.gameStartTime} unconfirmedSource />}
          pickName={speculative ? null : chosen}
          botVisual={botVisual}
          pickTier={tier}
          pickLabel={
            tier === "none"
              ? display.label
              : tier === "model"
                ? "Modelo"
                : tier === "preliminary"
                  ? "Preliminar"
                  : "Exploratório"
          }
          pickLevel={tier === "none" ? 0 : display.level}
          pickPending={
            researchError
              ? "Análise indisponível"
              : loading && !report
                ? "Analisando histórico…"
                : !pick
                  ? researchPending
                  : null
          }
          pickCaption={researchName ? "leitura experimental" :
            Date.parse(game.gameStartTime) <= Date.now() ? "pré-jogo" : undefined}
          modelPct={
            rowModel.kind === "percent"
              ? rowModel.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
              : null
          }
          modelHint="Probabilidade registrada pelo modelo. Não usa odds."
          odds={null}
          oddsLabel="Sem jogo oficial"
          overlay={
            <DialogTrigger asChild>
              <button
                type="button"
                aria-label={
                  "Ver análise de " +
                  game.team1 +
                  " contra " +
                  game.team2 +
                  (chosen && !speculative ? ". Palpite: " + chosen : "")
                }
                className="absolute inset-0 z-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              />
            </DialogTrigger>
          }
          action={
            <span
              className="inline-flex min-h-10 items-center rounded-lg border border-dashed border-border/70 px-3 text-[11px] text-muted-foreground"
              title="Palpite virtual só em partidas oficiais"
            >
              Sem jogo oficial
            </span>
          }
        />
      ) : (
        <DialogTrigger asChild>
          <button
            type="button"
            className={
              "group block h-full w-full rounded-lg " +
              "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            }
            aria-label={
              "Ver análise de " +
              game.team1 +
              " contra " +
              game.team2 +
              (chosen && !speculative ? ". Palpite: " + chosen : "")
            }
          >
            <PickCardBody
              tournament={game.tournament}
              format={game.format}
              badges={
                <Badge
                  variant="warning"
                  className="text-[9px]"
                  title="Jogo listado só no catálogo Gamma da Polymarket, sem fixture confirmado pela fonte oficial"
                >
                  SÓ POLYMARKET
                </Badge>
              }
              team1={{ name: game.team1 }}
              team2={{ name: game.team2 }}
              pickName={speculative ? null : chosen}
              botVisual={botVisual}
              pickTier={tier}
              pickLabel={
                tier === "none"
                  ? display.label
                  : tier === "model"
                    ? "Modelo"
                    : tier === "preliminary"
                      ? "Preliminar"
                      : "Exploratório"
              }
              pickLevel={tier === "none" ? 0 : display.level}
              pickPending={
                researchError
                  ? "Análise indisponível"
                  : loading && !report
                    ? "Analisando histórico…"
                    : !pick
                      ? researchPending
                      : null
              }
              pickCaption={researchName ? "leitura experimental" :
            Date.parse(game.gameStartTime) <= Date.now() ? "pré-jogo" : undefined}
              metrics={(() => {
                const m = modelCell(assessment, speculative || !pick ? null : pick.team);
                return (
                  <>
                    <MetricCell
                      label="Modelo · prob."
                      tone={m.kind === "percent" ? "default" : "muted"}
                      value={
                        m.kind === "percent"
                          ? m.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
                          : m.label
                      }
                      hint={
                        m.kind === "percent"
                          ? "Probabilidade registrada pelo modelo. Não usa odds."
                          : m.hint
                      }
                    />
                    <MetricCell
                      label="Mercado · odd"
                      tone="muted"
                      value="Sem jogo oficial"
                      hint="Listado só no catálogo Gamma: sem partida oficial vinculada, nenhuma odd é exibida no card."
                    />
                  </>
                );
              })()}
              when={date}
              timer={<KickoffCountdown kickoff={game.gameStartTime} unconfirmedSource />}
            />
          </button>
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[85vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="pr-6 text-left text-base">
            {game.team1} vs {game.team2}
          </DialogTitle>
          <DialogDescription className="text-left text-xs">
            {game.tournament} · {game.format} · {date}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-primary">
              {pick ? "PALPITE · " + pick.label : report ? "SEM PALPITE · dados insuficientes" : "Pesquisa indisponível"}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <p className="text-base font-bold">{chosen ?? "Sem vantagem demonstrada"}</p>
              {pick && !pick.exploratory && pick.percent !== null && (
                <span className="font-mono text-lg font-bold tabular-nums text-primary">
                  {pick.percent.toFixed(1).replace(".", ",")}%
                </span>
              )}
            </div>
            {pick && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {speculative
                  ? "Escolha recreativa por desempate nominal, sem evidência de superioridade e sem stake. Não registrar como probabilidade."
                  : pick.exploratory
                    ? "Preferência exploratória, sem probabilidade calibrada ou garantia."
                    : "Probabilidade histórica registrada. Não garante vitória."}
              </p>
            )}
            {pick && !speculative && (
              <div className="mt-2 space-y-1 text-[10px] leading-4 text-muted-foreground">
                <div className="flex items-center gap-2">
                  <EvidenceBars
                    level={display.level}
                    legend
                    detail={pick.exploratory ? "Exploratório" : "Modelo"}
                  />
                  <span>Barras = evidência verificada antes do jogo, não chance de vitória.</span>
                </div>
                {display.evidence?.reasons.map((r) => (
                  <p key={r}>{r}</p>
                ))}
              </div>
            )}
          </div>
          {report && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-md border p-3">
                  <p className="truncate font-semibold" title={game.team1}>
                    {game.team1}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {report.team1Wins} vitórias / {report.team1Matches} séries
                  </p>
                </div>
                <div className="rounded-md border p-3">
                  <p className="truncate font-semibold" title={game.team2}>
                    {game.team2}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {report.team2Wins} vitórias / {report.team2Matches} séries
                  </p>
                </div>
              </div>
              {assessment && assessment.kind === "exploratory_form" && (
                <p className="text-xs font-semibold">
                  Índice histórico: {game.team1} {(assessment.probability1 * 100).toFixed(1).replace(".", ",")}% /{" "}
                  {game.team2} {(assessment.probability2 * 100).toFixed(1).replace(".", ",")}%
                </p>
              )}
              {researchName && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs">
                  <strong>Leitura experimental: {researchName}</strong>
                  <span className="mt-1 block text-muted-foreground">
                    Somente forma histórica; confronto ainda sem vínculo oficial.
                    Sem probabilidade calibrada e sem recomendação de aposta.
                  </span>
                </p>
              )}
              <div className="space-y-2">
                <p className="text-xs font-bold">Opinião do 7x Intelligence AI</p>
                {assessment?.botViews
                  .filter((bot) => bot.mode === "ai")
                  .map((bot) => (
                    <div key={bot.mode} className="space-y-1 rounded-md border p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <strong>{bot.label}</strong>
                        <span
                          className={
                            bot.side ? "font-semibold text-primary" : "text-muted-foreground"
                          }
                        >
                          {bot.side === "team1"
                            ? game.team1
                            : bot.side === "team2"
                              ? game.team2
                              : "Sem seleção"}
                        </span>
                      </div>
                      {bot.basis === "hypothesis" && (
                        <p className="text-[10px] font-semibold text-warning">
                          {researchName
                            ? "Tendência de forma não validada, sem aposta oficial ou stake."
                            : "Sem seleção verificável; 0 unidades de stake."}
                        </p>
                      )}
                      {bot.evidence.map((e, i) => (
                        <p key={i} className="text-[11px] leading-4 text-muted-foreground">
                          {e}
                        </p>
                      ))}
                    </div>
                  ))}
                {!assessment && (
                  <p className="text-xs text-muted-foreground">
                    Sem informações suficientes para avaliar o confronto.
                  </p>
                )}
              </div>
              <div className="rounded-md border p-3 text-xs">
                <p className="mb-1 font-semibold">Análise completa</p>
                <p className="leading-5 text-muted-foreground">{report.explanation}</p>
                {report.h2h.total > 0 && (
                  <p className="mt-2 leading-5 text-muted-foreground">
                    Confrontos diretos registrados: {report.h2h.team1Wins} a {report.h2h.team2Wins}{" "}
                    em {report.h2h.total} séries.
                  </p>
                )}
              </div>
            </div>
          )}
          {!report && (
            <p className="text-xs text-muted-foreground">
              {researchError
                ? "A pesquisa histórica não está disponível agora."
                : loading
                  ? "Consultando partidas históricas reais…"
                  : "Aguardando vinculação das equipes ao histórico."}
            </p>
          )}
          <p className="text-[11px] leading-5 text-muted-foreground">
            Fonte: histórico real PandaScore e catálogo da Polymarket. A leitura exploratória não é
            aposta registrada no Bot WinRate e não inclui odds executáveis até a verificação do
            mercado.
          </p>
          <a
            href={game.marketUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            Ver mercado na Polymarket <ExternalLink className="size-3.5" />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PolymarketExtraCatalog({
  games,
  quotes,
  analyses,
  loading,
  researchError,
  tz,
  team,
  date,
  format,
  tournament,
}: {
  games: PolymarketCatalogGame[];
  quotes: Record<string, QuoteResult>;
  analyses: Record<string, CatalogGameAnalysis>;
  loading: boolean;
  researchError: boolean;
  tz: string;
  team: string;
  date: string;
  format: string;
  tournament: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const [includeStarted, setIncludeStarted] = useState(false);
  const known = useMemo(() => new Set(Object.values(quotes).map((x) => x.marketId)), [quotes]);
  const remaining = useMemo(
    () =>
      games.filter((g) => {
        if (known.has(g.marketId)) return false;
        if (format !== "all" && g.format !== format) return false;
        if (team && ![g.team1, g.team2].join(" ").toLowerCase().includes(team.toLowerCase()))
          return false;
        if (date && dayKey(g.gameStartTime, tz) !== date) return false;
        if (tournament !== "all") {
          const normalized = (value: string) =>
            value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
          if (normalized(g.tournament) !== tournament) return false;
        }
        return true;
      }),
    [games, known, tz, team, date, format, tournament],
  );
  const now = Date.now();
  const isStarted = (g: PolymarketCatalogGame) =>
    g.startedBySchedule || Date.parse(g.gameStartTime) <= now;
  const started = remaining.filter(isStarted);
  const selectable = includeStarted ? remaining : remaining.filter((g) => !isStarted(g));
  const visible = showAll ? selectable : selectable.slice(0, 16);
  return (
    <section className="space-y-3">
      <SectionTitle
        eyebrow="Descoberta direta da Polymarket"
        title="Outros mercados de CS2"
        right={
          <span className="text-xs tabular-nums text-muted-foreground">{selectable.length}</span>
        }
      />
      {started.length > 0 && (
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={includeStarted}
            onChange={(e) => {
              setIncludeStarted(e.target.checked);
              setShowAll(false);
            }}
            className="accent-primary"
          />
          Mostrar {started.length} mercados com início previsto já ultrapassado
        </label>
      )}
      {!selectable.length ? (
        <Card className="p-3 text-xs text-muted-foreground">
          Nenhum mercado adicional para os filtros selecionados.
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visible.map((g) => (
              <CatalogMatchCard
                key={g.marketId}
                game={g}
                report={analyses[g.marketId]}
                loading={loading}
                researchError={researchError}
                tz={tz}
              />
            ))}
          </div>
          {selectable.length > 16 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="rounded-md border px-3 py-2 text-xs font-semibold hover:bg-accent"
            >
              {showAll
                ? "Mostrar menos"
                : "Mostrar todos os " + selectable.length + " mercados adicionais"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
