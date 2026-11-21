import { useState, useEffect } from "react";
import { Link, useMatch } from "@tanstack/react-router";
import { ChevronDown, AlertCircle, Activity, Bot, FlaskConical, LayoutDashboard, Rocket, Swords, ShieldCheck, Settings, Bell } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  tag?: string;
  children?: NavItem[];
};

type NavCategory = {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
};

import { BrainCircuit } from "lucide-react";

const NAV_CATEGORIES: NavCategory[] = [
  { label: "Painel", icon: LayoutDashboard, items: [{ to: "/painel", label: "Painel", icon: LayoutDashboard }] },
  { label: "Partidas", icon: Swords, items: [{ to: "/partidas-anteriores", label: "Partidas", icon: Swords }] },
  {
    label: "Polymarket Fixers",
    icon: Activity,
    items: [
      { to: "/pro-terminal", label: "Visão Geral", icon: LayoutDashboard },
      { to: "/pro-terminal/wallets", label: "Rastreador de Carteiras", icon: Rocket },
      { to: "/pro-terminal/anomaly", label: "Radar de Anomalias", icon: AlertCircle },
      { to: "/pro-terminal/market-flow", label: "Fluxo de Mercado", icon: Activity },
      { to: "/pro-terminal/matches", label: "Partidas Monitoradas", icon: Swords },
    ],
  },
  {
    label: "Validação",
    icon: Bot,
    items: [
      { to: "/bot-winrate", label: "Bot WinRate", icon: Bot },
      { to: "/historico", label: "Histórico e testes", icon: FlaskConical },
      { to: "/modelos", label: "Laboratório", icon: BrainCircuit, tag: "NOVO" },
    ],
  },
];

const MOBILE_NAV_ITEMS: NavItem[] = [
  { to: "/painel", label: "Painel", icon: LayoutDashboard },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/pro-terminal", label: "Polymarket Fixers", icon: Activity },
  { to: "/bot-winrate", label: "Validação", icon: Bot },
  { to: "/admin", label: "Administração", icon: ShieldCheck },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];

const HIDDEN_NAV_ITEMS: NavItem[] = [
  { to: "/arena", label: "Arena de Palpites", icon: require("lucide-react").Trophy, tag: "NOVO" },
  { to: "/meus-palpites", label: "Meus Palpites", icon: require("lucide-react").Ticket },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings", icon: require("lucide-react").Medal },
  { to: "/comunidade", label: "Comunidade", icon: require("lucide-react").MessagesSquare },
  { to: "/notificacoes", label: "Notificações", icon: Bell },
  { to: "/updates", label: "Novidades", icon: require("lucide-react").ScrollText },
];

function isRouteActive(to: string, currentPath: string | undefined): boolean {
  if (!currentPath) return false;
  // For parent routes, check if current path starts with the route
  if (to === "/pro-terminal" || to === "/bot-winrate" || to === "/modelos" || to === "/historico") {
    return currentPath === to || currentPath.startsWith(to + "/");
  }
  return currentPath === to;
}

export function SidebarNav({
  unread,
  isAdmin,
}: {
  unread: number;
  isAdmin: boolean;
}) {
  const currentPath = useMatch({ strict: false }).pathname;
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  // Auto-expand categories with active children
  useEffect(() => {
    const newExpanded: Record<string, boolean> = {};
    NAV_CATEGORIES.forEach(cat => {
      const hasActive = cat.items.some(item => isRouteActive(item.to, currentPath));
      if (hasActive) {
        newExpanded[cat.label] = true;
      }
    });
    setExpandedCategories(newExpanded);
  }, [currentPath]);

  const navItems = isAdmin
    ? [...NAV_CATEGORIES, { label: "Administração", icon: ShieldCheck, items: [{ to: "/admin", label: "Administração", icon: ShieldCheck }] }]
    : NAV_CATEGORIES;

  return (
    <nav aria-label="Seções" className="flex flex-col gap-0.5">
      {navItems.map((cat) => {
        const hasMultipleItems = cat.items.length > 1;
        const isActive = cat.items.some(item => isRouteActive(item.to, currentPath));
        const isExpanded = expandedCategories[cat.label] ?? isActive;

        return (
          <div key={cat.label} className="space-y-0.5">
            {/* Category toggle button for parent routes */}
            {hasMultipleItems && (
              <button
                onClick={() => setExpandedCategories(prev => ({ ...prev, [cat.label]: !isExpanded }))}
                className="flex w-full items-center gap-3.5 rounded-xl px-4 py-2 text-left text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                aria-expanded={isExpanded}
                aria-controls={`nav-group-${cat.label}`}
              >
                <cat.icon className="size-[19px] shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{cat.label}</span>
                <ChevronDown
                  className={cn(
                    "size-4 shrink-0 transition-transform duration-200",
                    isExpanded ? "rotate-180" : ""
                  )}
                  aria-hidden="true"
                />
              </button>
            )}

            {/* Nested items - visible when expanded */}
            <div
              id={`nav-group-${cat.label}`}
              className={cn("space-y-0.5 pl-4", isExpanded ? "" : "hidden")}
            >
              {cat.items.map((item: NavItem) => (
                <Link
                  key={item.to}
                  to={item.to}
                  preload="intent"
                  title={item.label}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-4 py-2 text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    isRouteActive(item.to, currentPath) && "bg-gradient-to-r from-primary/45 to-primary/10 font-semibold text-white shadow-[inset_3px_0_0_var(--primary-glow),0_0_18px_-4px_var(--primary)] ring-1 ring-primary/50"
                  )}
                  aria-current={isRouteActive(item.to, currentPath) ? "page" : undefined}
                >
                  <item.icon className="size-[19px] shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.tag && (
                    <span className="rounded-md bg-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-primary-glow">{item.tag}</span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        );
      })}

      {/* Hidden items preserved for future reactivation - NOT displayed */}

    </nav>
  );
}

export { NAV_CATEGORIES, MOBILE_NAV_ITEMS, HIDDEN_NAV_ITEMS };