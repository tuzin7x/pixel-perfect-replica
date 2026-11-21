import { Link } from "@tanstack/react-router";
import { Bell, CheckCircle2, Info, MessageSquare, TrendingUp, XCircle, Undo2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMarkNotificationsRead, useNotifications } from "@/lib/use-social";
import { unreadBadgeLabel, type NotificationKind, type NotificationRow } from "@/lib/social/notifications";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const ICON: Record<NotificationKind, { icon: typeof Bell; tone: string }> = {
  arena_won: { icon: CheckCircle2, tone: "bg-success/15 text-success" },
  arena_lost: { icon: XCircle, tone: "bg-destructive/15 text-destructive" },
  arena_void: { icon: Undo2, tone: "bg-warning/15 text-warning" },
  rank_up: { icon: TrendingUp, tone: "bg-primary/15 text-primary" },
  community: { icon: MessageSquare, tone: "bg-primary/15 text-primary" },
  system: { icon: Info, tone: "bg-info/15 text-info" },
};

export function NotificationItem({ n, onOpen }: { n: NotificationRow; onOpen?: () => void }) {
  const { icon: Icon, tone } = ICON[n.kind] ?? ICON.system;
  const body = (
    <>
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tone)}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{n.title}</span>
        {n.body && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{n.body}</span>}
        <span className="mt-0.5 block text-[11px] text-muted-foreground/80">{formatDateTime(n.createdAt)}</span>
      </span>
      {n.readAt === null && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]" aria-label="Não lida" />}
    </>
  );
  const cls = cn("flex gap-3 px-4 py-3 text-left transition-colors hover:bg-surface", n.readAt === null && "bg-primary/[0.06]");
  return n.link ? <Link to={n.link as never} onClick={onOpen} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function NotificationBell({ privateHeader = false }: { privateHeader?: boolean }) {
  const q = useNotifications();
  const mark = useMarkNotificationsRead();
  const items = (q.data?.items ?? []).filter(n => !privateHeader || n.kind === "system" || n.kind === "community");
  const visibleUnread = items.filter(n => n.readAt === null).map(n => n.id);
  const unread = privateHeader ? visibleUnread.length : q.unread;
  return (
    <Popover>
      <PopoverTrigger
        className="relative flex size-11 items-center justify-center rounded-xl border border-border/70 bg-surface outline-none transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring sm:size-10"
        data-unread={unread}
      >
        <Bell className="size-5" aria-hidden="true" />
        {/* Accessible name = visible text (axe label-content-name-mismatch): "Notificações" is
            sr-only and the badge number is the same one the side menu shows. */}
        <span className="sr-only">Notificações{unread > 0 ? ", " : ""}</span>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground shadow-[0_0_10px_var(--primary)]">
            {unreadBadgeLabel(unread)}
          </span>
        )}
        {unread > 0 && <span className="sr-only"> não lidas</span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] overflow-hidden border-primary/30 p-0 shadow-[0_0_40px_-10px_var(--primary)]">
        <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3">
          <p className="font-display text-base font-extrabold">Notificações</p>
          {unread > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">{unreadBadgeLabel(unread)} novas</span>}
          {unread > 0 && (
            <button type="button" onClick={() => mark.mutate(privateHeader ? visibleUnread : "all")} className="ml-auto inline-flex min-h-11 items-center text-xs text-primary hover:underline sm:min-h-0">
              Marcar todas como lidas
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {q.isPending && <p className="px-4 py-6 text-center text-sm text-muted-foreground">Carregando…</p>}
          {q.data && !q.data.available && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">As notificações ainda não estão ativas neste servidor.</p>
          )}
          {q.data?.available && items.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma notificação para exibir.</p>
          )}
          {items.slice(0, 8).map((n) => (
            <NotificationItem key={n.id} n={n} onOpen={() => n.readAt === null && mark.mutate([n.id])} />
          ))}
        </div>
        <Link to="/notificacoes" className="block border-t border-border/70 py-3 text-center text-sm font-semibold text-primary hover:bg-surface">
          Ver todas as notificações
        </Link>
      </PopoverContent>
    </Popover>
  );
}
