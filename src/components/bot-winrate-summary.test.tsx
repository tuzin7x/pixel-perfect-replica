import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

/**
 * Designer v1 (rubric item 5): when the WinRate read fails, the summary says so with a retry
 * button. It used to render "WinRate geral —, 0V · 0D", which reads like a real zero, and the
 * technical message ("Invariant failed") must never reach the screen.
 */
const fail = vi.fn(() => Promise.reject(new Error("Invariant failed")));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/opinions/pregame-opinions.functions", () => ({ getPregameOpinionHistory: () => fail() }));

import { BotWinrateSummary } from "./bot-winrate-summary";

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("BotWinrateSummary error state", () => {
  it("shows a pt-BR error with 'Tentar de novo', never zeros or 'Invariant failed'", async () => {
    const { container } = render(wrap(<BotWinrateSummary period="all" />));
    expect(await screen.findByRole("alert")).toBeTruthy();
    const text = container.textContent ?? "";
    expect(text).toContain("Não foi possível carregar o WinRate");
    expect(screen.getByRole("button", { name: /Tentar de novo/ })).toBeTruthy();
    expect(text).not.toMatch(/0V · 0D/);
    expect(text).not.toMatch(/Invariant failed/i);
  });
});
