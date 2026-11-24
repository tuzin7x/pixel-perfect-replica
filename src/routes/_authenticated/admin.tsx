import { useState } from "react";
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, KeyRound, RefreshCw, Search, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, ImplBadge, SectionTitle, SourceStatusBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { currentUserQuery, dataSourcesQuery, matchesQuery, predictionsQuery, modelVersionsQuery, syncLogsQuery, eloReportQuery } from "@/lib/queries";
import { getProviderEnvStatus, getAutomationSetupStatus, runManualSync, importHistoricalMatches, runPredictionEvaluation } from "@/lib/admin.functions";
import { LiquipediaRosterResearchPanel } from "@/components/liquipedia-roster-research-panel";
import { MapDataProbePanel } from "@/components/map-data-probe-panel";
import { DataCoveragePanel } from "@/components/data-coverage-panel";
import { MlAdminPanel } from "@/components/ml-admin-panel";
import { MembersAdminPanel } from "@/components/members-admin-panel";
import { AccountApprovalsPanel } from "@/components/account-approvals-panel";
import { SystemHealthPanel } from "@/components/system-health-panel";
import { ModelQualityPanel } from "@/components/model-quality-panel";
import { ActivePlayersPanel } from "@/components/active-players-panel";
import { searchCS2WebSources } from "@/lib/firecrawl.functions";
import { getRankingIntegrationStatus } from "@/lib/firecrawl-ranking.functions";
import { get2026ArchiveStatus } from "@/lib/history-2026.functions";
import { IMPLEMENTATION_STATUS } from "@/lib/implementation-status";
import { CitoTestPanel } from "@/components/cito-test-panel";
import { CitoProPanel } from "@/components/cito-pro-panel";
import { TrainingReadinessPanel } from "@/components/training-readiness-panel";
import { FaceitAwpyAdminPanel } from "@/components/faceit-awpy-admin-panel";
import { CoverageAdminPanel } from "@/components/coverage-admin-panel";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Administração — 7x Intelligence" },
      { name: "description", content: "Integrações, sincronizações e estado de implementação." },
      { property: "og:title", content: "Administração — 7x Intelligence" },
      { property: "og:description", content: "Painel administrativo da plataforma." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  beforeLoad: async ({ context }) => {
    // Lazy import: beforeLoad is not code-split (keeps Supabase off public pages).
    const { currentUserQuery } = await import("@/lib/queries");
    // Always re-read the role: a granted or removed cargo applies at once, never from an old cache.
    const me = await context.queryClient.fetchQuery({ ...currentUserQuery, staleTime: 0 }).catch(() => null);
    if (!me?.canAdministrate) throw redirect({ to: "/painel" });
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(dataSourcesQuery),
      context.queryClient.ensureQueryData(syncLogsQuery),
      context.queryClient.ensureQueryData(matchesQuery),
      context.queryClient.ensureQueryData(predictionsQuery),
      context.queryClient.ensureQueryData(modelVersionsQuery),
      context.queryClient.ensureQueryData(eloReportQuery),
    ]),
  component: Admin,
});

