import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarNav, WorkspaceTabs } from "./app-sidebar-nav";
import { destinationFor, workspaceFor } from "@/lib/nav-config";
const route = vi.hoisted(() => ({ pathname: "/pro-terminal/wallets" }));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: any) => select({ location: route }),
  Link: ({ to, preload, activeOptions, children, ...props }: any) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);

describe("navigation by task (redesign 2026-11-23)", () => {
  it("five destinations plus Ajustes, one active at a time", () => {
    route.pathname = "/pro-terminal/wallets";
    render(<SidebarNav isAdmin />);
    for (const label of ["Ao vivo", "Resultados", "Fixers", "Operações", "Ajustes"]) expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    // Owner 2026-11-25: for staff "Resultados" replaces "Histórico" (still a tab inside it and in non-staff menus).
    expect(screen.queryByRole("link", { name: "Histórico" })).not.toBeInTheDocument();
    // Owner 2026-11-25: 7x Predict left the menu (bot paused); its pages stay reachable by link.
    expect(screen.queryByRole("link", { name: "7x Predict" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(5);
    const active = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(active.map((a) => a.textContent)).toEqual(["Fixers"]);
  });
  it("the Fixers workspace keeps every old terminal page reachable as a sub-tab", () => {
    route.pathname = "/pro-terminal/wallets";
    render(<WorkspaceTabs isAdmin />);
    for (const label of ["Ao vivo", "Alertas", "Resultados", "Radar", "Carteiras", "Carteira elite"]) expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    // Secondary pages behind "Mais" (owner 2026-11-24: shorter tab bar), still one click away.
    expect(screen.queryByRole("link", { name: "Sinais" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    for (const label of ["Fluxo do dinheiro", "Sinais"]) expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Resumo técnico" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Carteiras" })).toHaveAttribute("aria-current", "page");
  });
  it("members without the admin role never see Fixers or admin tabs, and see Operações (Minha carteira)", () => {
    route.pathname = "/configuracoes";
    render(<><SidebarNav isAdmin={false} /><WorkspaceTabs isAdmin={false} /></>);
    expect(screen.queryByRole("link", { name: "Fixers" })).not.toBeInTheDocument();
    // Since 2026-11-23 every user has Operações › Minha carteira (own browser-encrypted wallet).
    expect(screen.getByRole("link", { name: "Operações" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Administração" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "7x Predict" })).not.toBeInTheDocument();
  });
  it("old routes map to their new home (deep links keep working)", () => {
    expect(destinationFor("/pro-terminal")).toBe("/pro-terminal/jogos");
    expect(destinationFor("/pro-terminal/matches")).toBe("/partidas-anteriores");
    expect(destinationFor("/pro-terminal/settings")).toBe("/configuracoes");
    expect(destinationFor("/admin")).toBe("/configuracoes");
    expect(destinationFor("/bot-winrate")).toBe("/painel");
    expect(destinationFor("/partidas/abc")).toBe("/partidas-anteriores");
    expect(destinationFor("/operacoes/copytrade")).toBe("/carteira");
    expect(destinationFor("/carteira")).toBe("/carteira");
    expect(workspaceFor("/pro-terminal/integridade/x")?.label).toBe("Polymarket Fixers");
  });
});
