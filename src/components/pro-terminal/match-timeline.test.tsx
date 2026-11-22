import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectMatchTimeline,
  type MatchTimelineInput,
  type TimelineAlert,
  type TimelineTrade,
} from "./match-timeline-data";
import { MatchTimeline } from "./match-timeline";

const condition = `0x${"a".repeat(64)}`;
const otherCondition = `0x${"b".repeat(64)}`;
const asOf = Date.parse("2026-11-22T12:20:00Z");
const trade: TimelineTrade = {
  id: "trade-1",
  condition_id: condition,
  side: "BUY",
  outcome: "Equipe A",
  value_usd: 12.5,
  timestamp: "2026-11-22T12:12:00Z",
  received_at: "2026-11-22T12:12:01Z",
  created_at: "2026-11-22T12:12:02Z",
};
const alert: TimelineAlert = {
  id: "alert-1",
  condition_id: condition,
  match_id: null,
  detected_at: "2026-11-22T12:13:00Z",
  created_at: "2026-11-22T12:13:01Z",
  anomaly_type: "large_trade",
  score: 80,
};
const input = (): MatchTimelineInput => ({
  matchId: "match-a",
  scheduledAt: "2026-11-22T13:00:00Z",
  conditions: [condition],
  asOf,
  maps: [
    {
      id: "map-1",
      match_id: "match-a",
      confirmed: true,
      fetched_at: "2026-11-22T12:10:00Z",
      map: { display_name: "Mirage" },
      team1_score: 8,
      team2_score: 6,
    },
  ],
  trades: [trade],
  alerts: [alert],
  market: {
    conditionId: condition,
    history: [{ at: "2026-11-22T12:11:00Z", midpoint1: 0.62, midpoint2: 0.38, tradeable: true }],
  },
});
const sources = { maps: "ready", trades: "ready", alerts: "ready", links: "ready" } as const;
afterEach(cleanup);

describe("stored match timeline projection", () => {
  it("orders real observation times and keeps a future planned kickoff explicitly separate", () => {
    const result = projectMatchTimeline(input());
    expect(result.events.map((event) => event.kind)).toEqual([
      "map",
      "tick",
      "trade",
      "alert",
      "planned",
    ]);
    expect(result.events[0]?.at).toBe("2026-11-22T12:10:00Z");
    expect(result.events.at(-1)).toMatchObject({
      kind: "planned",
      title: "Horário agendado da série",
    });
    expect(result.events.at(-1)?.time).toBeGreaterThan(asOf);
  });

  it("never derives a map's time from its series order or missing fetch timestamp", () => {
    const base = input();
    const maps = base.maps!.map((row) => ({ ...row, fetched_at: null }));
    const result = projectMatchTimeline({ ...base, maps });
    expect(result.undatedMaps).toBe(1);
    expect(result.events.some((event) => event.kind === "map")).toBe(false);
    expect(
      projectMatchTimeline({
        ...base,
        maps: maps.map((row) => ({ ...row, fetched_at: "invalid" })),
      }).undatedMaps,
    ).toBe(1);
  });

  it("excludes future, unconfirmed and foreign map observations without inventing dates", () => {
    const base = input();
    const map = base.maps![0]!;
    expect(
      projectMatchTimeline({
        ...base,
        maps: [
          { ...map, fetched_at: "2026-11-22T12:20:01Z" },
          { ...map, id: "map-2", confirmed: false },
          { ...map, id: "map-3", match_id: "match-b" },
        ],
      }).events.some((event) => event.kind === "map"),
    ).toBe(false);
  });

  it.each<Partial<TimelineTrade>>([
    { condition_id: otherCondition },
    { condition_id: "not-a-condition" },
    { side: "UNKNOWN" },
    { timestamp: "invalid" },
    { timestamp: "2026-11-22T12:20:01Z" },
    { received_at: "" },
    { created_at: "" },
    { received_at: "2026-11-22T12:20:01Z" },
    { created_at: "2026-11-22T12:20:01Z" },
    { received_at: "2026-11-22T12:11:59Z" },
    { created_at: "2026-11-22T12:11:59Z" },
  ])("refuses trades without a current condition and all three valid times: %j", (patch) => {
    expect(
      projectMatchTimeline({ ...input(), trades: [{ ...trade, ...patch }] }).events.some(
        (event) => event.kind === "trade",
      ),
    ).toBe(false);
  });

  it.each<Partial<TimelineAlert>>([
    { condition_id: otherCondition },
    { match_id: "match-b" },
    { detected_at: "invalid" },
    { detected_at: "2026-11-22T12:20:01Z" },
    { created_at: "" },
    { created_at: "2026-11-22T12:20:01Z" },
  ])("refuses alerts outside the condition, fixture or knowledge cutoff: %j", (patch) => {
    expect(
      projectMatchTimeline({ ...input(), alerts: [{ ...alert, ...patch }] }).events.some(
        (event) => event.kind === "alert",
      ),
    ).toBe(false);
  });

  it("drops price history and activity as soon as condition ownership is lost", () => {
    const result = projectMatchTimeline({ ...input(), conditions: [] });
    expect(result.events.map((event) => event.kind)).toEqual(["map", "planned"]);
  });

  it("accepts a canonical uppercase stored condition but not arbitrary schema text", () => {
    expect(
      projectMatchTimeline({
        ...input(),
        trades: [{ ...trade, condition_id: `0x${"A".repeat(64)}` }],
      }).events.some((event) => event.kind === "trade"),
    ).toBe(true);
    expect(
      projectMatchTimeline({
        ...input(),
        conditions: ["not-a-condition"],
        trades: [{ ...trade, condition_id: "not-a-condition" }],
      }).events.some((event) => event.kind === "trade"),
    ).toBe(false);
  });

  it("bounds inspected history and keeps unavailable prices unavailable", () => {
    const result = projectMatchTimeline({
      ...input(),
      market: {
        conditionId: condition,
        history: [
          { at: "2026-11-22T12:11:00Z", midpoint1: null, midpoint2: null, tradeable: false },
          { at: "invalid", midpoint1: 0.62, midpoint2: 0.38, tradeable: true },
          { at: "2026-11-22T12:20:01Z", midpoint1: 0.62, midpoint2: 0.38, tradeable: true },
        ],
      },
    });
    const ticks = result.events.filter((event) => event.kind === "tick");
    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.detail).toContain("— / —");
    expect(ticks[0]?.detail).not.toContain("0%");
  });

  it("deduplicates repeated records and orders equal timestamps deterministically", () => {
    const second = { ...trade, id: "trade-2", side: "SELL" };
    const first = projectMatchTimeline({ ...input(), trades: [second, trade, trade] });
    const reversed = projectMatchTimeline({ ...input(), trades: [trade, second] });
    expect(first.events).toEqual(reversed.events);
    expect(first.events.filter((event) => event.kind === "trade").map((event) => event.id)).toEqual(
      ["trade:trade-1", "trade:trade-2"],
    );
  });
});