function Admin() {
  const qc = useQueryClient();
  const { data: sources } = useSuspenseQuery(dataSourcesQuery);
  const { data: logs } = useSuspenseQuery(syncLogsQuery);
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const { data: predictions } = useSuspenseQuery(predictionsQuery);
  const { data: modelVersions } = useSuspenseQuery(modelVersionsQuery);
  const { data: elo } = useSuspenseQuery(eloReportQuery);
  const activeModels = modelVersions.filter((model) => model.status === "active");
  const latestActive = activeModels[0] ?? null;
  const { data: me } = useQuery(currentUserQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;

  const fetchEnv = useServerFn(getProviderEnvStatus);
  const env = useQuery({ queryKey: ["provider_env"], queryFn: () => fetchEnv() });
  const getAutomation = useServerFn(getAutomationSetupStatus);
  const cron = useQuery({ queryKey: ["cron_setup_status"], queryFn: () => getAutomation(), staleTime: 30_000, refetchInterval: 60_000, refetchIntervalInBackground: false });

  const rankingSetupFn=useServerFn(getRankingIntegrationStatus);
  const rankingSetup=useQuery({queryKey:["firecrawl_rankings_setup"],queryFn:()=>rankingSetupFn()});
  const fetchYear2026=useServerFn(get2026ArchiveStatus);
  const year2026=useQuery({
    queryKey:["history_2026_status"],
    queryFn:()=>fetchYear2026(),
    staleTime:60_000,refetchInterval:120_000,
    refetchIntervalInBackground:false,
  });

  const [searchQuery, setSearchQuery] = useState("próximas partidas profissionais de CS2");
  const firecrawlSearchFn = useServerFn(searchCS2WebSources);
  const firecrawlSearch = useMutation({
    mutationFn: (query: string) => firecrawlSearchFn({ data: { query } }),
    onError: (e: Error) => toast.error(e.message),
  });

  const predictNow = useServerFn(runPredictionEvaluation);
  const predictionJob=useMutation({
    mutationFn:()=>predictNow(),
    onSuccess:(data)=>{
      if(data.skippedReason)toast.warning(data.skippedReason);
      else toast.success("Modelo atualizado: "+data.predictionsInserted+
        " previsões novas; "+data.predictionsResolved+" avaliações resolvidas.");
      qc.invalidateQueries({queryKey:["predictions"]});
      qc.invalidateQueries({queryKey:["model_versions"]});
      qc.invalidateQueries({queryKey:["backtest_results"]});
    },
    onError:(error:Error)=>toast.error(error.message),
  });
  const historySync = useServerFn(importHistoricalMatches);
  const historyMut = useMutation({
    mutationFn: () => historySync(),
    onSuccess: (result) => {
      toast.success(`${result.imported} resultados históricos processados.`);
      if (result.modelError) toast.warning("Modelo: " + result.modelError);
      else if (result.modelStatus?.skippedReason) toast.warning(result.modelStatus.skippedReason);
      qc.invalidateQueries({ queryKey: ["elo_report_v1"] });
      qc.invalidateQueries({ queryKey: ["matches"] });
      qc.invalidateQueries({ queryKey: ["data_sync_logs"] });
      qc.invalidateQueries({ queryKey: ["predictions"] });
      qc.invalidateQueries({ queryKey: ["model_versions"] });
      qc.invalidateQueries({ queryKey: ["backtest_results"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const sync = useServerFn(runManualSync);
  const syncMut = useMutation({
    mutationFn: (sourceId: string) => sync({ data: { sourceId } }),
    onSuccess: (r) => {
      if (r.status === "success") toast.success(r.message);
      else toast.error(r.message);
      qc.invalidateQueries({ queryKey: ["data_sync_logs"] });
      qc.invalidateQueries({ queryKey: ["data_sources"] });
      qc.invalidateQueries({ queryKey: ["matches"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell>
      <PageHeader eyebrow="Controle" title="Administração" description="Estado real de cada integração. Chaves e segredos nunca são exibidos — apenas se estão configurados." />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <Card className="p-4"><p className="tabular text-2xl font-semibold">{matches.length}</p><p className="text-xs text-muted-foreground">Partidas no banco</p></Card>
        <Card className="p-4"><p className="tabular text-2xl font-semibold">{predictions.length}</p><p className="text-xs text-muted-foreground">Previsões registradas</p></Card>
        <Card className="p-4"><p className="truncate text-base font-semibold" title={latestActive?.name ?? "Aguardando validação"}>{latestActive?.name ?? "Aguardando histórico"}</p><p className="text-xs text-muted-foreground">Modelo registrado · {activeModels.length} ativo(s)</p></Card>
      </div>

      {/* What needs action first (designer review 2026-11-09). */}
      <AccountApprovalsPanel />
      <SystemHealthPanel />
      <ModelQualityPanel />
      <MembersAdminPanel />
      <CoverageAdminPanel />
      <TrainingReadinessPanel />
      <FaceitAwpyAdminPanel />
      <LiquipediaRosterResearchPanel />
      <MlAdminPanel />
      <ActivePlayersPanel />
      <MapDataProbePanel />
      <DataCoveragePanel />

      <section className="mb-10">
        <SectionTitle eyebrow="Provedores" title="Integrações" />
        <div className="grid gap-4 lg:grid-cols-2">
          {sources.map((s) => {
            const e = env.data?.[s.id];
            return (
              <Card key={s.id} className="flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{s.name}</h3>
                    <p className="text-xs text-muted-foreground">{s.kind === "api" ? "API" : "Coleta web"} · prioridade {s.priority}</p>
                  </div>
                  <SourceStatusBadge status={s.status} />
                </div>
                <p className="text-sm text-muted-foreground">{s.description}</p>
                {s.license_note && <p className="text-xs text-warning">{s.license_note}</p>}
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant={e?.implemented ? "success" : "muted"}>
                    {e?.implemented ? "Código de integração pronto" : "Código de integração não implementado"}
                  </Badge>
                  {env.isLoading && <Badge variant="muted">verificando credenciais…</Badge>}
                  {env.isError && <Badge variant="danger">Erro ao verificar credenciais</Badge>}
                  {e?.credentials.map((c) => (
                    <Badge key={c.name} variant={c.present ? "success" : "warning"}>
                      <KeyRound className="mr-1 size-3" />
                      {c.name}: {c.present ? "configurada" : "ausente"}
                    </Badge>
                  ))}
                </div>
                <div className="mt-auto flex items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
                  <div>
                    <p>Última sincronização: {s.last_sync_at ? formatDateTime(s.last_sync_at, tz) : "nunca"}</p>
                    {s.last_error && <p className="mt-1 text-destructive">{s.last_error}</p>}
                  </div>
                  <Button size="sm" variant="outline" disabled={syncMut.isPending || s.id==="firecrawl" || s.id==="hltv" || s.id==="faceit"} onClick={() => syncMut.mutate(s.id)}>
                    <RefreshCw className={syncMut.isPending && syncMut.variables === s.id ? "animate-spin" : ""} /> Atualizar
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Dados em tempo real" title="CitoAPI ao vivo" />
        <CitoTestPanel />
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Pesquisa e avaliação" title="Cito Pro+" />
        <CitoProPanel />
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Rankings CS2" title="Integração Firecrawl Monitor" />
        <Card className="space-y-4 p-5">
          <p className="text-sm leading-6 text-muted-foreground">
            O ranking da página principal usa a CitoAPI: rankings Mundial e Valve VRS
            independentes, com consulta autenticada, cache e controle de cota.
            O Firecrawl monitora as páginas da HLTV separadamente. Receber um webhook
            assinado não significa importar dados ou confirmar licença de republicação.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant={rankingSetup.data?.citoRankingKeyConfigured?"success":"warning"}>
              CitoAPI Rankings: {rankingSetup.data?.citoRankingKeyConfigured?"chave configurada":"chave ausente"}
            </Badge>
            <Badge variant={rankingSetup.data?.licenseApproved?"success":"warning"}>
              Uso autorizado: {rankingSetup.data?.licenseApproved?"habilitado":"não confirmado"}
            </Badge>
            <Badge variant={rankingSetup.data?.webhookSecretConfigured?"success":"warning"}>
              Webhook assinado: {rankingSetup.data?.webhookSecretConfigured?"configurado":"secret ausente"}
            </Badge>
            <Badge variant={rankingSetup.data?.firecrawlKeyConfigured?"success":"warning"}>
              Chave Firecrawl: {rankingSetup.data?.firecrawlKeyConfigured?"configurada":"ausente"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Monitor: {rankingSetup.data?.monitorId??"verificando…"} · Endpoint: /api/webhooks/firecrawl-ranking.
            Ative o webhook em Notifications no Firecrawl e use os eventos monitor.page.
            A assinatura é gerada com o segredo da conta Firecrawl, nunca com a chave da API.
          </p>
          <p className="text-xs text-muted-foreground">
            Último webhook autenticado: {rankingSetup.data?.lastAuthenticatedWebhookAt
              ? formatDateTime(rankingSetup.data.lastAuthenticatedWebhookAt,tz)
              : "nenhum evento assinado recebido"}
            {rankingSetup.data?.lastAuthenticatedWebhookEvent
              ? " · "+rankingSetup.data.lastAuthenticatedWebhookEvent : ""}.
            Um webhook autenticado prova somente o recebimento do evento, não a importação de rankings.
          </p>
          <p className="text-xs text-warning">
            O monitor da HLTV é independente e não alimenta os rankings CitoAPI. A HLTV
            restringe scraping e republicação. Não habilite HLTV_RANKING_REUSE_APPROVED
            sem autorização adequada. Nunca exponha segredos ou tokens.
          </p>
        </Card>
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Pesquisa autorizada" title="Busca Firecrawl" />
        <Card className="space-y-4 p-5">
          <p className="text-sm text-muted-foreground">
            Consulte links de fontes web permitidas. Esta busca pode consumir créditos do Firecrawl;
            resultados ainda não são importados para o banco de partidas. HLTV está excluída.
          </p>
          <form
            className="flex flex-col gap-3 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (searchQuery.trim().length >= 3) firecrawlSearch.mutate(searchQuery);
            }}
          >
            <Input
              aria-label="Pesquisar informações de CS2 na web"
              value={searchQuery}
              maxLength={120}
              placeholder="Ex.: torneios de CS2 nesta semana"
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <Button type="submit" disabled={firecrawlSearch.isPending || searchQuery.trim().length < 3}>
              <Search className="size-4" />
              {firecrawlSearch.isPending ? "Pesquisando…" : "Pesquisar"}
            </Button>
          </form>
          {firecrawlSearch.data && (
            <div className="space-y-3 border-t pt-4">
              <p className="text-xs text-muted-foreground">
                {firecrawlSearch.data.results.length} resultado(s) · consulta em{" "}
                {formatDateTime(firecrawlSearch.data.fetchedAt, tz)}
                {firecrawlSearch.data.creditsUsed !== null
                  ? ` · créditos usados: ${firecrawlSearch.data.creditsUsed}`
                  : ""}
              </p>
              {firecrawlSearch.data.results.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma página elegível encontrada.</p>
              ) : (
                firecrawlSearch.data.results.map((result) => (
                  <div key={result.url} className="rounded-lg border p-3">
                    <a
                      href={result.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary underline-offset-4 hover:underline"
                    >
                      {result.title}
                    </a>
                    <p className="mt-1 text-sm text-muted-foreground">{result.description}</p>
                    <p className="mt-1 break-all text-xs text-muted-foreground">{result.url}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </Card>
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Automação" title="Sincronização 24/7" />
        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="muted">GitHub OIDC + cron gerenciado</Badge>
            <Badge variant="muted">Agenda: 15 min · Ao vivo: 3-5 min · Liquidação: 5 min</Badge>
            <Badge variant={cron.data?.jobs?.every(job=>job.state==="ok")?"success":"warning"}>
              {cron.isError?"Falha ao ler status":
                cron.data?.jobs?.every(job=>job.state==="ok")?"Jobs recentes confirmados":
                "Verificar execução dos jobs"}
            </Badge>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            Estado calculado a partir de execuções realmente registradas no banco, não apenas da configuração do cron.
            O código da prévia pode ser mais novo que o site publicado.
          </p>
          {cron.isError&&<p className="text-xs text-amber-500">Não foi possível consultar o monitoramento. Nenhum job foi considerado saudável por padrão.</p>}
          <div className="space-y-2">
            {cron.data?.jobs?.map(job=><div key={job.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 p-2 text-xs">
              <Badge variant={job.state==="ok"?"success":job.state==="waiting"?"muted":"warning"}>
                {job.state==="ok"?"OK":job.state==="waiting"?"Sem execução":job.state==="down"?"Atrasado": "Atenção"}
              </Badge>
              <span className="font-medium">{job.label}</span>
              <span className="text-muted-foreground">{job.summary}</span>
              <span className="w-full text-muted-foreground">
                Última tentativa: {job.lastAttemptAt?formatDateTime(job.lastAttemptAt,tz):"nenhuma"}
                {" · "}último sucesso: {job.lastSuccessAt?formatDateTime(job.lastSuccessAt,tz):"nenhum"}
              </span>
            </div>)}
          </div>
          {cron.data?.shadow&&<div className="space-y-1 rounded-lg border border-border/70 p-3 text-xs">
            <p className="font-semibold">Elo vs. V5 · Coleta prospectiva</p>
            {cron.data.shadow.available?<div className="space-y-1 text-muted-foreground">
              <p>Registros por modelo: {cron.data.shadow.pending} pendentes · {cron.data.shadow.settled} liquidados · {cron.data.shadow.voided} anulados</p>
              <p>Última previsão gravada: {cron.data.shadow.latestRecordedAt?formatDateTime(cron.data.shadow.latestRecordedAt,tz):"nenhuma registrada"}</p>
              {cron.data.shadow.coverage ? (
                <div className="space-y-1 rounded-md border border-border/60 p-2">
                  <p className="font-semibold text-foreground">Cobertura dos próximos jogos (24 h)</p>
                  <p>{cron.data.shadow.coverage.eligible} partidas elegíveis · {cron.data.shadow.coverage.paired} com Elo + V5 · {cron.data.shadow.coverage.partial} com um único modelo · {cron.data.shadow.coverage.missing} sem nenhum registro</p>
                  {cron.data.shadow.coverage.missingWithin30Min > 0 && (
                    <p className="font-medium text-amber-500" role="alert">
                      {cron.data.shadow.coverage.missingWithin30Min} partida(s) começam em até 30 minutos sem o par completo de previsões.
                    </p>
                  )}
                  {cron.data.shadow.coverage.truncated && (
                    <p className="text-amber-500">Prévia limitada às primeiras 300 partidas: não representa a cobertura total.</p>
                  )}
                  {cron.data.shadow.coverage.eligible === 0 && (
                    <p>Nenhuma partida elegível confirmada nesta janela. Não significa que o bot tenha previsto 100% dos jogos.</p>
                  )}
                </div>
              ) : <p className="text-amber-500">Cobertura prospectiva indisponível; não é seguro assumir zero faltantes.</p>}
              <p>Contagens não são partidas nem taxa de acerto. A criação automática no site publicado depende da versão efetivamente implantada.</p>
            </div>:<p className="text-amber-500">Ledger shadow indisponível. Verifique a migração e as permissões; não foi assumido zero.</p>}
          </div>}
          <a href="https://github.com/tuzin7x/pixel-perfect-replica/actions/workflows/cs2-sync.yml"
            target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-semibold text-primary hover:underline">
            Consultar execuções no GitHub
          </a>
        </Card>
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Dados de treinamento" title="Importar resultados históricos"/>
        <Card className="mb-3 space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Arquivo CS2 2026 · Todas as equipes da PandaScore</p>
            <Badge variant={year2026.data?.completed?"success":"warning"}>
              {year2026.data?.completed?"2026 conferido até a fronteira de janeiro":
                year2026.data?.latestStatus==="not_started"?"Coleta ainda não iniciada":
                year2026.isPending?"Consultando progresso…":"Coleta em andamento"}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <p><span className="font-bold tabular-nums">
              {year2026.data?.finished2026Count.toLocaleString("pt-BR")??"—"}
              </span> partidas de 2026 no banco</p>
            <p>Página processada: <strong>{year2026.data?.lastPage??"—"}</strong></p>
            <p>Último lote: <strong>{year2026.data?.lastBatchValid??"—"}</strong> resultados válidos</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Importa automaticamente duas páginas por lote, a cada 15 minutos,
            até encontrar partidas anteriores a 1º de janeiro de 2026.
            Sem restrição por equipe, ranking ou campeonato. O total depende
            da cobertura histórica da fonte e cresce conforme os lotes chegam.
          </p>
          {year2026.data?.latestError&&
            <p className="text-xs text-destructive">Última execução: {year2026.data.latestError}</p>}
          {year2026.isError&&
            <p className="text-xs text-warning">Não foi possível consultar o andamento da importação.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/partidas-anteriores" className="text-sm font-semibold text-primary hover:underline">
              Consultar partidas anteriores de 2026
            </Link>
            <Button variant="outline" size="sm" disabled={year2026.isFetching}
              onClick={()=>void year2026.refetch()}>Atualizar contagem</Button>
          </div>
        </Card>
        <Card className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold">Base histórica para ranking e previsões</p>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              Consulta até seis páginas de partidas oficialmente finalizadas na PandaScore.
              A coleta diária avança pelas páginas de resultados e grava seu checkpoint; a consulta manual consome a cota da fonte.
              Jogos cancelados, empatados ou sem vencedor confirmado não entram no modelo.
            </p>
          </div>
          <Button disabled={historyMut.isPending || syncMut.isPending} variant="outline"
            onClick={() => historyMut.mutate()}>
            <RefreshCw className={historyMut.isPending ? "size-4 animate-spin" : "size-4"}/>
            {historyMut.isPending ? "Importando…" : "Importar histórico"}
          </Button>
        </Card>
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Modelo quantitativo" title="Previsões e validação" />
        <Card className="mb-3 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><p className="text-xl font-semibold tabular-nums">{elo.finishedCount}</p>
            <p className="text-xs text-muted-foreground">Resultados válidos para Elo</p></div>
          <div><p className="text-xl font-semibold tabular-nums">{Math.max(0, 50 - elo.finishedCount)}</p>
            <p className="text-xs text-muted-foreground">Resultados que faltam para o mínimo global</p></div>
          <div><p className="text-xl font-semibold tabular-nums">{elo.predictions.filter((p) => p.sufficientData).length}</p>
            <p className="text-xs text-muted-foreground">Confrontos com amostra mínima por equipe</p></div>
          <div><p className="text-xl font-semibold tabular-nums">{elo.evaluation.count}</p>
            <p className="text-xs text-muted-foreground">Partidas avaliadas cronologicamente</p></div>
          {elo.finishedCount < 50 && <p className="text-xs text-warning sm:col-span-2 lg:col-span-4">
            Sem histórico suficiente para previsões numéricas auditáveis: são exigidos 50 resultados oficiais válidos
            e pelo menos 5 partidas por equipe. A coleta gradual não garante que todos os confrontos se qualifiquem.
          </p>}
        </Card>
        <Card className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold">Modelo independente de odds</p>
            <p className="mt-1 max-w-xl text-xs text-muted-foreground">
              Previsões Elo pré-jogo são registradas automaticamente quando há amostra suficiente.
              O modelo treinado só é usado após validação cronológica aceitável. Confira quantas previsões
              foram produzidas sem usar resultados futuros ou odds.
            </p>
          </div>
          <Button variant="outline" disabled={predictionJob.isPending} onClick={()=>predictionJob.mutate()}>
            <RefreshCw className={predictionJob.isPending?"size-4 animate-spin":"size-4"}/>
            {predictionJob.isPending?"Calculando…":"Verificar modelo agora"}
          </Button>
        </Card>
        {predictionJob.data&&<p className="mt-2 text-xs text-muted-foreground">
          Histórico: {predictionJob.data.historicFixtures} jogos ·
          Avaliados: {predictionJob.data.evaluated} ·
          Previsões novas: {predictionJob.data.predictionsInserted} ·
          Resultados resolvidos: {predictionJob.data.predictionsResolved}
          {predictionJob.data.skippedReason?" · "+predictionJob.data.skippedReason:""}
        </p>}
      </section>

      <section className="mb-10">
        <SectionTitle eyebrow="Logs" title="Histórico de sincronizações" />
        {logs.length === 0 ? (
          <EmptyState title="Nenhuma sincronização executada" />
        ) : (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Início</TableHead>
                  <TableHead>Fonte</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Itens</TableHead>
                  <TableHead>Mensagem</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="tabular whitespace-nowrap">{formatDateTime(l.started_at, tz)}</TableCell>
                    <TableCell>{l.source_id}</TableCell>
                    <TableCell>{l.job_type}</TableCell>
                    <TableCell>
                      {l.status === "success" ? (
                        <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 className="size-3.5" /> sucesso</span>
                      ) : l.status === "running" ? (
                        <span className="text-info">em execução</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-destructive"><XCircle className="size-3.5" /> {l.status === "partial" ? "parcial" : "erro"}</span>
                      )}
                    </TableCell>
                    <TableCell className="tabular text-right">{l.items_upserted}/{l.items_fetched}</TableCell>
                    <TableCell className="max-w-md text-xs text-muted-foreground">{l.error_message ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      <section>
        <SectionTitle eyebrow="Auditoria" title="Recursos e disponibilidade" />
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Funcionalidade</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Observação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {IMPLEMENTATION_STATUS.map((i) => (
                <TableRow key={i.area}>
                  <TableCell className="font-medium">{i.area}</TableCell>
                  <TableCell><ImplBadge state={i.state} /></TableCell>
                  <TableCell className="text-xs text-muted-foreground">{i.note || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>
    </AppShell>
  );
}
