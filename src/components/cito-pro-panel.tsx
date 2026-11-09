import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { getCitoProStatus } from "@/lib/cito-pro.functions";

const STATE_LABEL: Record<string, { text: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  desligado: { text: "Desligado", variant: "secondary" },
  aguardando_chave: { text: "Aguardando chave/segredo", variant: "outline" },
  aguardando_plano: { text: "Aguardando plano Pro", variant: "outline" },
  ativo: { text: "Ativo", variant: "default" },
};
const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("pt-BR"));

/** Admin: CitoAPI Pro integration status and the owner's activation checklist. Only aggregates, never secrets. */
export function CitoProPanel() {
  const fn = useServerFn(getCitoProStatus);
  const q = useQuery({ queryKey: ["cito_pro_status"], queryFn: () => fn(), staleTime: 60_000, refetchInterval: 120_000, refetchOnWindowFocus: false });
  if (q.isLoading) return <Card className="p-5 text-sm text-muted-foreground">Carregando estado da CitoAPI…</Card>;
  if (q.error || !q.data) return <Card className="p-5 text-sm text-destructive">Não foi possível ler o estado da CitoAPI.</Card>;
  const s = q.data;
  const label = STATE_LABEL[s.state] ?? STATE_LABEL["desligado"]!;
  return (
    <Card className="space-y-5 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={label.variant}>{label.text}</Badge>
        <Badge variant="outline">Plano: {s.quota?.tier ?? "desconhecido"}</Badge>
        <Badge variant="outline">Cota mensal: {n(s.quota?.remaining)} / {n(s.quota?.limit)}</Badge>
        {s.quota?.resetsAt && <Badge variant="outline">Renova: {formatDateTime(s.quota.resetsAt)}</Badge>}
        {!s.migrationApplied && <Badge variant="destructive">Migração 0100 pendente</Badge>}
      </div>
      {s.quotaError && <p className="text-sm text-destructive">{s.quotaError}</p>}
      <p className="text-sm leading-6 text-muted-foreground">
        Só pesquisa e avaliação: veto, estatística por mapa e odds da Cito nunca escolhem palpite, filtro ou aposta.
        Com a flag desligada nenhuma chamada Pro sai; o vínculo de séries (só o id da Cito) roda no máximo 1 vez por dia no plano grátis
        e para sozinho abaixo de 20 requisições restantes.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {([["Séries vinculadas", s.counts.links], ["Webhooks recebidos", s.counts.webhooks], ["Vetos datados", s.counts.vetoes],
          ["Linhas por mapa", s.counts.mapLines], ["Odds observadas", s.counts.odds]] as const).map(([k, v]) => (
          <div key={k} className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className="text-lg font-semibold tabular-nums">{n(v)}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 text-sm md:grid-cols-3">
        <div className="rounded-md border p-3">
          <div className="text-xs text-muted-foreground">Último webhook</div>
          {s.lastWebhook ? <div>{s.lastWebhook.event}{s.lastWebhook.is_test ? " (teste)" : ""} · {formatDateTime(s.lastWebhook.received_at)} · {s.lastWebhook.processing_status}</div> : <div>nenhum</div>}
        </div>
        <div className="rounded-md border p-3">
          <div className="text-xs text-muted-foreground">Último vínculo</div>
          {s.lastLink ? <div>{s.lastLink.status} · {formatDateTime(s.lastLink.started_at)}</div> : <div>nunca rodou</div>}
        </div>
        <div className="rounded-md border p-3">
          <div className="text-xs text-muted-foreground">Última coleta Pro</div>
          {s.lastCollect ? <div>{s.lastCollect.status} · {formatDateTime(s.lastCollect.started_at)}</div> : <div>nunca rodou</div>}
        </div>
      </div>
      {s.errors.length > 0 && (
        <div className="space-y-1 text-sm">
          <div className="text-xs text-muted-foreground">Erros recentes</div>
          {s.errors.map((e, i) => <div key={i} className="text-destructive">{formatDateTime(e.at)} · {e.job}: {e.message}</div>)}
        </div>
      )}
      <div className="space-y-2">
        <div className="text-sm font-medium">No dia da compra</div>
        <ul className="space-y-1 text-sm">
          {s.checklist.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              {c.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-500" /> : <Circle className="mt-0.5 h-4 w-4 text-muted-foreground" />}
              <span>{c.label}</span>
            </li>
          ))}
        </ul>
        <div className="rounded-md bg-muted p-3 text-xs">
          <div>URL do webhook: <code className="break-all">{s.webhookUrl}</code></div>
          <div>Eventos: <code>{s.subscribeEvents.join(", ")}</code></div>
          <div>Passo a passo: docs/integrations/cito-pro.md</div>
        </div>
      </div>
    </Card>
  );
}