describe("match timeline presentation", () => {
  it("labels the schedule and collection time, and names undated maps without fake chronology", () => {
    const base = input();
    render(
      <MatchTimeline
        {...base}
        maps={[...base.maps!, { ...base.maps![0]!, id: "undated", fetched_at: null }]}
        timezone="America/Sao_Paulo"
        inspected
        sources={sources}
      />,
    );
    expect(screen.getByText("Agendado")).toBeInTheDocument();
    expect(screen.getByText(/Planejado na fixture/)).toBeInTheDocument();
    expect(screen.getByText(/1 mapa\(s\) sem horário de coleta/)).toBeInTheDocument();
    const mapEvent = screen.getByText("Mapa observado: Mirage").closest("li")!;
    expect(within(mapEvent).getByText(/09:10/)).toHaveAttribute("dateTime", "2026-11-22T12:10:00Z");
    expect(screen.queryByText(/Mapa iniciado|Mapa encerrado/)).not.toBeInTheDocument();
  });

  it("keeps failed and loading reads explicit and never displays their cached rows as observations", () => {
    render(
      <MatchTimeline
        {...input()}
        timezone="UTC"
        inspected
        sources={{ maps: "error", trades: "error", alerts: "loading", links: "ready" }}
      />,
    );
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Carregando alertas");
    expect(screen.queryByText("Mapa observado: Mirage")).not.toBeInTheDocument();
    expect(screen.queryByText("Compra registrada")).not.toBeInTheDocument();
    expect(screen.queryByText(/Alerta registrado:/)).not.toBeInTheDocument();
  });

  it("explains manual evidence and unavailable observations without claiming a clean zero", () => {
    render(
      <MatchTimeline
        matchId="match-a"
        scheduledAt={null}
        conditions={[]}
        asOf={asOf}
        market={null}
        timezone="UTC"
        inspected={false}
        sources={{ ...sources, trades: "unlinked" }}
      />,
    );
    expect(screen.getByText(/Consulte evidências/)).toBeInTheDocument();
    expect(screen.getByText(/Sem condição com vínculo vigente/)).toBeInTheDocument();
    expect(
      screen.getByText(/Nenhuma ocorrência datada e vinculada disponível/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\b0 (negociações|alertas|mapas)\b/)).not.toBeInTheDocument();
  });

  it("starts with twelve events and expands the already loaded slice", () => {
    const trades = Array.from({ length: 15 }, (_, index) => ({
      ...trade,
      id: `trade-${String(index).padStart(2, "0")}`,
    }));
    render(
      <MatchTimeline {...input()} trades={trades} timezone="UTC" inspected sources={sources} />,
    );
    const list = screen.getByRole("list", { name: "Eventos da partida" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: /Exibir mais eventos/ }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(19);
    expect(screen.queryByRole("button", { name: /Exibir mais eventos/ })).not.toBeInTheDocument();
  });
});
