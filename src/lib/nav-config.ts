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
  Siren,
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
    label: "Painel",
    icon: LayoutDashboard,
    items: [{ to: "/painel", label: "Painel", icon: LayoutDashboard }],
  },
  {
    label: "Partidas",
    icon: Swords,
    items: [{ to: "/partidas-anteriores", label: "Partidas", icon: Swords }],
  },
  {
    label: "Polymarket Fixers",
    icon: Activity,
    adminOnly: true,
    items: [
      { to: "/pro-terminal", label: "Visão Geral", icon: LayoutDashboard },
      { to: "/pro-terminal/integridade", label: "Suspeita de match-fixing", icon: Siren, tag: "NOVO" },
      { to: "/pro-terminal/wallets", label: "Grandes Carteiras", icon: Rocket },
      { to: "/pro-terminal/anomaly", label: "Radar de Anomalias", icon: AlertCircle },
      { to: "/pro-terminal/signals", label: "Signal Center", icon: Bell },
      { to: "/pro-terminal/market-flow", label: "Fluxo de Mercado", icon: Activity },
      { to: "/pro-terminal/matches", label: "Partidas Monitoradas", icon: Swords },
      { to: "/pro-terminal/settings", label: "Configurações do terminal", icon: Settings },
    ],
    expanded: true, // Mantém aberto quando houver itens ativos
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
  {
    label: "Administração",
    icon: ShieldCheck,
    adminOnly: true,
    items: [{ to: "/admin", label: "Administração", icon: ShieldCheck }],
  },
  {
    label: "Configurações",
    icon: Settings,
    items: [{ to: "/configuracoes", label: "Configurações", icon: Settings }],
  },
];

/**
 * Itens ocultos (não excluídos, apenas não mostrados na sidebar)
 * Mantidos para reativação futura
 */
export const HIDDEN_NAV_ITEMS: NavItem[] = [
  { to: "/arena", label: "Arena de Palpites", icon: Trophy, tag: "NOVO" },
  { to: "/meus-palpites", label: "Meus Palpites", icon: Ticket },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings", icon: Medal },
  { to: "/comunidade", label: "Comunidade", icon: MessagesSquare },
  { to: "/notificacoes", label: "Notificações", icon: Bell },
  { to: "/updates", label: "Novidades", icon: ScrollText },
];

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
export const MOBILE_NAV_ITEMS: NavItem[] = [
  { to: "/painel", label: "Painel", icon: LayoutDashboard },
  { to: "/partidas-anteriores", label: "Partidas", icon: Swords },
  { to: "/pro-terminal", label: "Polymarket Fixers", icon: Activity },
  { to: "/bot-winrate", label: "Validação", icon: Bot },
  { to: "/admin", label: "Administração", icon: ShieldCheck },
  { to: "/configuracoes", label: "Configurações", icon: Settings },
];
