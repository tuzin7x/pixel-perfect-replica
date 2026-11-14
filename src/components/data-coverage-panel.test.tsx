import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const report = {
  fixtures: 107, from: "2026-10-17T12:00:00.000Z", to: "2026-11-14T12:00:00.000Z",
  cells: [
    { period: "2026-11-07", tier: "S", n: 14, share: { maps: { available: 0.64, partial: 0, missing: 0.36 }, roster: { available: 0.79, partial: 0, missing: 0.21 } } },
    { period: "2026-11-07", tier: "todos", n: 107, share: { maps: { available: 0.4, partial: 0.2, missing: 0.4 } } },
    { period: "2026-10-31", tier: "S", n: 18, share: { maps: { available: 0, partial: 0, missing: 1 } } },
  ],
  drift: [{ tier: "C", factor: "ranking", before: 0.8, after: 0.5, nBefore: 41, nAfter: 93 }],
};
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => async () => ({ report }), createServerFn: () => ({ middleware: () => ({ handler: () => () => undefined }) }) }));
vi.mock("@/lib/admin.functions", () => ({ getDataCoverageReport: () => undefined }));
import { DataCoveragePanel } from "./data-coverage-panel";

describe("admin data coverage panel (re-audit item 19)", () => {
  it("reads on demand and shows the latest week per tier, the drops and the Z4 caveat", async () => {
    render(<QueryClientProvider client={new QueryClient()}><DataCoveragePanel /></QueryClientProvider>);
    expect(screen.queryByText(/jogos analisados/)).toBeNull(); // nothing read before the click
    fireEvent.click(screen.getByText("Ler cobertura"));
    await waitFor(() => expect(screen.getByText(/107 jogos analisados/)).toBeTruthy());
    const s = document.querySelector("[data-tier='S']")!;
    expect(s.textContent).toContain("64%");
    expect(s.textContent).toContain("79%");
    expect(document.querySelector("[data-tier='todos']")!.textContent).toContain("40%");
    expect(screen.getByTestId("coverage-drift").textContent).toContain("Queda em ranking (tier C): 80% → 50%");
    expect(screen.getByText(/mudou de significado em 14\/11/)).toBeTruthy();
  });
});
