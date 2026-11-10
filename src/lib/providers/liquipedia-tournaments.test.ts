import { describe, expect, it } from "vitest";
import { discoveryTierIndex, eventTypeQueue, inYearWindow, parseInfoboxEventType, pickLinkCandidates, pickTournamentTitle, titleAncestors, tournamentSearchQuery, venueTypeOf,
  venuePageOf, type EventTypePage } from "./liquipedia-tournaments";

describe("liquipedia tournament targeting", () => {
  it("keeps only current/previous-year events", () => {
    expect(inYearWindow("Intel Extreme Masters/2026/Cologne", 2026)).toBe(true);
    expect(inYearWindow("PGL/2025/Austin", 2026)).toBe(true);
    expect(inYearWindow("PGL/2028/February", 2026)).toBe(false);
    expect(inYearWindow("World Electronic Sports Games/2016", 2026)).toBe(false);
    expect(inYearWindow("Esports World Cup", 2026)).toBe(false);
  });
  it("matches PandaScore names to Liquipedia titles", () => {
    const titles = ["Intel Extreme Masters/2026/Cologne", "Intel Extreme Masters/2026/Cologne/Stage 1", "Intel Extreme Masters/2025/Cologne", "BLAST/Premier/2026/Fall"];
    expect(pickTournamentTitle("IEM Cologne Major 2026", titles)).toBe("Intel Extreme Masters/2026/Cologne");
    expect(pickTournamentTitle("BLAST Rivals Fall 2026", titles)).toBeNull();
    expect(pickTournamentTitle("Esports World Cup 2026", ["Esports World Cup/2026", "Esports World Cup/2026/Qualifier"])).toBe("Esports World Cup/2026");
  });
  it("accepts hub titles fully contained in the name, never ones with an extra word", () => {
    expect(pickTournamentTitle("PGL Masters Bucharest 2026", ["Skriv", "PGL/2026/Masters", "PGL/2026/Masters/Europe/Open/2"])).toBe("PGL/2026/Masters");
    expect(pickTournamentTitle("BLAST Rivals Fall 2026", ["BLAST/Premier/2026/Fall"])).toBeNull();
    expect(pickTournamentTitle("IEM Beijing 2026", ["The MongolZ", "FURIA", "Intel Extreme Masters/2026/Beijing"])).toBe("Intel Extreme Masters/2026/Beijing");
  });
  it("builds a title-restricted search query", () => {
    expect(tournamentSearchQuery("IEM Beijing 2026")).toBe("intitle:2026 intel extreme masters beijing");
  });
});

describe("Liquipedia event type, tier rotation and link order", () => {
  it("reads |type= from the league infobox only", () => {
    expect(parseInfoboxEventType("{{Infobox league\n|name=X\n|type=Offline\n|tier=1\n}}\n==Groups==")).toBe("offline");
    expect(parseInfoboxEventType("{{Infobox league\n|type= Online <!-- x -->\n}}")).toBe("online");
    expect(parseInfoboxEventType("{{Infobox league\n|type=Online/Offline\n}}")).toBe("hybrid");
    expect(parseInfoboxEventType("{{Infobox league\n|name=X\n}}\n{{Other|type=Offline}}")).toBeNull();
    expect(parseInfoboxEventType("no infobox |type=Offline")).toBeNull();
  });
  it("rotates the discovery tier every slot", () => {
    const h = 3600_000;
    expect([0, 1, 2, 3, 4].map((i) => discoveryTierIndex(i * h, 4))).toEqual([0, 1, 2, 3, 0]);
  });
  it("searches never-seen names first, market events and higher tiers before others", () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    const c = (name: string, tier: string, market = false, lastAt = 0) => ({ name, tier, market, lastAt });
    const linked = [
      { pandascore_name: "old-b", liquipedia_title: null, searched_at: "2026-11-08T00:00:00Z" },
      { pandascore_name: "fresh-a", liquipedia_title: null, searched_at: "2026-11-09T06:00:00Z" },
      // A valid link is never searched again (an invalid one is: liquipedia-tournament-links.test.ts).
      { pandascore_name: "IEM Beijing 2026", liquipedia_title: "Intel Extreme Masters/2026/Beijing", searched_at: "2026-11-01T00:00:00Z" },
      { pandascore_name: "old-d", liquipedia_title: null, searched_at: "2026-11-07T00:00:00Z" },
    ];
    const out = pickLinkCandidates([c("old-b", "B"), c("fresh-a", "A"), c("IEM Beijing 2026", "S"), c("old-d", "D"), c("new-d", "D", false, 5), c("new-c-mkt", "C", true), c("new-s", "S")], linked, now, 10);
    expect(out.map((x) => x.name)).toEqual(["new-c-mkt", "new-s", "new-d", "old-b"]);
  });
});

