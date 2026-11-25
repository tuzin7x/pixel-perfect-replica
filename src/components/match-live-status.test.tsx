/**
 * "Acompanhamento ao vivo" (R52): reads the linked event while the page is visible, applies Sports
 * channel messages only after the event's identity is verified, stops at the end or on a broken link,
 * never needs the query cache (no persisted "live" after a reload), and cleans every timer and socket.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { EMPTY_LIVE, reduceLive, snapshotFromGammaEvent, type LiveState } from "@/lib/polymarket/sports-live";
import { gammaEventUrl, SPORTS_POLL_MS, SPORTS_POLL_WHILE_REALTIME_MS, type SportsLiveDeps, type SportsLiveView } from "@/lib/polymarket/use-sports-live";
import { LiveStatusCard, liveIdentityFromQuote, MatchLiveStatus } from "./match-live-status";

const quote = { eventId: "1379578", marketUrl: "https://polymarket.com/event/cs2-furia-fal2-2026-11-14", gameId: "1762448",
  team1Label: "FURIA", team2Label: "Team Falcons", format: "BO3" } as unknown as QuoteResult;
const teams = [{ name: "FURIA", abbreviation: "furia" }, { name: "Team Falcons", abbreviation: "fal2" }];
const event = (o: Record<string, unknown> = {}) => ({ id: "1379578", slug: "cs2-furia-fal2-2026-11-14", gameId: 1762448, teams,
  score: "3-4|1-0|Bo3", period: "2/3", live: true, ended: false, updatedAt: "2026-11-14T12:59:07Z", ...o });
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

function harness(bodies: (() => Promise<Response>)[]) {
  const fetch = vi.fn(async () => (bodies.length > 1 ? bodies.shift()! : bodies[0]!)());
  const sub: { l: { filter: (r: string) => boolean; onMessage: (m: unknown, at: number) => void } | null } = { l: null };
  const unsubscribe = vi.fn(() => { sub.l = null; });
  const channel = { subscribe: vi.fn((l: NonNullable<typeof sub.l>, onStatus?: (s: string) => void) => { sub.l = l; onStatus?.("open"); return unsubscribe; }), status: () => "open" };
  const deps: SportsLiveDeps = { fetch: fetch as never, channel: () => channel as never, now: () => Date.now() };
  return { fetch, channel, unsubscribe, sub, deps };
}
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const show = (h: ReturnType<typeof harness>) => render(<MatchLiveStatus quote={quote} team1="FURIA" team2="Team Falcons" tz="America/Sao_Paulo" deps={h.deps} />);

describe("live tracking panel (container)", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse("2026-11-14T13:09:00Z")); });
  afterEach(() => { cleanup(); vi.useRealTimers(); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); });

  it("reads the linked event without the browser cache, then takes channel messages only for this game", async () => {
    const h = harness([async () => ok(event())]);
    show(h);
    await flush();
    expect(h.fetch).toHaveBeenCalledWith(gammaEventUrl("1379578"), expect.objectContaining({ cache: "no-store" }));
    expect(screen.getByText("Mapa 2 de 3")).toBeTruthy();
    expect(screen.getByText("3 – 4")).toBeTruthy();
    expect(screen.getByText("Tempo real")).toBeTruthy(); // channel open = real time (owner 2026-11-23)
    expect(h.channel.subscribe).toHaveBeenCalledTimes(1);
    expect(h.sub.l!.filter('{"gameId":1762448}')).toBe(true);
    expect(h.sub.l!.filter('{"gameId":5,"score":"2-1"}')).toBe(false);
    act(() => {
      h.sub.l!.onMessage({ gameId: 5, score: "2-1", period: "2H" }, Date.now());
      h.sub.l!.onMessage({ gameId: 1762448, homeTeam: "FURIA", awayTeam: "Team Falcons", score: "4-4|1-0|Bo3", period: "2/3", live: true, ended: false }, Date.now());
    });
    expect(screen.getByText("4 – 4")).toBeTruthy();
    expect(screen.getByText("Tempo real")).toBeTruthy();
    expect(screen.getByText("Mapa 2 · round 8: FURIA (4–4)")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(SPORTS_POLL_MS); });
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it("while the channel delivers this game, the cached REST read never overrides it and is read every 3 min", async () => {
    // The 2nd read carries an OLDER score with a NEWER source time than the browser's receive time: applied,
    // it would fake a correction. While the channel is live it is not applied.
    const h = harness([async () => ok(event()), async () => ok(event({ score: "3-4|1-0|Bo3", updatedAt: "2026-11-14T13:09:30Z" })), async () => ok(event())]);
    show(h);
    await flush();
    const frame = { gameId: 1762448, leagueAbbreviation: "cs2", homeTeam: "FURIA", awayTeam: "Team Falcons", status: "running",
      score: "5-4|1-0|Bo3", period: "2/3", live: true, ended: false };
    act(() => { h.sub.l!.onMessage(frame, Date.now()); });
    expect(screen.getByText("5 – 4")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(SPORTS_POLL_MS); });   // the read scheduled before the channel spoke
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText("5 – 4")).toBeTruthy();
    expect(screen.queryByText(/corrigidos pela fonte/)).toBeNull();
    act(() => { h.sub.l!.onMessage(frame, Date.now()); });               // re-sent about every 20 s
    await act(async () => { vi.advanceTimersByTime(SPORTS_POLL_WHILE_REALTIME_MS - 1_000); });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    await act(async () => { vi.advanceTimersByTime(2_000); });
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(3);
  });

  it("leaving the page (or changing fixture, which remounts it) leaves no socket and no timer", async () => {
    const h = harness([async () => ok(event())]);
    const view = show(h);
    await flush();
    view.unmount();
    expect(h.unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no reads while the page is hidden; one read as soon as it is shown again", async () => {
    const h = harness([async () => ok(event())]);
    show(h);
    await flush();
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await act(async () => { vi.advanceTimersByTime(5 * SPORTS_POLL_MS); });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it("stops at the end of the series (channel released); the end is shown, never settled", async () => {
    const h = harness([async () => ok(event({ score: "000-000|2-0|Bo3", period: "2/3", live: false, ended: true }))]);
    show(h);
    await flush();
    expect(screen.getAllByText("Encerrada na fonte").length).toBeGreaterThan(0);
    await act(async () => { vi.advanceTimersByTime(10 * SPORTS_POLL_MS); });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.sub.l).toBeNull();
  });

  it("a link that does not hold (other teams) shows why and stops reading", async () => {
    const h = harness([async () => ok(event({ teams: [teams[0], { name: "Team Liquid" }] }))]);
    show(h);
    await flush();
    expect(screen.getByText(/times do evento na fonte não conferem/)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(10 * SPORTS_POLL_MS); });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.channel.subscribe).not.toHaveBeenCalled();
  });

  it("a failed read is said plainly and retried later (backoff), the rest of the page untouched", async () => {
    const h = harness([async () => { throw new Error("offline"); }, async () => ok(event())]);
    show(h);
    await flush();
    expect(screen.getByText(/Não foi possível ler a fonte agora/)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(SPORTS_POLL_MS); });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(SPORTS_POLL_MS); });
    await flush();
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText("3 – 4")).toBeTruthy();
  });

  it("without a linked market there is no read at all and an honest message", () => {
    const h = harness([async () => ok(event())]);
    render(<MatchLiveStatus quote={undefined} team1="A" team2="B" tz="UTC" deps={h.deps} />);
    expect(screen.getByText(/Sem mercado da Polymarket para esta partida/)).toBeTruthy();
    expect(screen.getByText("Sem fonte")).toBeTruthy();
    expect(screen.queryByText(/placar esportivo público/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(liveIdentityFromQuote({ ...quote, marketUrl: "https://example.com/x" } as QuoteResult)).toBeNull();
  });
});

describe("live tracking card (presentational)", () => {
  afterEach(() => cleanup());
  const base: SportsLiveView = { state: EMPTY_LIVE, teams: null, waiting: false, problem: null,
    rest: { readAt: Date.parse("2026-11-14T13:09:00Z"), failing: false }, ws: { status: "idle", messageAt: null } };
  const withState = (...events: Record<string, unknown>[]) => {
    const ident = liveIdentityFromQuote(quote)!;
    return events.reduce<LiveState>((s, e, i) => {
      const r = snapshotFromGammaEvent(event(e), ident, Date.parse("2026-11-14T13:00:00Z") + i * 60_000);
      return r.ok && r.value.snapshot ? reduceLive(s, r.value.snapshot, { t1: "FURIA", t2: "Team Falcons" }) : s;
    }, EMPTY_LIVE);
  };
  const card = (view: SportsLiveView, t1 = "FURIA", t2 = "Team Falcons") => render(
    <LiveStatusCard linked view={view} now={Date.parse("2026-11-14T13:09:30Z")} team1={t1} team2={t2} tz="America/Sao_Paulo" sourceUrl={quote.marketUrl} />);

  it("says when the source has no round data instead of showing 0-0", () => {
    card({ ...base, state: withState({ score: "000-000|0-1|Bo3", period: "2/3", updatedAt: "2026-11-14T12:00:00Z" }) });
    expect(screen.getByText(/fim de mapa ou série sem cobertura de rounds/)).toBeTruthy();
    expect(screen.queryByText("0 – 0")).toBeNull();
  });
  it("team names are text, never markup; the source link opens safely", () => {
    const view = card({ ...base, state: withState({}) }, '<img src=x onerror="alert(1)">', "Team Falcons");
    expect(view.container.querySelector("img")).toBeNull();
    expect(screen.getByText('<img src=x onerror="alert(1)">')).toBeTruthy();
    const a = screen.getByRole("link", { name: /Abrir na fonte/ });
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  });
  it("the log is not announced line by line, is keyboard-focusable, and offers a jump to the newest lines", () => {
    const first = withState({ score: "3-4|1-0|Bo3", updatedAt: "2026-11-14T12:59:00Z" }, { score: "4-4|1-0|Bo3", updatedAt: "2026-11-14T13:01:00Z" });
    const view = card({ ...base, state: first });
    const log = screen.getByRole("log");
    expect(log.getAttribute("aria-live")).toBe("off");
    expect(log.getAttribute("tabindex")).toBe("0");
    // The reader scrolled up: new lines are counted, not forced into view.
    Object.defineProperty(log, "scrollHeight", { configurable: true, value: 600 });
    Object.defineProperty(log, "clientHeight", { configurable: true, value: 176 });
    log.scrollTop = 0;
    fireEvent.scroll(log);
    const more = withState({ score: "3-4|1-0|Bo3", updatedAt: "2026-11-14T12:59:00Z" }, { score: "4-4|1-0|Bo3", updatedAt: "2026-11-14T13:01:00Z" },
      { score: "5-4|1-0|Bo3", updatedAt: "2026-11-14T13:03:00Z" }, { score: "5-5|1-0|Bo3", updatedAt: "2026-11-14T13:05:00Z" });
    view.rerender(<LiveStatusCard linked view={{ ...base, state: more }} now={Date.parse("2026-11-14T13:09:30Z")} team1="FURIA" team2="Team Falcons" tz="America/Sao_Paulo" sourceUrl={quote.marketUrl} />);
    const jump = screen.getByRole("button", { name: /2 novas/ });
    fireEvent.click(jump);
    expect(screen.queryByRole("button", { name: /novas/ })).toBeNull();
    expect(log.scrollTop).toBe(600);
  });
  it("the scoreline keeps long names inside a 360-px column (three-column grid, names may wrap)", () => {
    card({ ...base, state: withState({}) }, "Grêmio Esports Academy Extremely Long Name", "Spirit Academy Green Reserve");
    const line = document.querySelector("[data-scoreline]")!;
    expect(line.className).toContain("grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]");
    for (const span of [line.children[0]!, line.children[2]!]) expect(span.className).toMatch(/min-w-0.*\[overflow-wrap:anywhere\]/);
  });
});

describe("mounting on the match page", () => {
  it("only for a live (or due) fixture, keyed by fixture, outside the odds card", () => {
    const src = readFileSync(join(process.cwd(), "src/components/match-live-workspace.tsx"), "utf8");
    expect(src).toMatch(/\(effectiveStatus==="live"\|\|awaitingLive\)&&<MatchLiveStatus key=\{match\.id\} quote=\{quote\}/);
    expect(src.match(/<MatchLiveStatus /g)).toHaveLength(1);
    const painel = readFileSync(join(process.cwd(), "src/components/painel-dashboard.tsx"), "utf8");
    expect(painel).not.toMatch(/MatchLiveStatus|useSportsLive|sports-live/);   // never one connection per card
  });
});
