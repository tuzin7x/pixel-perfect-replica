import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnomalyRadarView } from "./anomaly-radar-view";
import type { InvestigationAlert } from "./anomaly-investigation";
import type { ConditionLink } from "@/lib/terminal-market-links";

type TestReport = {
  limited: boolean;
  linkReadFailed: boolean;
  links: ConditionLink[];
  matches: { id: string; team1_name: string; team2_name: string }[];
  rows: (InvestigationAlert & { details: Record<string, unknown> | null })[];
};
type TestLinkProps = React.ComponentProps<"a"> & {
  to: string;
  params?: Record<string, string>;
};

const state = vi.hoisted(() => ({
  report: { limited: false, linkReadFailed: false, links: [], matches: [], rows: [] } as TestReport,
  readAlerts: vi.fn(),
  readRanking: vi.fn(),
  readHoldings: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: state.from } }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("./radar-ranking", () => ({ RadarRanking: () => null }));
vi.mock("@/lib/pro-terminal.functions", () => ({
  verifyTerminalArchivedLinks: vi.fn(),
  readTerminalPublicWalletPositions: state.readHoldings,
}));
vi.mock("@/lib/pro-terminal-readers", () => ({
  readIndividualTerminalAnomalies: state.readAlerts,
  readAnomalyRanking: state.readRanking,
  readRecentWalletTrades: async () => [],
  readFullTerminalTrades: async () => [],
  readTrackedWallets: async () => [],
}));
vi.mock("@/lib/use-terminal-preferences", () => ({
  useTerminalPreferences: () => ({
    polling: false,
    preferences: { minScore: 0, minTradeUsd: 1000 },
    timezone: "UTC",
  }),
}));
vi.mock("./use-verified-terminal-links", () => ({
  useVerifiedTerminalLinks: () => undefined,
  useTerminalInspectedLinks: () => undefined,
}));
vi.mock("@tanstack/react-router", () => ({
  useLocation: () => "",
  Link: ({ to, params, children, ...props }: TestLinkProps) => (
    <a
      href={Object.entries(params ?? {}).reduce(
        (url, [key, value]) => url.replace(`$${key}`, String(value)),
        to,
      )}
      {...props}
    >
      {children}
    </a>
  ),
}));

const condition = `0x${"a".repeat(64)}`;
const wallet = `0x${"b".repeat(40)}`;
const transaction = `0x${"c".repeat(64)}`;
const matchId = "stored-match";
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const result = render(
    <QueryClientProvider client={client}>
      <AnomalyRadarView />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Recorte do radar" }), {
    target: { value: "history" },
  });
  return {
    ...result,
    client,
  };
}
async function open() {
  const button = await screen.findByRole("button", { name: "Investigar registro alert-1" });
  fireEvent.click(button);
  return { button, panel: screen.getByRole("region", { name: "Investigação do alerta" }) };
}
beforeEach(() => {
  vi.clearAllMocks();
  state.report = {
    limited: true,
    linkReadFailed: false,
    links: [{ condition_id: condition, match_id: matchId }],
    matches: [{ id: matchId, team1_name: "Equipe A", team2_name: "Equipe B" }],
    rows: [
      {
        id: "alert-1",
        condition_id: condition,
        match_id: null,
        wallet_id: "stored-wallet",
        anomaly_type: "repeated_activity",
        score: 75,
        detected_at: "2026-11-22T10:10:00Z",
        wallet: { address: wallet, alias: "Carteira observada" },
        details: {
          tradeCount: 3,
          totalVolume: 125,
          firstTradeAt: "2026-11-22T10:00:00Z",
          lastTradeAt: "2026-11-22T10:05:00Z",
          transactionHashes: [transaction],
          evidenceScope: "current_provider_window",
          overlappingWindowsPossible: true,
        },
      },
    ],
  };
  state.readAlerts.mockReset().mockImplementation(async () => state.report);
  state.readRanking.mockReset().mockResolvedValue([]);
  state.readHoldings.mockReset().mockResolvedValue({
    wallet, conditionId: condition, checkedAt: "2026-11-22T16:00:00Z",
    status: "complete", pagesRead: 1, reason: null,
    positions: [
      { outcomeIndex: 0, outcome: "WBT", tokenId: "111", currentShares: 1000, currentValueUsd: 400, status: "OPEN", redeemable: false },
      { outcomeIndex: 1, outcome: "Phantom", tokenId: "222", currentShares: 3500, currentValueUsd: 1750, status: "OPEN", redeemable: false },
    ],
  });
  state.from.mockReset().mockImplementation(() => {
    throw new Error("Investigation must not query a database");
  });
});
afterEach(() => cleanup());

