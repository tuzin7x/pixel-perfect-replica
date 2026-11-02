import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, KeyRound, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, ImplBadge, SectionTitle, SourceStatusBadge } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { currentUserQuery, dataSourcesQuery, matchesQuery, predictionsQuery, syncLogsQuery } from "@/lib/queries";
import { getProviderEnvStatus, runManualSync } from "@/lib/admin.functions";
import { IMPLEMENTATION_STATUS } from "@/lib/implementation-status";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Administração — CS2 Intelligence" },
      { name: "description", content: "Integrações, sincronizações e estado de implementação." },
      { property: "og:title", content: "Administração — CS2 Intelligence" },
      { property: "og:description", content: "Painel administrativo da plataforma." },
    ],
  }),
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(currentUserQuery);
    if (!me?.isAdmin) throw redirect({ to: "/painel" });
  },
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(dataSourcesQuery),
      context.queryClient.ensureQueryData(syncLogsQuery),
      context.queryClient.ensureQueryData(matchesQuery),
      context.queryClient.ensureQueryData(predictionsQuery),
    ]),
  component: Admin,
});

function Admin() {
  const qc = useQueryClient();
  const { data: sources } = useSuspenseQuery(dataSourcesQuery);
  const { data: logs } = useSuspenseQuery(syncLogsQuery);
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const { data: predictions } = useSuspenseQuery(predictionsQuery);
  const { data: me } = useQuery(currentUserQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;

  const fetchEnv = useServerFn(getProviderEnvStatus);
  const env = useQuery({ queryKey: ["provider_env"], queryFn: () => fetchEnv() });

  const sync = useServerFn(runManualSync);
  const syncMut = useMutation({
    mutationFn: (sourceId: string) => sync({ data: { sourceId } }),
    onSuccess: (r) => {
      if (r.status === "success") toast.success(r.message);
      else toast.error(r.message);
      qc.invalidateQueries({ queryKey: ["data_sync_logs"] });
      qc.invalidateQueries({ queryKey: ["data_sources"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell>
      <PageHeader eyebrow="Controle" title="Administração" description="Estado real de cada integração. Chaves e segredos nunca são exibidos — apenas se estão configurados." />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <Card className="p-4"><p className="tabular text-2xl font-semibold">{matches.length}</p><p className="text-xs text-muted-foreground">Partidas no banco</p></Card>
        <Card className="p-4"><p className="tabular text-2xl font-semibold">{predictions.length}</p><p className="text-xs text-muted-foreground">Partidas analisadas</p></Card>
        <Card className="p-4"><p className="tabular text-2xl font-semibold">—</p><p className="text-xs text-muted-foreground">Versão do modelo (nenhuma ativa)</p></Card>
      </div>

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
                  <Button size="sm" variant="outline" disabled={syncMut.isPending} onClick={() => syncMut.mutate(s.id)}>
                    <RefreshCw className={syncMut.isPending && syncMut.variables === s.id ? "animate-spin" : ""} /> Atualizar
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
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
        <SectionTitle eyebrow="Transparência" title="Estado de implementação" />
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Funcionalidade</TableHead>
                <TableHead>Etapa</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Observação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {IMPLEMENTATION_STATUS.map((i) => (
                <TableRow key={i.area}>
                  <TableCell className="font-medium">{i.area}</TableCell>
                  <TableCell className="tabular">{i.stage}</TableCell>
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
