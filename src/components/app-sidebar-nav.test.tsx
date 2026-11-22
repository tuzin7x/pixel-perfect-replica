import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarNav, TerminalMobileNav, MobileAllNav } from "./app-sidebar-nav";
const route = vi.hoisted(() => ({ pathname: "/pro-terminal/wallets" }));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: ({ select }: any) => select({ location: route }),
  Link: ({ to, preload, activeOptions, activeProps, children, ...props }: any) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);
describe("sidebar navigation regressions", () => {
  it("keeps single-item destinations visible away from their own route", () => {
    render(<SidebarNav unread={0} isAdmin />);
    const admin = screen.getByRole("link", { name: "Administração" });
    expect(admin.parentElement).not.toHaveClass("hidden");
    expect(screen.getByRole("button", { name: "Bot 7x" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Arena" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conta" })).toBeInTheDocument();
  });
  it("marks only the active destination and uses valid collapsible group ids", () => {
    render(<SidebarNav unread={0} isAdmin />);
    expect(
      screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page"),
    ).toHaveLength(1);
    const toggle = screen.getByRole("button", { name: "Mercado" });
    expect(toggle.getAttribute("aria-controls")).not.toMatch(/\s/);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Configurações do terminal" })).toBeInTheDocument();
  });
  it("exposes all seven terminal destinations on mobile, including signals", () => {
    render(<TerminalMobileNav isAdmin />);
    expect(screen.getAllByRole("link")).toHaveLength(7);
    expect(screen.getByRole("link", { name: "Central de sinais" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fluxo de mercado" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurações do terminal" })).toBeInTheDocument();
  });
  it("shows Administration to admins exactly once, and never to non-admins", () => {
    const { unmount } = render(<SidebarNav unread={0} isAdmin />);
    expect(screen.getAllByRole("link", { name: "Administração" })).toHaveLength(1);
    unmount();
    render(<SidebarNav unread={0} isAdmin={false} />);
    expect(screen.queryByRole("link", { name: "Administração" })).not.toBeInTheDocument();
  });
  it("restores the previously orphaned destinations as discoverable links", () => {
    route.pathname = "/arena";
    render(<SidebarNav unread={0} isAdmin={false} />);
    expect(screen.getByRole("link", { name: "Arena de Palpites" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Meus palpites" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ranking" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Comunidade" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bot 7x" }));
    expect(screen.getByRole("link", { name: "Odds CS2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Conta" }));
    expect(screen.getByRole("link", { name: "Novidades" })).toBeInTheDocument();
    route.pathname = "/pro-terminal/wallets";
  });
  it("shows grouped mobile destinations while respecting admin permissions", () => {
    const { unmount } = render(<MobileAllNav isAdmin={false} />);
    fireEvent.click(screen.getByText("Todas as páginas"));
    for (const name of ["Arena de Palpites", "Meus palpites", "Ranking", "Comunidade",
      "Odds CS2", "Novidades", "Notificações", "Desempenho do bot"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("link", { name: "Administração" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Terminal de mercado" })).not.toBeInTheDocument();
    unmount();
    render(<MobileAllNav isAdmin />);
    fireEvent.click(screen.getByText("Todas as páginas"));
    expect(screen.getAllByRole("link", { name: "Administração" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Terminal de mercado" })).toBeInTheDocument();
  });
  it("hides restricted Terminal destinations for other members", () => {
    render(
      <>
        <SidebarNav unread={0} isAdmin={false} />
        <TerminalMobileNav isAdmin={false} />
      </>,
    );
    expect(screen.queryByText("Mercado")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Seções do terminal" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bot 7x" }));
    expect(screen.getByRole("link", { name: "Painel" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Administração" })).not.toBeInTheDocument();
  });
});