describe("Anomaly Lab — investigation of already loaded alert records", () => {
  it("opens the exact loaded record, preserves verified identities and performs no additional reads", async () => {
    show();
    const { button, panel } = await open();
    expect(panel).toHaveFocus();
    const lab = within(panel);
    expect(lab.getByText("ID do registro: alert-1")).toBeInTheDocument();
    expect(lab.getByText(condition)).toBeInTheDocument();
    expect(lab.getByRole("link", { name: "Equipe A vs Equipe B" })).toHaveAttribute(
      "href",
      `/pro-terminal/matches/${matchId}`,
    );
    expect(lab.getByRole("link", { name: "Carteira observada" })).toHaveAttribute(
      "href",
      `/pro-terminal/wallets/${wallet}`,
    );
    expect(lab.getByText("75/100")).toBeInTheDocument();
    expect(lab.getByText("Não registrada")).toBeInTheDocument();
    expect(lab.getByText("Componentes registrados: 0/4.")).toBeInTheDocument();
    expect(lab.getByText(/não comprova histórico completo/)).toBeInTheDocument();
    expect(lab.getByText(/possíveis janelas sobrepostas/)).toBeInTheDocument();
    fireEvent.click(lab.getByText("1 referência(s) de transação registrada(s)"));
    expect(lab.getByText(transaction)).toBeInTheDocument();
    expect(lab.getByText(/Hipóteses ainda sem confirmação/)).toBeInTheDocument();
    expect(state.readAlerts).toHaveBeenCalledTimes(1);
    expect(state.readRanking).toHaveBeenCalledTimes(1);
    expect(state.from).not.toHaveBeenCalled();
    fireEvent.click(lab.getByRole("button", { name: "Fechar investigação" }));
    expect(
      screen.queryByRole("region", { name: "Investigação do alerta" }),
    ).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
  it("separates missing score/version and evidence from a real measured zero", async () => {
    state.report.rows[0]!.score = null;
    state.report.rows[0]!.details = null;
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByText("Não informada ou inválida")).toBeInTheDocument();
    expect(lab.getByText("Não registrada")).toBeInTheDocument();
    expect(lab.queryByText("0/100")).not.toBeInTheDocument();
    expect(lab.getByText("Não informadas")).toBeInTheDocument();
    expect(lab.getByText(/Escopo e completude da coleta não comprovados/)).toBeInTheDocument();
    expect(lab.getByText(/Não há dados de revisão nos campos carregados/)).toBeInTheDocument();
    expect(lab.queryByText("Normal")).not.toBeInTheDocument();
  });
  it("shows an explicitly stored zero and score version without inventing absent components", async () => {
    state.report.rows[0]!.score = 0;
    state.report.rows[0]!.details = {
      scoreVersion: "stored-heuristic-v1",
      tradeCount: 0,
      totalVolume: 0,
      components: { volume: 0, concentration: null, timing: null, odds: null },
    };
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByText("stored-heuristic-v1")).toBeInTheDocument();
    expect(lab.getAllByText("0/100")).toHaveLength(2);
    expect(lab.getByText("Componentes registrados: 1/4.")).toBeInTheDocument();
    expect(lab.getByText(/0,00/)).toBeInTheDocument();
    expect(lab.getAllByText("Não informado")).toHaveLength(3);
  });
  it("refuses a conflicting match attribution while retaining the joined wallet identity", async () => {
    state.report.links.push({ condition_id: condition, match_id: "other-match" });
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByText("Conflito na associação à partida")).toBeInTheDocument();
    expect(lab.queryByRole("link", { name: "Equipe A vs Equipe B" })).not.toBeInTheDocument();
    expect(lab.getByRole("link", { name: "Carteira observada" })).toBeInTheDocument();
  });
  it("keeps failed associations and unjoined wallet data unavailable rather than confirmed", async () => {
    state.report.linkReadFailed = true;
    state.report.rows[0]!.wallet_id = null;
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByText("Consulta de vínculos indisponível")).toBeInTheDocument();
    expect(lab.getByText("Sem vínculo confirmado")).toBeInTheDocument();
    expect(lab.queryAllByRole("link")).toHaveLength(0);
    expect(state.from).not.toHaveBeenCalled();
  });
  it("does not reinterpret an inconsistent evidence window or invalid score as a conclusion", async () => {
    state.report.rows[0]!.score = undefined;
    state.report.rows[0]!.details!.lastTradeAt = "2026-11-22T09:00:00Z";
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByText("Não informada ou inconsistente")).toBeInTheDocument();
    expect(lab.getByText("Não informada ou inválida")).toBeInTheDocument();
    expect(lab.getByText(/não comprova manipulação/)).toBeInTheDocument();
  });
  it("handles a selected record leaving the loaded cut without fetching a separate detail", async () => {
    const { client } = show();
    await open();
    const previousCalls = state.readAlerts.mock.calls.length;
    client.setQueryData(["pro-terminal", "individual-alerts"], { ...state.report, rows: [] });
    await waitFor(() =>
      expect(screen.getByText(/Registro fora do recorte carregado/)).toBeInTheDocument(),
    );
    expect(state.readAlerts).toHaveBeenCalledTimes(previousCalls);
    expect(state.from).not.toHaveBeenCalled();
  });
  it("explains a recorded cross-page switch with exact outcomes and timestamps, without calling a new reader", async () => {
    state.report.rows[0]!.anomaly_type = "position_change";
    state.report.rows[0]!.details = {
      scoreVersion: "wallet-movement-v2",
      movementKind: "side-switch",
      movementUsd: 1200,
      referenceUsd: 1000,
      soldOutcomeIndex: 0,
      boughtOutcomeIndex: 1,
      soldOutcome: "WBT",
      boughtOutcome: "Phantom",
      soldUsd: 1200,
      boughtUsd: 1500,
      soldShares: 3000,
      boughtShares: 3000,
      soldWeightedPrice: 0.4,
      boughtWeightedPrice: 0.5,
      observedSoldBeforeShares: 4000,
      observedSoldAfterShares: 1000,
      observedBoughtBeforeShares: 500,
      observedBoughtAfterShares: 3500,
      observedWindowStart: "2026-11-22T09:58:00Z",
      balanceEvidenceScope: "bounded_recorded_window_not_full_inventory",
      soldAt: "2026-11-22T10:00:00Z",
      boughtAt: "2026-11-22T10:01:00Z",
      firstTradeAt: "2026-11-22T10:00:00Z",
      lastTradeAt: "2026-11-22T10:01:00Z",
      intervalSeconds: 60,
      tradeCount: 2,
      totalVolume: 2700,
      evidenceScope: "observed_persisted_five_minute_window",
      transactionHashes: [transaction],
    };
    show();
    const { panel } = await open();
    const lab = within(panel);
    expect(lab.getByRole("region", { name: "Troca de lado observada" })).toBeInTheDocument();
    expect(lab.getByText("WBT")).toBeInTheDocument();
    expect(lab.getByText("Phantom")).toBeInTheDocument();
    expect(lab.getByText(/60 segundos/)).toBeInTheDocument();
    expect(lab.getByText(/Redução observada/)).toBeInTheDocument();
    expect(lab.getByText(/Aumento observado/)).toBeInTheDocument();
    expect(lab.getByText(/40.00¢/)).toBeInTheDocument();
    expect(lab.getByText(/50.00¢/)).toBeInTheDocument();
    expect(lab.getByText(/Exposição líquida observada somente no recorte/)).toBeInTheDocument();
    expect(lab.getByText(/compras anteriores suficientes no recorte/)).toBeInTheDocument();
    expect(lab.getByText(/saldo mostrado considera apenas as operações/)).toBeInTheDocument();
    expect(lab.getByText(/páginas distintas do histórico/)).toBeInTheDocument();
    expect(lab.getByText(/não comprova que a carteira encerrou toda a posição/i)).toBeInTheDocument();
    expect(state.readHoldings).not.toHaveBeenCalled();
    const check = lab.getByRole("button", { name: "Ver posições atuais" });
    fireEvent.click(check);
    await waitFor(() => expect(state.readHoldings).toHaveBeenCalledWith({
      data: { wallet, conditionId: condition },
    }));
    expect(await lab.findByText("DOIS RESULTADOS MANTIDOS")).toBeInTheDocument();
    expect(lab.getByText(/Hedge é uma possibilidade, não uma conclusão/)).toBeInTheDocument();
    expect(lab.getByText(/Posições atuais não provam se houve hedge/)).toBeInTheDocument();
    expect(state.readAlerts).toHaveBeenCalledTimes(1);
    expect(state.from).not.toHaveBeenCalled();
  });

});
