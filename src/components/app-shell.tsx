import { lazy, Suspense, useContext, useEffect, useRef, type ReactNode } from "react";
import { WalletBalanceChip } from "@/components/wallet-balance-chip";
const PositionDock = lazy(() => import("@/features/operations/position-dock").then((m) => ({ default: m.PositionDock })));
const BotChatDock = lazy(() => import("@/components/bot-chat-dock").then((m) => ({ default: m.BotChatDock })));
import { WelcomeNotice } from "@/components/welcome-notice";
import { usePageViewCount, usePresenceHeartbeat } from "@/lib/use-presence";
import { useBrowserAlerts } from "@/lib/use-browser-alerts";
import { useBigBetAlerts } from "@/features/terminal/components/use-big-bet-alerts";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Bot,
  BrainCircuit,
  ChevronRight,
  FlaskConical,
  LayoutDashboard,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Swords,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { DbStreamContext } from "@/lib/use-cs2-database-realtime";
import { useNotifications } from "@/lib/use-social";
import { unreadBadgeLabel } from "@/lib/social/notifications";
import { NotificationBell } from "@/components/notification-bell";
import { FixersAlertsBell } from "@/features/terminal/components/fixers-alerts-bell";
import { SuspiciousWalletNotifier } from "@/features/terminal/components/suspicious-notifier";
import { ProfileMenu } from "@/components/user-avatar";
import { clearSessionMirror } from "@/lib/first-paint/session-mirror";
import { SidebarNav, WorkspaceTabs, MOBILE_NAV_ITEMS } from "@/components/app-sidebar-nav";
import { destinationFor, getNavCategory } from "@/lib/nav-config";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; tag?: string; search?: Record<string, string> };

/** Exported for the pt-BR copy test (designer v1). */
/**
 * Navegação reorganizada (2026-11-21):
 * - Polymarket Fixers como seção principal destacada
 * - Validação com Bot WinRate e Histórico/Tests
 * - Itens secundários (Arena, Odds, Rankings, Comunidade) ocultos mas funcionais
 */
