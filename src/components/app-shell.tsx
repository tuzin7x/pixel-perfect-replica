import { useContext, useId, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bot,
  ChevronDown,
  Coins,
  FlaskConical,
  Home,
  LayoutDashboard,
  LogOut,
  Medal,
  ScrollText,
  Settings,
  ShieldCheck,
  Swords,
  Trophy,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { DbStreamContext } from "@/lib/use-cs2-database-realtime";
import heroOperator from "@/assets/hero-operator.jpg";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard; tag?: string };

const TOP_NAV: NavItem[] = [
  { to: "/painel", label: "Início", icon: Home },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/odds-cs2", label: "Odds", icon: Activity },
  { to: "/bot-winrate", label: "7x Bot", icon: Bot },
  { to: "/arena", label: "Prediction Arena", icon: Trophy, tag: "NOVO" },
  { to: "/ranking", label: "Rankings", icon: Medal },
];

const SIDE_NAV: NavItem[] = [
  { to: "/painel", label: "Painel", icon: LayoutDashboard },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/arena", label: "Prediction Arena", icon: Trophy, tag: "NOVO" },
  { to: "/bot-winrate", label: "7x Bot", icon: Bot },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings", icon: Medal },
  { to: "/historico", label: "Histórico & Backtest", icon: FlaskConical },
  { to: "/updates", label: "Updates", icon: ScrollText },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

/** Original angular "7X" monogram (own artwork). */
export function Monogram({ className }: { className?: string }) {
  // Unique per instance: a hidden copy must not own the gradient.
  const g = "mono-" + useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--primary-glow)" />
          <stop offset="1" stopColor="var(--primary)" />
        </linearGradient>
      </defs>
      <path
        d="M2 6 6 2h22l2 2v22l-4 4H4l-2-2z"
        fill="color-mix(in oklab, var(--primary) 16%, var(--background))"
        stroke={`url(#${g})`}
        strokeWidth="1.5"
      />
      <path d="M6 8h11l-6.5 16H6.6l5.2-12H6z" fill={`url(#${g})`} />
      <path
        d="M17 13h3.6l1.7 3 1.7-3h3.6l-3.5 5.5 3.7 5.5h-3.6l-1.9-3.1-1.9 3.1h-3.6l3.7-5.5z"
        fill="var(--foreground)"
      />
    </svg>
  );
}

export function Brand({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link
      to="/"
      className={cn("flex min-w-0 items-center gap-2.5", className)}
      aria-label="7x Intelligence — início"
    >
      <Monogram
        className={cn(
          "shrink-0 drop-shadow-[0_0_12px_var(--primary)]",
          compact ? "size-8" : "size-10",
        )}
      />
      <span className="min-w-0 leading-none">
        <span
          className={cn(
            "block truncate font-display font-extrabold italic tracking-tight",
            compact ? "text-base" : "text-xl",
          )}
        >
          <span className="text-primary">7x</span> Intelligence
        </span>
        {!compact && (
          <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            CS2 Analytics &amp; Prediction
          </span>
        )}
      </span>
    </Link>
  );
}

const COINS_NOTE =
  "Coins virtuais ainda não existem: nenhum saldo é exibido até o registro seguro ficar pronto. Não há compra nem dinheiro real.";

