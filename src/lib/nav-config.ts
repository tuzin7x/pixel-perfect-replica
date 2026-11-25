/**
 * Navegação do 7x (redesign 2026-11-23): organizada por tarefa, não por módulo.
 *
 * Cinco destinos no dia a dia + "Ajustes" no rodapé. Cada destino pode ter um workspace com subabas
 * contextuais (`WORKSPACES`), mostradas no topo do conteúdo em desktop e celular. As rotas antigas
 * continuam existindo: nada foi apagado, só reagrupado.
 *
 * Antes → depois:
 * - Painel → 7x Predict › Previsões        - Partidas → Partidas › Todas
 * - Partidas Monitoradas → Partidas › Com mercado
 * - Visão Geral (terminal) → Fixers › Resumo; o "o que importa agora" vai para o Início
 * - Radar, Suspeita, Fluxo, Grandes Carteiras, Signal Center → subabas do Fixers
 * - Validação (WinRate, Histórico, Laboratório) → subabas do 7x Predict
 * - Configurações + Configurações do terminal + Administração → Ajustes (um lugar só)
 */

import {
  Activity,
  AlertCircle,
  Bell,
  BellRing,
  Bot,
  BrainCircuit,
  Crown,
  FlaskConical,
  Gamepad2,
  LayoutDashboard,
  Medal,
  MessagesSquare,
  Rocket,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Siren,
  Swords,
  Ticket,
  Trophy,
  WalletCards,
  FileBarChart2,
} from "lucide-react";
import { History } from "lucide-react";
import { LiveDotIcon } from "@/components/live-dot-icon";

export type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  tag?: string;
  search?: Record<string, string>;
  visible?: boolean;
  adminOnly?: boolean;
  /** Only the site owner (Administração). */
  ownerOnly?: boolean;
  /** Short help shown as the tab's title. */
  hint?: string;
  /** Secondary page: listed behind "Mais" so the tab bar stays short (owner 2026-11-24). */
  more?: boolean;
  /** Shows the signed-in user's name instead of the label (owner 2026-11-24: "o nome de usuário de cada conta"). */
  userLabel?: boolean;
};

export type NavCategory = {
  label: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
  alwaysOpen?: boolean;
  expanded?: boolean;
  adminOnly?: boolean;
  /** Hidden for staff, who get the category that replaces it (owner 2026-11-25: Histórico → Resultados). */
  hideForAdmin?: boolean;
  /** Rendered in the sidebar footer, after a divider. */
  footer?: boolean;
};

export type Workspace = {
  label: string;
  /** Path prefixes that belong to this workspace (first match wins, most specific first). */
  match: string[];
  tabs: NavItem[];
  adminOnly?: boolean;
};

export const NAV_CATEGORIES: NavCategory[] = [
  // Owner 2026-11-24: the home is "Ao vivo" with a blinking red live signal; finished matches are "Histórico".
  { label: "Ao vivo", icon: LiveDotIcon, items: [{ to: "/inicio", label: "Ao vivo", icon: LiveDotIcon }] },
  // Owner 2026-11-25: "Resultados" (the daily report: bot picks, suspicion ranking, before × after) replaces "Histórico"
  // for staff; the finished-matches list stays one tab away inside it, and for accounts without Fixers access.
  { label: "Resultados", icon: FileBarChart2, adminOnly: true, items: [{ to: "/pro-terminal/relatorio", label: "Resultados", icon: FileBarChart2 }] },
  { label: "Histórico", icon: History, hideForAdmin: true, items: [{ to: "/partidas-anteriores", label: "Histórico", icon: History }] },
  {
    label: "Fixers",
    icon: Siren,
    adminOnly: true,
    items: [{ to: "/pro-terminal/jogos", label: "Fixers", icon: Siren }],
  },
  {
    label: "Operações",
    icon: WalletCards,
    items: [{ to: "/carteira", label: "Operações", icon: WalletCards }],
  },
  // Owner 2026-11-25: 7x Predict left the menu (bot paused since p14, ML off); its pages stay reachable by link.
  { label: "Ajustes", icon: Settings, footer: true, items: [{ to: "/configuracoes", label: "Ajustes", icon: Settings }] },
];

