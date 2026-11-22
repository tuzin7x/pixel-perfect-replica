/**
 * Configuração centralizada da navegação
 * Use esta configuração para controlar o que aparece na sidebar
 *
 * Regras:
 * - Mantém componentes, rotas e funcionalidades antigas (não deleta)
 * - Permite reativação futura fácil
 * - Oculta funcionalidades secundárias mantendo-as funcionais
 */

import {
  Activity,
  AlertCircle,
  Bell,
  Bot,
  BrainCircuit,
  FlaskConical,
  LayoutDashboard,
  Medal,
  MessagesSquare,
  Rocket,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Swords,
  Ticket,
  Trophy,
} from "lucide-react";

type NavCategory = {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  alwaysOpen?: boolean;
  expanded?: boolean;
  adminOnly?: boolean;
};

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  tag?: string;
  search?: Record<string, string>;
  visible?: boolean; // false para ocultar sem deletar
};

/**
 * Itens de navegação visíveis na sidebar principal
 * Categorias organizadas conforme solicitação
 */
export const NAV_CATEGORIES: NavCategory[] = [
  {
    label: "Bot 7x",
    icon: Bot,
    items: [
      { to: "/painel", label: "Painel", icon: LayoutDashboard },
      { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
      { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
      { to: "/bot-winrate", label: "Desempenho do bot", icon: Bot },
      { to: "/historico", label: "Histórico e testes", icon: FlaskConical },
      { to: "/modelos", label: "Laboratório", icon: BrainCircuit },
    ],
  },
  {
    label: "Arena",
    icon: Trophy,
    items: [
      { to: "/arena", label: "Arena de Palpites", icon: Trophy },
      { to: "/meus-palpites", label: "Meus palpites", icon: Ticket },
      { to: "/ranking", label: "Ranking", icon: Medal },
      { to: "/comunidade", label: "Comunidade", icon: MessagesSquare },
    ],
  },
  {
    label: "Mercado",
    icon: Activity,
    adminOnly: true,
    items: [
      { to: "/pro-terminal", label: "Terminal de mercado", icon: LayoutDashboard },
      { to: "/pro-terminal/wallets", label: "Grandes carteiras", icon: Rocket },
      { to: "/pro-terminal/anomaly", label: "Radar de anomalias", icon: AlertCircle },
      { to: "/pro-terminal/signals", label: "Central de sinais", icon: Bell },
      { to: "/pro-terminal/market-flow", label: "Fluxo de mercado", icon: Activity },
      { to: "/pro-terminal/matches", label: "Partidas monitoradas", icon: Swords },
      { to: "/pro-terminal/settings", label: "Configurações do terminal", icon: Settings },
    ],
  },
  {
    label: "Conta",
    icon: Settings,
    items: [
      { to: "/notificacoes", label: "Notificações", icon: Bell },
      { to: "/configuracoes", label: "Configurações", icon: Settings },
      { to: "/updates", label: "Novidades", icon: ScrollText },
    ],
  },
  {
    label: "Admin",
    icon: ShieldCheck,
    adminOnly: true,
    items: [{ to: "/admin", label: "Administração", icon: ShieldCheck }],
  },
];

/** As rotas que existiam sem link agora estão no menu. Nenhuma rota foi removida. */
export const HIDDEN_NAV_ITEMS: NavItem[] = [];

/**
 * Todos os itens (visíveis + ocultos) - para referência completa
 */
export const ALL_NAV_ITEMS: NavItem[] = [
  ...NAV_CATEGORIES.flatMap((cat) => cat.items),
  ...HIDDEN_NAV_ITEMS,
];

/**
 * Função auxiliar para verificar se um item está visível
 */
export function isItemVisible(to: string): boolean {
  return NAV_CATEGORIES.some((cat) => cat.items.some((item) => item.to === to));
}

/**
 * Função auxiliar para verificar se um item está oculto
 */
export function isItemHidden(to: string): boolean {
  return HIDDEN_NAV_ITEMS.some((item) => item.to === to);
}

/**
 * Função para obter categoria de um item
 */
export function getNavCategory(to: string): NavCategory | undefined {
  return NAV_CATEGORIES.find((cat) => cat.items.some((item) => item.to === to));
}

// Re-export icons for backward compatibility
export {
  Activity,
  AlertCircle,
  Bell,
  Bot,
  BrainCircuit,
  LayoutDashboard,
  Medal,
  MessagesSquare,
  Rocket,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Swords,
  Ticket,
  Trophy,
};
/** Compact destinations share the same route definitions as the desktop navigation. */
/** Only common shortcuts stay in the mobile horizontal strip.
 * Every destination remains accessible in the grouped "Todas as páginas" menu.
 */
const MOBILE_SHORTCUTS = new Set([
  "/painel", "/partidas-anteriores", "/bot-winrate",
  "/arena", "/pro-terminal", "/configuracoes",
]);
export const MOBILE_NAV_ITEMS: NavItem[] = NAV_CATEGORIES
  .flatMap((category) => category.items)
  .filter((item) => MOBILE_SHORTCUTS.has(item.to));
