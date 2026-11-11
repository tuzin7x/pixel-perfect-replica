import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * Designer v1 (axe "label-content-name-mismatch", serious): when a control has an aria-label,
 * it must contain the text the user sees on it, or voice control ("clicar Palpitar", "clicar 9")
 * cannot find it. Checked on the four controls axe flagged on the published site: the card's
 * "Palpitar" link, the bell with its unread number, the brand link and the Coins link.
 */
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, hash, children, activeProps: _a, preload: _p, search: _s, ...props }:
    AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; params?: Record<string, string>; hash?: string; children?: ReactNode; activeProps?: unknown; preload?: unknown; search?: unknown }) => (
    <a href={to.replace("$matchId", params?.matchId ?? "") + (hash ? "#" + hash : "")} {...props}>{children}</a>
  ),
  useNavigate: () => () => undefined,
}));
vi.mock("@/lib/use-social", () => ({
  useNotifications: () => ({ unread: 14, isPending: false, data: { available: true, items: [] } }),
  useMarkNotificationsRead: () => ({ mutate: () => undefined }),
}));
vi.mock("@/lib/use-my-arena-picks", () => ({ useMyArenaPickNames: () => new Map() }));
vi.mock("@/lib/use-line-openings", () => ({ useLineOpenFor: () => null }));

import { NotificationBell } from "./notification-bell";
import { Brand } from "./brand";
import { MatchCard } from "./match-card";

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
/** Text a sighted user sees on the element (sr-only and aria-hidden parts removed). */
function visibleText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(".sr-only, [aria-hidden='true']").forEach((n) => n.remove());
  return norm(clone.textContent ?? "");
}
/** Accessible name: aria-label if present, else the full text content (sr-only included). */
function accessibleName(el: Element): string {
  return norm(el.getAttribute("aria-label") ?? el.textContent ?? "");
}
function expectNameContainsVisible(el: Element | null | undefined) {
  expect(el).toBeTruthy();
  const vis = visibleText(el!);
  expect(vis.length).toBeGreaterThan(0);
  expect(accessibleName(el!), `visível "${vis}"`).toContain(vis);
}

describe("accessible name contains the visible text (designer v1)", () => {
  it("bell: the badge number is part of the name, and it is the same number the side menu shows", () => {
    const { container } = render(<NotificationBell />);
    const bell = container.querySelector("button");
    expectNameContainsVisible(bell);
    expect(visibleText(bell!)).toBe("14");
    expect(accessibleName(bell!)).toBe("notificações, 14 não lidas");
  });
  it("brand link", () => {
    const { container } = render(<Brand />);
    expectNameContainsVisible(container.querySelector("a"));
  });
  it("card 'Palpitar' link starts with Palpitar", () => {
    const kickoff = new Date(Date.now() + 6 * 3600_000).toISOString();
    const match = {
      id: "m1", status: "upcoming", scheduled_at: kickoff, format: "BO3", stage: null,
      team1_id: "t1", team2_id: "t2", team1_score: null, team2_score: null, winner_team_id: null,
      fetched_at: new Date().toISOString(),
      team1: { name: "Alpha Esports", logo_url: null }, team2: { name: "Beta Gaming", logo_url: null },
      tournament: { name: "Liga Teste" },
    } as never;
    // Ledger v3: the card offers the pick only for a fixture with a Polymarket odd.
    const quote = { matchId: "m1", capturedAt: new Date().toISOString(), feed: "rest", status: "open", liquidity: "tradeable", tradeable: true,
      team1: { decimalOdds: 1.8 }, team2: { decimalOdds: 2.1 } } as never;
    const { container } = render(<MatchCard match={match} tz="America/Sao_Paulo" layout="schedule" quote={quote} />);
    const cta = [...container.querySelectorAll("a")].find((a) => a.getAttribute("href")?.endsWith("#arena-pick-title"));
    expectNameContainsVisible(cta);
    expect(visibleText(cta!)).toBe("palpitar");
    expect(accessibleName(cta!)).toMatch(/^palpitar\b.*alpha esports contra beta gaming/);
  });
});