/** Reserved slot: no Coins backend exists yet, so no balance is shown. */
function CoinsSlot({ compact }: { compact?: boolean }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-label={"Coins: em breve. " + COINS_NOTE}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border/70 bg-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Coins className="size-5 text-warning" aria-hidden="true" />
            {!compact && <span className="font-display font-bold">Coins</span>}
            <span className="rounded-md bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
              em breve
            </span>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-64 text-xs">{COINS_NOTE}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { data: me } = useQuery(currentUserQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dbLive = useContext(DbStreamContext);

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
    dbLive === "connected"
      ? "Tempo real conectado"
      : dbLive === "connecting"
        ? "Conectando…"
        : "Reconectando dados…";
  const initial = (me?.email ?? "?").slice(0, 1).toUpperCase();

  const userMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex items-center gap-1.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Menu da conta"
      >
        <span className="flex size-10 items-center justify-center rounded-full border border-border/80 bg-surface-raised font-display text-sm font-bold text-primary">
          {initial}
        </span>
        <ChevronDown className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
          {me?.email}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/configuracoes">
            <Settings /> Configurações
          </Link>
        </DropdownMenuItem>
        {me?.isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/admin">
              <ShieldCheck /> Administração
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur-md">
        <div className="flex h-16 items-center gap-3 px-3 md:px-5">
          <div className="min-w-0 lg:w-60 lg:shrink-0">
            <Brand className="hidden sm:flex" />
            <Brand compact className="sm:hidden" />
          </div>
          <nav
            aria-label="Navegação principal"
            className="hidden flex-1 items-center gap-1 xl:flex"
          >
            {TOP_NAV.map(({ to, label, icon: Icon, tag }) => (
              <Link
                key={to}
                to={to}
                preload="intent"
                className="inline-flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                activeProps={{
                  className:
                    "bg-primary/15 text-foreground ring-1 ring-primary/50 [&_svg]:text-primary",
                }}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
                {tag && (
                  <span className="rounded bg-primary px-1 py-px text-[9px] font-bold text-primary-foreground">
                    {tag}
                  </span>
                )}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span
              className={cn(
                "hidden size-2 rounded-full sm:block",
                dbLive === "connected"
                  ? "bg-success shadow-[0_0_8px_var(--success)]"
                  : "bg-warning",
              )}
              role="img"
              aria-label={liveLabel}
            />
            <span className="hidden sm:block">
              <CoinsSlot />
            </span>
            <span className="sm:hidden">
              <CoinsSlot compact />
            </span>
            {userMenu}
          </div>
        </div>
        {/* mobile / tablet nav */}
        <nav aria-label="Navegação" className="flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:hidden">
          {side.map(({ to, label, tag }) => (
            <Link
              key={to}
              to={to}
              preload="intent"
              className="whitespace-nowrap rounded-lg border border-border/70 px-3 py-1.5 text-xs font-medium text-muted-foreground"
              activeProps={{ className: "border-primary bg-primary text-primary-foreground" }}
            >
              {label}
              {tag && <span className="ml-1 text-[9px] font-bold">{tag}</span>}
            </Link>
          ))}
        </nav>
      </header>

      <div className="flex">
        {/* Side nav */}
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-[4.5rem] shrink-0 flex-col gap-4 overflow-y-auto border-r border-border/60 bg-sidebar p-2.5 lg:flex 2xl:w-64 2xl:p-3">
          <nav aria-label="Seções" className="flex flex-col gap-1">
            {side.map(({ to, label, icon: Icon, tag }) => (
              <Link
                key={to}
                to={to}
                preload="intent"
                title={label}
                className="flex h-11 items-center justify-center gap-3 rounded-xl px-3.5 text-[15px] text-sidebar-foreground 2xl:justify-start transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                activeProps={{
                  className:
                    "bg-primary font-semibold text-primary-foreground shadow-glow hover:bg-primary hover:text-primary-foreground",
                }}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                <span className="sr-only min-w-0 flex-1 truncate 2xl:not-sr-only">{label}</span>
                {tag && (
                  <span className="hidden rounded-md bg-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-primary-glow 2xl:inline">
                    {tag}
                  </span>
                )}
              </Link>
            ))}
          </nav>
          <div className="mt-auto space-y-3">
            <div className="relative hidden overflow-hidden rounded-xl border border-primary/30 2xl:block">
              <img
                src={heroOperator}
                alt=""
                width={1600}
                height={640}
                loading="lazy"
                className="h-44 w-full object-cover object-[78%_20%]"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent"
                aria-hidden="true"
              />
              <p className="absolute inset-x-3 bottom-3 font-display text-lg font-extrabold italic uppercase leading-tight">
                A inteligência que te dá <span className="text-primary">vantagem</span> no CS2.
              </p>
            </div>
            <div
              className="flex items-center justify-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-2 text-[11px] text-muted-foreground 2xl:justify-start"
              role="status"
              title={liveLabel}
            >
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  dbLive === "connected" ? "bg-success" : "bg-warning",
                )}
              />
              <span className="sr-only 2xl:not-sr-only">{liveLabel}</span>
            </div>
          </div>
        </aside>

        <main
          className={cn(
            "mx-auto min-w-0 flex-1 px-3 py-4 md:px-5 md:py-5",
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