export const SIDE_NAV: NavItem[] = [
  { to: "/painel", label: "Painel", icon: LayoutDashboard },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/pro-terminal", label: "Polymarket Fixers", icon: Activity },
  { to: "/bot-winrate", label: "Validação", icon: Bot },
  { to: "/historico", label: "Histórico e testes", icon: FlaskConical },
  { to: "/modelos", label: "Laboratório", icon: BrainCircuit, tag: "NOVO" },
  { to: "/admin", label: "Administração", icon: ShieldCheck },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

export { Brand, Monogram } from "@/components/brand";
import { Brand } from "@/components/brand";

/** Global search: Ctrl+K focuses it; Enter opens Partidas filtered by the text. */
function GlobalSearch() {
  const ref = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form
      role="search"
      className="hidden h-10 w-full max-w-[520px] items-center gap-3 rounded-xl border border-border/70 bg-surface px-3.5 transition-colors focus-within:border-primary/50 md:flex"
      onSubmit={(e) => {
        e.preventDefault();
        const q = ref.current?.value.trim();
        if (q) navigate({ to: "/partidas-anteriores", search: { q } });
      }}
    >
      <Search className="size-[18px] text-muted-foreground" aria-hidden="true" />
      <label htmlFor="global-search" className="sr-only">Buscar equipe, campeonato ou partida</label>
      <input id="global-search" ref={ref} placeholder="Buscar equipe, campeonato ou partida..."
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
      <kbd className="rounded-md bg-muted px-2 py-0.5 font-sans text-[11px] text-muted-foreground">Ctrl + K</kbd>
    </form>
  );
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { data: me } = useQuery(currentUserQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "") || "/";
  const dbLive = useContext(DbStreamContext);
  const unread = useNotifications().unread;
  usePresenceHeartbeat(!!me);
  usePageViewCount(!!me, pathname);
  useBrowserAlerts();
  useBigBetAlerts(!!me?.isAdmin);

  const signOut = async () => {
    // First thing on logout: the access-token mirror goes away (first-paint/cookie.ts).
    clearSessionMirror();
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const side = me?.canAdministrate
    ? [...SIDE_NAV, { to: "/admin", label: "Administração", icon: ShieldCheck }]
    : SIDE_NAV;
  const liveLabel =
    dbLive === "connected" ? "Tempo real conectado" : dbLive === "connecting" ? "Conectando…" : "Reconectando dados…";

  return (
    <div className="hud-backdrop intel-shell min-h-screen">
      <WelcomeNotice />
      <SuspiciousWalletNotifier enabled={!!me?.isAdmin} />
      {me && <Suspense fallback={null}><PositionDock /></Suspense>}
      {me && <Suspense fallback={null}><BotChatDock /></Suspense>}
      {/* Top bar */}
      <header className="intel-topbar sticky top-0 z-40 border-b backdrop-blur-md">
        <div className="flex h-16 items-center gap-2 pr-2 sm:gap-4 sm:pr-3 md:pr-5">
          <div className="flex h-full min-w-0 items-center px-3 lg:w-64 lg:shrink-0 lg:border-r lg:border-border/60 lg:bg-sidebar/80">
            <Brand className="hidden sm:flex" />
            <Brand compact className="sm:hidden" />
          </div>
          <GlobalSearch />
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2.5 md:gap-3.5">
            <span className="intel-live hidden sm:inline-flex" data-status={dbLive ?? "connecting"}
              role="status" aria-label={liveLabel} title="Conexão do banco; não é garantia de coleta contínua da Polymarket">
              <span className="intel-live-dot" aria-hidden="true" />
              <span>{dbLive === "connected" ? "Dados conectados" : dbLive === "connecting" ? "Conectando dados" : "Dados reconectando"}</span>
            </span>
            {me?.id && <WalletBalanceChip />}
            {me?.isAdmin && <FixersAlertsBell />}
            <NotificationBell privateHeader />
            <ProfileMenu email={me?.email ?? null} isAdmin={!!me?.isAdmin} isOwner={!!me?.isOwner} canAdministrate={!!me?.canAdministrate} onSignOut={() => void signOut()} />
          </div>
        </div>
        {/* mobile / tablet nav */}
        <nav aria-label="Navegação" className="flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:hidden">
          {MOBILE_NAV_ITEMS.filter(item => (!getNavCategory(item.to)?.adminOnly || me?.isAdmin) && !(getNavCategory(item.to)?.hideForAdmin && me?.isAdmin)).map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              preload="intent"
              aria-current={destinationFor(pathname) === to ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-medium",
                destinationFor(pathname) === to ? "border-primary/60 bg-primary/15 text-foreground" : "border-border/70 text-muted-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              <span className="ml-1.5">{label}</span>
            </Link>
          ))}
        </nav>
      </header>

      <div className="flex">
        {/* Side nav */}
        <aside className="intel-sidebar sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r p-2.5 lg:flex">
          <SidebarNav isAdmin={!!me?.isAdmin} />
          <div className="mt-auto space-y-3">
            {/* Banner da Arena de Palpites removido conforme solicitação (2026-11-21) */}
            <div
              className="flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-2 text-[11px] text-muted-foreground"
              role="status"
              title={liveLabel}
            >
              <span className={cn("size-1.5 shrink-0 rounded-full", dbLive === "connected" ? "bg-success" : "bg-warning")} />
              <span>{liveLabel}</span>
              <Radio className="ml-auto size-3.5" aria-hidden="true" />
            </div>
          </div>
        </aside>

        <main
          className={cn(
            "intel-content relative mx-auto min-w-0 flex-1 px-3 py-4 md:px-5 md:py-5",
            wide ? "max-w-[1760px]" : "max-w-7xl md:px-8 md:py-8",
          )}
        >
          <WorkspaceTabs isAdmin={!!me?.isAdmin} isOwner={!!me?.canAdministrate} userName={(me?.profile as { display_name?: string | null } | null | undefined)?.display_name ?? null} />
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  right,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0 space-y-1">
        {eyebrow && (
          <p className="label-caps flex items-center gap-2 text-primary">
            <span className="h-px w-5 bg-primary" aria-hidden="true" />
            {eyebrow}
          </p>
        )}
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-4xl">
          {title}
        </h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  );
}