export const WORKSPACES: Workspace[] = [
  {
    label: "Resultados",
    adminOnly: true,
    match: ["/pro-terminal/relatorio"],
    tabs: [
      { to: "/pro-terminal/relatorio", label: "Resultados do dia", icon: FileBarChart2, hint: "Palpites do bot, ranking de suspeita e antes × depois de cada jogo" },
      { to: "/partidas-anteriores", label: "Partidas encerradas", icon: Swords },
      { to: "/pro-terminal/matches", label: "Com mercado na Polymarket", icon: Activity },
    ],
  },
  {
    label: "Histórico",
    match: ["/partidas-anteriores", "/pro-terminal/matches"],
    tabs: [
      { to: "/pro-terminal/relatorio", label: "Resultados do dia", icon: FileBarChart2, adminOnly: true },
      { to: "/partidas-anteriores", label: "Partidas encerradas", icon: Swords },
      { to: "/pro-terminal/matches", label: "Com mercado na Polymarket", icon: Activity, adminOnly: true },
    ],
  },
  {
    label: "Polymarket Fixers",
    adminOnly: true,
    match: ["/pro-terminal/jogos", "/pro-terminal/alertas", "/pro-terminal/relatorio", "/pro-terminal/integridade", "/pro-terminal/anomaly", "/pro-terminal/market-flow", "/pro-terminal/wallets", "/pro-terminal/signals", "/pro-terminal/elite", "/pro-terminal"],
    tabs: [
      { to: "/pro-terminal/jogos", label: "Ao vivo", icon: Gamepad2, hint: "Jogos, leitura do dinheiro e avisos numa tela só" },
      { to: "/pro-terminal/alertas", label: "Alertas", icon: BellRing, hint: "Tudo o que merece atenção, com lido e não lido" },
      { to: "/pro-terminal/integridade", label: "Resultados", icon: Siren, hint: "O índice acerta? Placar, simulação e partidas analisadas" },
      { to: "/pro-terminal/anomaly", label: "Radar", icon: AlertCircle, hint: "Partidas com as maiores apostas e mais gente no mesmo lado" },
      { to: "/pro-terminal/wallets", label: "Carteiras", icon: Rocket, hint: "Quem movimentou valores relevantes" },
      { to: "/pro-terminal/elite", label: "Carteira elite", icon: Crown, hint: "Entradas das carteiras elite 👑 escolhidas pela dona" },
      { to: "/pro-terminal/market-flow", label: "Fluxo do dinheiro", icon: Activity, hint: "Para qual lado e mapa o dinheiro foi", more: true },
      { to: "/pro-terminal/signals", label: "Sinais", icon: Bell, hint: "Primeiro sinal e mudanças posteriores", more: true },
    ],
  },
  {
    label: "Operações",
    match: ["/carteira", "/operacoes"],
    tabs: [
      { to: "/carteira", label: "Minha carteira", icon: WalletCards, hint: "Sua conta, cifrada com a sua senha, e a cópia automática" },
      { to: "/operacoes", label: "Minha conta", icon: WalletCards, adminOnly: true, userLabel: true },
      { to: "/operacoes/copytrade", label: "Copytrade (análise)", icon: Rocket, adminOnly: true },
    ],
  },
  {
    label: "7x Predict",
    match: ["/painel", "/bot-winrate", "/historico", "/modelos"],
    tabs: [
      { to: "/painel", label: "Previsões", icon: Bot },
      { to: "/bot-winrate", label: "WinRate", icon: Medal },
      { to: "/historico", label: "Histórico e testes", icon: FlaskConical },
      { to: "/modelos", label: "Laboratório", icon: BrainCircuit },
    ],
  },
  {
    label: "Ajustes",
    match: ["/configuracoes", "/pro-terminal/settings", "/admin"],
    tabs: [
      { to: "/configuracoes", label: "Preferências", icon: Settings },
      { to: "/pro-terminal/settings", label: "Terminal e coleta", icon: Activity, adminOnly: true },
      { to: "/admin", label: "Administração", icon: ShieldCheck, adminOnly: true, ownerOnly: true },
    ],
  },
];

/** Workspace of a path: the one with the longest matching prefix. */
export function workspaceFor(path: string): Workspace | undefined {
  const p = path.replace(/\/$/, "") || "/";
  let best: { w: Workspace; len: number } | undefined;
  for (const w of WORKSPACES)
    for (const m of w.match)
      if ((p === m || p.startsWith(m + "/")) && (!best || m.length > best.len)) best = { w, len: m.length };
  return best?.w;
}

/** Main destination that owns a path (for the active state of the sidebar). */
export function destinationFor(path: string): string | undefined {
  const w = workspaceFor(path);
  if (w?.label === "Polymarket Fixers") return "/pro-terminal/jogos";
  if (w?.label === "Resultados") return "/pro-terminal/relatorio";
  if (w?.label === "Operações") return "/carteira";
  if (w?.label === "7x Predict") return "/painel";
  if (w?.label === "Ajustes") return "/configuracoes";
  if (w?.label === "Histórico" || path.startsWith("/partidas/")) return "/partidas-anteriores";
  if (path.startsWith("/inicio")) return "/inicio";
  return undefined;
}

/** Itens ocultos (não excluídos), mantidos para reativação futura. */
export const HIDDEN_NAV_ITEMS: NavItem[] = [
  { to: "/arena", label: "Arena de Palpites", icon: Trophy },
  { to: "/meus-palpites", label: "Meus Palpites", icon: Ticket },
  { to: "/odds-cs2", label: "Odds CS2", icon: Activity },
  { to: "/ranking", label: "Rankings", icon: Medal },
  { to: "/comunidade", label: "Comunidade", icon: MessagesSquare },
  { to: "/notificacoes", label: "Notificações", icon: Bell },
  { to: "/updates", label: "Novidades", icon: ScrollText },
];

export const ALL_NAV_ITEMS: NavItem[] = [
  ...NAV_CATEGORIES.flatMap((cat) => cat.items),
  ...WORKSPACES.flatMap((w) => w.tabs),
  ...HIDDEN_NAV_ITEMS,
];

export function isItemVisible(to: string): boolean {
  return NAV_CATEGORIES.some((cat) => cat.items.some((item) => item.to === to)) || WORKSPACES.some((w) => w.tabs.some((t) => t.to === to));
}

export function isItemHidden(to: string): boolean {
  return HIDDEN_NAV_ITEMS.some((item) => item.to === to);
}

export function getNavCategory(to: string): NavCategory | undefined {
  return NAV_CATEGORIES.find((cat) => cat.items.some((item) => item.to === to));
}

export {
  Activity,
  AlertCircle,
  Bell,
  Bot,
  BrainCircuit,
  Crown,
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

/** Compact destinations: the same five + Ajustes. */
export const MOBILE_NAV_ITEMS: NavItem[] = NAV_CATEGORIES.map((c) => c.items[0]!);
