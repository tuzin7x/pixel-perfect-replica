import { useContext, useId, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CalendarCheck,
  Coins,
  Trophy,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Medal,
  ScrollText,
  Settings,
  ShieldCheck,
  Target,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DbStreamContext } from "@/lib/use-cs2-database-realtime";

type NavItem = { to: string; label: string; icon: typeof LayoutDashboard };
const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Central",
    items: [
      { to: "/painel", label: "Painel", icon: LayoutDashboard },
      { to: "/bot-winrate", label: "Bot WinRate", icon: Target },
      { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
      { to: "/ranking", label: "Rankings CS2", icon: Medal },
    ],
  },
  { label: "Arena", items: [{ to: "/arena", label: "Prediction Arena", icon: Trophy }] },
  {
    label: "Dados",
    items: [
      { to: "/historico", label: "Histórico e backtest", icon: FlaskConical },
      { to: "/updates", label: "Updates", icon: ScrollText },
    ],
  },
  { label: "Conta", items: [{ to: "/configuracoes", label: "Configurações", icon: Settings }] },
];

/** Original angular "7X" monogram (own artwork). */
export function Monogram({ className }: { className?: string }) {
  // Unique per instance: a hidden copy (desktop sidebar on mobile) must not own the gradient.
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
        d="M4 2h24l2 2v24l-2 2H4l-2-2V4z"
        fill="color-mix(in oklab, var(--primary) 18%, var(--background))"
        stroke={`url(#${g})`}
        strokeWidth="1.5"
      />
      <path d="M7 9h10l-6 15H7.5l5-11H7z" fill={`url(#${g})`} />
      <path
        d="M17 13h3.6l1.7 3 1.7-3H27.6l-3.5 5.5 3.7 5.5h-3.6l-1.9-3.1-1.9 3.1h-3.6l3.7-5.5z"
        fill="var(--foreground)"
      />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      className={cn("flex items-center gap-2.5", className)}
      aria-label="7x Intelligence — início"
    >
      <Monogram className="size-8 shrink-0 drop-shadow-[0_0_10px_var(--primary)]" />
      <span className="font-display text-sm font-bold uppercase leading-tight tracking-[0.12em]">
        7x <span className="text-primary">Intelligence</span>
      </span>
    </Link>
  );
}

/** Reserved slot: the Coins ledger ships in a later stage. No balance exists yet. */
function ComingSoonChip({
  icon: Icon,
  label,
  note,
  compact,
}: {
  icon: typeof Coins;
  label: string;
  note: string;
  compact?: boolean;
}) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            aria-label={label + ": " + note}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-dashed border-primary/40 bg-primary/5 px-2.5 text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon className="size-3.5 text-primary" aria-hidden="true" />
            {!compact && <span className="font-semibold text-foreground/90">{label}</span>}
            <span className="font-mono">em breve</span>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-60 text-xs">{note}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const COINS_NOTE =
  "Coins virtuais ainda não existem: nenhum saldo é exibido até o registro seguro ficar pronto. Não há compra nem dinheiro real.";
const REWARD_NOTE =
  "O calendário de recompensa diária ainda não está ativo. Nenhuma recompensa foi concedida.";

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

  const groups = me?.isAdmin
    ? [
        ...GROUPS.slice(0, -1),
        {
          label: "Conta",
          items: [
            ...GROUPS[GROUPS.length - 1]!.items,
            { to: "/admin", label: "Administração", icon: ShieldCheck },
          ],
        },
      ]
    : GROUPS;
  const flat = groups.flatMap((g) => g.items);
  const liveLabel =
    dbLive === "connected"
      ? "Tempo real conectado"
      : dbLive === "connecting"
        ? "Conectando…"
        : "Reconectando dados…";
  const initial = (me?.email ?? "?").slice(0, 1).toUpperCase();

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex h-14 items-center border-b border-sidebar-border px-4">
          <Brand />
        </div>
        <nav
          aria-label="Navegação principal"
          className="flex flex-1 flex-col gap-5 overflow-y-auto p-3"
        >
          {groups.map((g) => (
            <div key={g.label}>
              <p className="label-caps mb-1.5 px-3 text-[10px] text-muted-foreground/80">
                {g.label}
              </p>
              <div className="flex flex-col gap-0.5">
                {g.items.map(({ to, label, icon: Icon }) => (
                  <Link
                    key={to}
                    to={to}
                    preload="intent"
                    className="relative flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    activeProps={{
                      className:
                        "bg-sidebar-accent text-sidebar-accent-foreground font-semibold [&_svg]:text-primary before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary",
                    }}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="space-y-2 border-t border-sidebar-border p-3">
          <div
            className="flex items-center gap-2 rounded-md border border-border/60 bg-background/40 px-2 py-2 text-[11px] text-muted-foreground"
            role="status"
          >
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                dbLive === "connected"
                  ? "bg-success shadow-[0_0_8px_var(--success)]"
                  : "bg-warning",
              )}
            />
            {liveLabel}
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={signOut}>
            <LogOut /> Sair
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 hidden h-14 items-center justify-end gap-2 border-b bg-background/85 px-5 backdrop-blur md:flex">
          <ComingSoonChip icon={Coins} label="Coins" note={COINS_NOTE} />
          <ComingSoonChip icon={CalendarCheck} label="Recompensa diária" note={REWARD_NOTE} />
          <span className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className="flex size-7 items-center justify-center rounded-full bg-primary/20 font-display text-xs font-bold text-primary"
              aria-hidden="true"
            >
              {initial}
            </span>
            <span className="max-w-48 truncate">{me?.email}</span>
          </span>
        </header>
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b bg-background/90 px-3 py-2.5 backdrop-blur md:hidden">
          <Brand />
          <div className="flex items-center gap-1">
            <ComingSoonChip icon={Coins} label="Coins" note={COINS_NOTE} compact />
            <span
              className={cn(
                "size-2 rounded-full",
                dbLive === "connected" ? "bg-success" : "bg-warning",
              )}
              role="img"
              aria-label={liveLabel}
            />
            <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair">
              <LogOut />
            </Button>
          </div>
        </header>
        <nav
          aria-label="Navegação"
          className="flex gap-1 overflow-x-auto border-b px-2 py-2 md:hidden"
        >
          {flat.map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              preload="intent"
              className="whitespace-nowrap rounded-md px-3 py-1.5 text-xs text-muted-foreground"
              activeProps={{ className: "bg-primary/15 text-primary font-semibold" }}
            >
              {label}
            </Link>
          ))}
        </nav>
        <main
          className={cn(
            "mx-auto w-full flex-1 px-3 py-4 md:px-5 md:py-5",
            wide ? "max-w-[1680px]" : "max-w-7xl md:px-8 md:py-8",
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
      <div className="space-y-1">
        {eyebrow && (
          <p className="label-caps flex items-center gap-2 text-primary">
            <span className="h-px w-5 bg-primary" aria-hidden="true" />
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-bold uppercase tracking-wide md:text-3xl">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  );
}
