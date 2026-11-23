import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ feed: vi.fn() }));
vi.mock("@/lib/polymarket/use-live-odds", () => ({
  usePolymarketLiveQuotes: mock.feed,
}));
import { TerminalLiveQuoteFeed } from "./terminal-live-quote-feed";

const source = {
  marketId: "m1", matchId: "match1", marketTitle: "Equipe A vs Equipe B",
  marketUrl: "https://polymarket.com/event/example", team1Label: "Equipe A",
  team2Label: "Equipe B", fixtureStatus: "live", status: "open",
  capturedAt: new Date().toISOString(), feed: "ws",
  team1: { ask: 0.61 }, team2: { ask: 0.42 },
};

beforeEach(() => { mock.feed.mockReset(); });

describe("Fixers public WebSocket quote panel", () => {
  it("shows verified public prices but never labels wallets as streamed", () => {
    mock.feed.mockReturnValue({
      query: { isError: false, data: { quotes: { m1: source } } },
      stream: "connected", feedAt: Date.now(),
    });
    render(<TerminalLiveQuoteFeed />);
    expect(screen.getByRole("status")).toHaveTextContent("WEBSOCKET CONECTADO");
    expect(screen.getByText("Equipe A vs Equipe B")).toBeInTheDocument();
    expect(screen.getByText(/61\.0¢/)).toBeInTheDocument();
    expect(screen.getByText(/42\.0¢/)).toBeInTheDocument();
    expect(screen.getByText(/não garante detecção de wallets em segundos/i)).toBeInTheDocument();
  });
  it("does not claim a live stream when disconnected or source has failed", () => {
    mock.feed.mockReturnValue({
      query: { isError: true, data: null },
      stream: "fallback", feedAt: null,
    });
    render(<TerminalLiveQuoteFeed />);
    expect(screen.getByRole("status")).toHaveTextContent("SEM STREAM CONFIRMADO");
    expect(screen.getByRole("alert")).toHaveTextContent("Sem preços ao vivo confirmados");
  });
});
