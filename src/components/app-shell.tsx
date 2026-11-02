import type { ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Crosshair, FlaskConical, LayoutDashboard, LogOut, Medal, ScrollText, Settings, ShieldCheck, Target, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MatchAlerts } from "@/components/match-alerts";
import { useCs2DatabaseRealtime } from "@/lib/use-cs2-database-realtime";

const NAV = [
  { to: "/painel", label: "Painel", icon: LayoutDashboard },
  { to: "/updates", label: "Updates", icon: ScrollText },
  { to: "/bot-winrate", label: "Bot WinRate", icon: Target },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings CS2", icon: Medal },
  { to: "/azaroes", label: "Azarões", icon: TrendingUp },
  { to: "/historico", label: "Histórico e backtest", icon: FlaskConical },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
] as const;

export function Brand({ className }: { className?: string }) {
  return (
    <Link to="/" className={cn("flex items-center gap-2", className)}>
      <span className="flex size-8 items-center justify-center rounded-md bg-signal text-primary-foreground shadow-glow">
        <Crosshair className="size-4" />
      </span>
      <span className="font-display text-sm font-bold leading-tight tracking-wide">
        CS2 <span className="text-primary">INTELLIGENCE</span>
      </span>
    </Link>
  );
}

export function AppShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { data: me } = useQuery(currentUserQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dbLive=useCs2DatabaseRealtime(me?.id);

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const items = me?.isAdmin ? [...NAV, { to: "/admin", label: "Administração", icon: ShieldCheck } as const] : NAV;

  return (
    <div className="flex min-h-screen bg-background">
      <MatchAlerts />
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-4 md:flex">
        <Brand className="mb-8 px-2" />
        <nav className="flex flex-1 flex-col gap-1">
          {items.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground [&_svg]:text-primary" }}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="space-y-2 border-t border-sidebar-border pt-4">
          <div className="flex items-center gap-2 rounded-md border border-border/60 bg-background/40 px-2 py-2 text-[11px] text-muted-foreground">
            <span className={cn("size-1.5 shrink-0 rounded-full",
              dbLive==="connected"?"bg-success shadow-[0_0_8px_var(--success)]":
              "bg-warning")}/>
            {dbLive==="connected"?"Banco conectado em tempo real":
              dbLive==="connecting"?"Conectando ao Realtime…":"Reconectando dados…"}
          </div>
          <p className="truncate px-2 text-xs text-muted-foreground">{me?.email}</p>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={signOut}>
            <LogOut /> Sair
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <Brand />
          <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span className={cn("size-1.5 rounded-full",
              dbLive==="connected"?"bg-success":"bg-warning")}/>
            {dbLive==="connected"?"Conectado":"Reconectando"}
          </span>
          <Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair">
            <LogOut />
          </Button>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b px-2 py-2 md:hidden">
          {items.map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              className="whitespace-nowrap rounded-md px-3 py-1.5 text-xs text-muted-foreground"
              activeProps={{ className: "bg-secondary text-foreground" }}
            >
              {label}
            </Link>
          ))}
        </nav>
        <main className={cn("mx-auto w-full flex-1 px-3 py-4 md:px-5 md:py-5", wide ? "max-w-[1680px]" : "max-w-7xl md:px-8 md:py-8")}>{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, right }: { eyebrow?: string; title: string; description?: string; right?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="space-y-1">
        {eyebrow && <p className="label-caps text-primary">{eyebrow}</p>}
        <h1 className="text-2xl font-bold md:text-3xl">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  );
}
