import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/app-shell";
import { NotificationItem } from "@/components/notification-bell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useMarkNotificationsRead, useNotifications } from "@/lib/use-social";

export const Route = createFileRoute("/_authenticated/notificacoes")({
  head: () => ({ meta: [{ title: "Notificações | 7x Intelligence" },
      { "name": "description", "content": "Avisos privados e resultados dos seus palpites no 7x Intelligence." },
      { "property": "og:title", "content": "Notificações | 7x Intelligence" },
      { "property": "og:description", "content": "Avisos privados e resultados dos seus palpites no 7x Intelligence." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ] }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const q = useNotifications();
  const mark = useMarkNotificationsRead();
  const items = q.data?.items ?? [];
  return (
    <AppShell>
      <PageHeader
        eyebrow="Sua conta"
        title="Notificações"
        description="Resultados dos seus palpites na Arena e avisos da plataforma. Só você vê as suas."
        right={q.unread > 0 ? (
          <Button variant="outline" onClick={() => mark.mutate("all")} disabled={mark.isPending}>
            Marcar todas como lidas ({q.unread})
          </Button>
        ) : undefined}
      />
      <Card className="overflow-hidden p-0">
        {q.isPending && <p className="p-6 text-sm text-muted-foreground">Carregando…</p>}
        {q.isError && <p className="p-6 text-sm text-destructive">Não foi possível carregar suas notificações.</p>}
        {q.data && !q.data.available && (
          <p className="p-6 text-sm text-muted-foreground">
            As notificações ainda não estão ativas neste servidor. Elas começam a aparecer assim que a atualização do banco for aplicada.
          </p>
        )}
        {q.data?.available && items.length === 0 && (
          <p className="p-6 text-sm text-muted-foreground">
            Nenhuma notificação ainda. Quando um palpite seu for liquidado pelo placar oficial, o aviso aparece aqui.
          </p>
        )}
        <div className="divide-y divide-border/60">
          {items.map((n) => (
            <NotificationItem key={n.id} n={n} onOpen={() => n.readAt === null && mark.mutate([n.id])} />
          ))}
        </div>
      </Card>
    </AppShell>
  );
}
