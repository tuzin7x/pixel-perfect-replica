import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateTerminalSignals } from "@/lib/terminal-signal-evaluation";
import { SignalEvaluationView } from "./signal-evaluation-view";

const services = vi.hoisted(() => ({ evaluate: vi.fn() }));
vi.mock("@/lib/terminal-signals.functions", () => ({
  evaluateTerminalSignalHistory: services.evaluate,
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/use-terminal-preferences", () => ({
  useTerminalPreferences: () => ({ timezone: "America/Sao_Paulo" }),
}));

function renderEvaluation() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <SignalEvaluationView />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  services.evaluate.mockReset();
});
afterEach(cleanup);

describe("Terminal signal evaluation view", () => {
  it("requeries for the chosen period and exposes a cohort limit without partial metrics", async () => {
    const through = "2026-11-22T00:00:00.000Z";
    services.evaluate.mockImplementation(async ({ data }) =>
      data.period === 90
        ? { status: "limit", limit: 500 }
        : {
            status: "ready",
            through,
            from: "2026-10-23T00:00:00.000Z",
            version: "initial-price-v1",
            report: evaluateTerminalSignals([], [], Date.parse(through)),
          },
    );
    renderEvaluation();
    expect(
      await screen.findByText("Ainda não há resultados oficiais comparáveis no período."),
    ).toBeInTheDocument();
    expect(services.evaluate).toHaveBeenCalledWith({ data: { period: 30 } });
    expect(screen.queryByText("Log Loss")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Período de registro" }), {
      target: { value: "90" },
    });
    expect(await screen.findByText(/O período excede 500 registros/)).toBeInTheDocument();
    expect(services.evaluate).toHaveBeenCalledWith({ data: { period: 90 } });
    expect(screen.queryByText("Cobertura")).not.toBeInTheDocument();
  });

  it("retries explicitly when the signal ledger is unavailable", async () => {
    services.evaluate
      .mockResolvedValueOnce({ status: "unavailable" })
      .mockRejectedValueOnce(new Error("failed"));
    renderEvaluation();
    expect(
      await screen.findByText("Armazenamento dos sinais ainda indisponível neste ambiente."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível carregar a avaliação dos sinais.",
    );
    expect(screen.queryByText("Cobertura")).not.toBeInTheDocument();
  });
});
