import { useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { WelcomeNotice } from "@/components/welcome-notice";
import { usePresenceHeartbeat } from "@/lib/use-presence";
import { useBrowserAlerts } from "@/lib/use-browser-alerts";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Bot,
  BrainCircuit,
  ChevronRight,
  FlaskConical,
  LayoutDashboard,
  Medal,
  MessagesSquare,
  Radio,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Swords,
  Ticket,
  Trophy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { DbStreamContext } from "@/lib/use-cs2-database-realtime";
import { useArenaStatus } from "@/lib/use-arena-status";
import { useNotifications } from "@/lib/use-social";
import { NotificationBell } from "@/components/notification-bell";
import { ProfileMenu } from "@/components/user-avatar";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; tag?: string; search?: Record<string, string> };

const SIDE_NAV: NavItem[] = [
  { to: "/painel", label: "Dashboard", icon: LayoutDashboard },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/bot-winrate", label: "Bot WinRate", icon: Bot },
  { to: "/historico", label: "Histórico & Backtest", icon: FlaskConical },
  { to: "/modelos", label: "Laboratório", icon: BrainCircuit, tag: "NOVO" },
  { to: "/arena", label: "Prediction Arena", icon: Trophy, tag: "NOVO" },
  { to: "/meus-palpites", label: "Meus Palpites", icon: Ticket },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings", icon: Medal },
  { to: "/comunidade", label: "Comunidade", icon: MessagesSquare },
  { to: "/notificacoes", label: "Notificações", icon: Bell },
  { to: "/updates", label: "Updates", icon: ScrollText },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

/** 7x emblem: faceted hexagon with crosshair ticks (own artwork). */
export function Monogram({ className }: { className?: string }) {
  // Unique per instance: a hidden copy must not own the gradient.
  const g = "mono-" + useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="0.55" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#4c1d95" />
        </linearGradient>
      </defs>
      <path d="M24 2 L43 13 L43 35 L24 46 L5 35 L5 13 Z" fill="#120b22" stroke={`url(#${g})`} strokeWidth="2.5" />
      <path d="M24 8 L38 16 L38 32 L24 40 L10 32 L10 16 Z" fill={`url(#${g})`} opacity="0.18" />
      <path d="M24 3v5M24 40v5M5.5 24h4.5M38 24h4.5" stroke="#c4b5fd" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M14 16h11l-7 17" fill="none" stroke="#f5f3ff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M26 23l8 9M34 23l-8 9" stroke="#c084fc" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link to="/" className={cn("flex min-w-0 items-center gap-2.5", className)} aria-label="7x Intelligence — início">
      <Monogram className={cn("shrink-0 drop-shadow-[0_0_8px_#8b5cf6]", compact ? "size-8" : "size-10")} />
      <span className="min-w-0 leading-tight">
        <span className={cn("block truncate font-extrabold tracking-tight", compact ? "text-base" : "text-lg")}>
          <span className="bg-gradient-to-r from-violet-200 to-purple-500 bg-clip-text text-transparent">7x</span> Intelligence
        </span>
        {!compact && (
          <span className="block text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Pro Terminal · Arena
          </span>
        )}
      </span>
    </Link>
  );
}