describe("LAN/online of linked tournaments", () => {
  const NOW = Date.parse("2026-11-09T12:00:00Z");
  const page = (title: string, o: Partial<EventTypePage> = {}): EventTypePage =>
    ({ title, tier: "A", event_type: null, parent_title: null, last_fetched_at: null, last_status: null, ...o });
  const map = (...p: EventTypePage[]) => new Map(p.map((x) => [x.title, x]));
  it("ancestors keep the year and never fall back to the series hub", () => {
    expect(titleAncestors("BLAST/Premier/2026/Fall/Playoffs")).toEqual(["BLAST/Premier/2026/Fall", "BLAST/Premier/2026"]);
    expect(titleAncestors("PGL/2026/Masters")).toEqual(["PGL/2026"]);
    expect(titleAncestors("ESL_Challenger_League/Season_50/Europe")).toEqual([]);
  });
  it("a subpage without event type uses its parent, else the nearest ancestor", () => {
    const sub = "BLAST/Premier/2026/Fall/Playoffs";
    expect(venueTypeOf(sub, map(page(sub, { event_type: "online" })))).toBe("online");
    expect(venueTypeOf(sub, map(page(sub, { parent_title: "X/2026/Root" }), page("X/2026/Root", { event_type: "hybrid" })))).toBe("hybrid");
    expect(venueTypeOf(sub, map(page(sub), page("BLAST/Premier/2026/Fall", { event_type: "offline" })))).toBe("offline");
    expect(venueTypeOf(sub, map(page(sub), page("BLAST/Premier/2026/Fall", { event_type: "lan" as any })))).toBeNull();
    expect(venueTypeOf(sub, map())).toBeNull();
  });
  it("names the page that gave the LAN/online type, so its fetch date can be shown (Analista Esportivo v1)", () => {
    const sub = "BLAST/Premier/2026/Fall/Playoffs";
    expect(venuePageOf(sub, map(page(sub, { event_type: "online" })))).toEqual({ type: "online", title: sub });
    expect(venuePageOf(sub, map(page(sub, { parent_title: "X/2026/Root" }), page("X/2026/Root", { event_type: "hybrid" }))))
      .toEqual({ type: "hybrid", title: "X/2026/Root" });
    expect(venuePageOf(sub, map(page(sub), page("BLAST/Premier/2026/Fall", { event_type: "offline" }))))
      .toEqual({ type: "offline", title: "BLAST/Premier/2026/Fall" });
    expect(venuePageOf(sub, map())).toBeNull();
  });
  it("queues linked pages without a type (and their stored ancestors) first, bounded, with a 12h retry", () => {
    const a = "Org/2026/Cup/Playoffs", b = "Other/2026/Open", c = "Done/2026/Event";
    const pages = map(
      page(a, { last_fetched_at: new Date(NOW - 3600_000).toISOString() }), page("Org/2026/Cup"),
      page(b), page(c, { event_type: "offline" }));
    const q = eventTypeQueue([{ title: a, tier: "A" }, { title: b, tier: "S" }, { title: c, tier: "B" }], pages, NOW, 6);
    // a was read 1h ago (no infobox type): not re-read, but its stored root is.
    expect(q.fetch).toEqual(["Org/2026/Cup", b]);
    expect(q.enqueue).toEqual([]);
    expect(eventTypeQueue([{ title: a, tier: "A" }, { title: b, tier: "S" }], pages, NOW, 1).fetch).toEqual(["Org/2026/Cup"]);
  });
  it("enqueues a missing ancestor of an already-read subpage and a linked title never stored", () => {
    const a = "Org/2026/Cup/Group_Stage";
    const read = new Date(NOW - 13 * 3600_000).toISOString();
    const q = eventTypeQueue([{ title: a, tier: "B" }, { title: "New/2026/Event", tier: "C" }], map(page(a, { tier: "B", last_fetched_at: read })), NOW, 6);
    expect(q.fetch).toEqual([a]);
    expect(q.enqueue).toEqual([{ title: "Org/2026/Cup", tier: "B", parent_title: null }, { title: "New/2026/Event", tier: "C", parent_title: null }]);
    // "missing" pages wait 72h.
    const missing = map(page(a, { last_fetched_at: read, last_status: "missing" }), page("Org/2026/Cup", { last_fetched_at: read, last_status: "missing" }));
    expect(eventTypeQueue([{ title: a, tier: "B" }], missing, NOW, 6).fetch).toEqual([]);
  });
});
