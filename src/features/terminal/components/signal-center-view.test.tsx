import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignalCenterView } from "./signal-center-view";

const services = vi.hoisted(() => ({ list: vi.fn(), record: vi.fn(), moves: vi.fn() }));
vi.mock("@/lib/terminal-signals.functions", () => ({
  listTerminalSignals: services.list,
  recordTerminalSignal: services.record,
  inspectTerminalMoneyMove: services.moves,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: { to: string; children: ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/use-terminal-preferences", () => ({
  useTerminalPreferences: () => ({ timezone: "America/Sao_Paulo" }),
}));
const condition = `0x${"a".repeat(64)}`;
const matchId = "e17f3b34-cd42-47ce-970a-ca877e00b195";
const signal = {
  condition_id: condition,
  match_id: matchId,
  score: 91,
  outcome: "Equipe A",
  observed_at: "2026-11-22T23:16:00.000Z",
  recorded_at: "2026-11-22T23:16:01.000Z",
  book_price: 0.64,
  rule_version: "initial-price-v1",
  opening_team1_mid: 0.5,
  opening_team2_mid: 0.5,
  quote_team1_mid: 0.62,
  quote_team2_mid: 0.39,
  opening_tick_id: 11,
  quote_tick_id: 12,
  source_url: "https://polymarket.com/event/cs2-demo",
  fixture: { team1: "Equipe A", team2: "Equipe B", status: "upcoming" },
};
function show(selected?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <SignalCenterView matchId={selected} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  services.list.mockReset().mockResolvedValue({
    status: "ready",
    captureEnabled: false,
    signals: [signal],
    limited: false,
  });
  services.record.mockReset().mockResolvedValue({ status: "recorded" });
  services.moves.mockReset().mockResolvedValue({
    status: "ready",
    limited: false,
    quotes: [],
    trades: [
      {
        id: "trade",
        timestamp: "2026-11-22T23:17:00.000Z",
        outcome: "Equipe A",
        value_usd: 100,
        side: "BUY",
      },
    ],
  });
});
afterEach(cleanup);

describe("Signal Center", () => {
  it("renders the unknown-schema state without a capture action", async () => {
    services.list.mockResolvedValue({ status: "unavailable" });
    show(matchId);
    expect(
      await screen.findByText("Armazenamento dos sinais ainda indisponível neste ambiente."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Registrar primeiro sinal" }),
    ).not.toBeInTheDocument();
  });

  it("filters intensity and loads Money Move only for an explicitly opened signal", async () => {
    services.list.mockResolvedValue({
      status: "ready",
      captureEnabled: false,
      limited: true,
      signals: [
        signal,
        { ...signal, condition_id: `0x${"b".repeat(64)}`, outcome: "Equipe B", score: 72 },
      ],
    });
    show();
    await screen.findByText("Equipe B", { exact: true });
    expect(services.moves).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Intensidade mínima" }), {
      target: { value: "85" },
    });
    expect(screen.queryByText("Equipe B", { exact: true })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver operações após o sinal" }));
    expect(await screen.findByText(/Compra · Equipe A/)).toBeInTheDocument();
    expect(services.moves).toHaveBeenCalledWith({ data: { condition } });
    expect(services.record).not.toHaveBeenCalled();
  });

  it("uses manual opt-in for a specific fixture and refreshes the recorded history", async () => {
    services.list.mockResolvedValue({
      status: "ready",
      captureEnabled: true,
      signals: [],
      limited: false,
    });
    show(matchId);
    const action = await screen.findByRole("button", { name: "Registrar primeiro sinal" });
    fireEvent.click(action);
    expect(await screen.findByText("Primeiro sinal registrado.")).toBeInTheDocument();
    expect(services.record).toHaveBeenCalledExactlyOnceWith({ data: { matchId } });
    await waitFor(() => expect(services.list).toHaveBeenCalledTimes(2));
  });
});
