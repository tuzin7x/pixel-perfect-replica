import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarNav, TerminalMobileNav } from "./app-sidebar-nav";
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
describe("sidebar navigation regressions", () => {
  it("keeps single-item destinations visible away from their own route", () => {
    render(<SidebarNav unread={0} isAdmin />);
    for (const label of ["Painel", "Administração", "Configurações"]) {
      const link = screen.getByRole("link", { name: label });
      expect(link.parentElement).not.toHaveClass("hidden");
    }
  });
  it("marks only the active destination and uses valid collapsible group ids", () => {
    render(<SidebarNav unread={0} isAdmin />);
    expect(
      screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page"),
    ).toHaveLength(1);
    const toggle = screen.getByRole("button", { name: "Polymarket Fixers" });
    expect(toggle.getAttribute("aria-controls")).not.toMatch(/\s/);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Configurações do terminal" })).toBeInTheDocument();
  });
  it("exposes all eight terminal destinations on mobile, including signals and the integrity monitor", () => {
    render(<TerminalMobileNav isAdmin />);
    expect(screen.getAllByRole("link")).toHaveLength(8);
    expect(screen.getByRole("link", { name: /Suspeita de match-fixing/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Signal Center" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fluxo de Mercado" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurações do terminal" })).toBeInTheDocument();
  });
  it("hides restricted Terminal destinations for other members", () => {
    render(
      <>
        <SidebarNav unread={0} isAdmin={false} />
        <TerminalMobileNav isAdmin={false} />
      </>,
    );
    expect(screen.queryByText("Polymarket Fixers")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Seções do terminal" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Painel" })).toBeInTheDocument();
  });
});