/** Coins and XP next to the profile chip (server-derived, never self-awarded). */
function CoinsXp() {
  const st = useArenaStatus().data;
  const progress = Math.round((st?.progress ?? 0) * 100);
  return (
    <div className="flex items-center gap-3">
      <Link
        to="/arena"
        aria-label={st ? `${st.coins} Coins` : "Coins"}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-border/70 bg-surface px-3 text-sm outline-none hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <svg viewBox="0 0 24 24" className="size-[18px] drop-shadow-[0_0_4px_#f59e0b]" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="#f59e0b" />
          <circle cx="12" cy="12" r="6" fill="#fbbf24" />
          <path d="M12 8v8M9.5 10h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" stroke="#92400e" strokeWidth="1.4" fill="none" />
        </svg>
        <span className="font-bold tabular-nums">{st ? st.coins : "…"}</span>
        <span className="hidden text-muted-foreground xl:inline">Coins</span>
      </Link>
      <div className="hidden w-28 flex-col gap-1 xl:flex" title="Experiência na Prediction Arena">
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>XP</span>
          <span className="tabular-nums">{st ? `${st.into} / ${st.need}` : "…"}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-gradient-to-r from-primary to-primary-glow shadow-[0_0_8px_var(--primary)]" style={{ width: `${progress}%` }} />
        </div>
      </div>
    </div>
  );
}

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
      className="hidden h-10 w-full max-w-[520px] items-center gap-3 rounded-xl border border-border/70 bg-surface px-3.5 md:flex"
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
  const dbLive = useContext(DbStreamContext);
  const unread = useNotifications().unread;
  usePresenceHeartbeat(!!me);
  useBrowserAlerts();

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const side = me?.isAdmin
    ? [...SIDE_NAV, { to: "/admin", label: "Administração", icon: ShieldCheck }]
    : SIDE_NAV;
  const liveLabel =
    dbLive === "connected" ? "Tempo real conectado" : dbLive === "connecting" ? "Conectando…" : "Reconectando dados…";

  return (
    <div className="hud-backdrop min-h-screen">
      <WelcomeNotice />
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
        <div className="flex h-16 items-center gap-4 pr-3 md:pr-5">
          <div className="flex h-full min-w-0 items-center px-3 lg:w-64 lg:shrink-0 lg:border-r lg:border-border/60 lg:bg-sidebar/80">
            <Brand className="hidden sm:flex" />
            <Brand compact className="sm:hidden" />
          </div>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-2.5 md:gap-3.5">
            <span
              className={cn("hidden size-2 rounded-full sm:block",
                dbLive === "connected" ? "bg-success shadow-[0_0_8px_var(--success)]" : "bg-warning")}
              role="img"
              aria-label={liveLabel}
            />
            <CoinsXp />
            <NotificationBell />
            <ProfileMenu email={me?.email ?? null} isAdmin={!!me?.isAdmin} onSignOut={() => void signOut()} />
          </div>
        </div>
        {/* mobile / tablet nav */}
        <nav aria-label="Navegação" className="flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:hidden">
          {side.map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              preload="intent"
              className="whitespace-nowrap rounded-lg border border-border/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
              activeProps={{ className: "border-primary bg-primary text-primary-foreground shadow-[0_0_12px_var(--primary)]" }}
            >
              {label}
            </Link>
          ))}
        </nav>
      </header>

      <div className="flex">
        {/* Side nav */}
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border/60 bg-sidebar/85 p-2.5 backdrop-blur lg:flex">
          <nav aria-label="Seções" className="flex flex-col gap-0.5">
            {side.map(({ to, label, icon: Icon, tag }) => (
              <Link
                key={to}
                to={to}
                preload="intent"
                title={label}
                className="group flex h-11 items-center gap-3.5 rounded-xl px-4 text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                activeProps={{
                  className:
                    "bg-gradient-to-r from-primary/45 to-primary/10 font-semibold text-white shadow-[inset_3px_0_0_var(--primary-glow),0_0_18px_-4px_var(--primary)] ring-1 ring-primary/50 [&_svg]:text-primary-glow [&_svg]:drop-shadow-[0_0_4px_var(--primary)]",
                }}
              >
                <Icon className="size-[19px] shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {to === "/notificacoes" && unread > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground shadow-[0_0_8px_var(--primary)]">{unread}</span>
                )}
                {tag && (
                  <span className="rounded-md bg-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-primary-glow">{tag}</span>
                )}
              </Link>
            ))}
          </nav>
          <div className="mt-auto space-y-3">
            <div className="relative hidden overflow-hidden rounded-xl border border-primary/30 bg-gradient-to-br from-primary/25 via-surface to-surface p-4 [@media(min-height:820px)]:block">
              <div className="pointer-events-none absolute -right-6 -top-6 size-28 rounded-full bg-primary/30 blur-2xl" aria-hidden="true" />
              <p className="relative text-base font-bold">Prediction Arena</p>
              <p className="relative mt-1 text-sm text-muted-foreground">Compita, ganhe XP e suba de patente.</p>
              <Link
                to="/arena"
                className="relative mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-[0_0_16px_var(--primary)]"
              >
                Jogar agora <ChevronRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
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
            "relative mx-auto min-w-0 flex-1 px-3 py-4 md:px-5 md:py-5",
            wide ? "max-w-[1760px]" : "max-w-7xl md:px-8 md:py-8",
          )}
        >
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
        <h1 className="font-display text-2xl font-extrabold italic uppercase tracking-tight md:text-4xl">
          {title}
        </h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  );
}
