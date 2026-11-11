import { afterEach, describe, expect, it, vi } from "vitest";
import { FACEIT_ESEA_ORGANIZER, faceitResearchGet, faceitResearchPathAllowed } from "./faceit.server";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("FACEIT research read (self-hosted runner)", () => {
  it("allows only the four fixed path shapes", () => {
    expect(faceitResearchPathAllowed(`/organizers/${FACEIT_ESEA_ORGANIZER}/championships?offset=300&limit=100`)).toBe(true);
    expect(faceitResearchPathAllowed("/championships/4bc908af-f592-4884-849c-789632b2089a/matches?type=past&offset=0&limit=100")).toBe(true);
    expect(faceitResearchPathAllowed("/matches/1-ef23abf0-60b8-49a9-9ab5-480c4f6d2ae1/stats")).toBe(true);
    expect(faceitResearchPathAllowed("/players/14550649-9b4c-47e5-a33e-afa3363c4afd/history?game=cs2&offset=100&limit=100")).toBe(true);
    for (const bad of ["/organizers/other-organizer-id/championships?offset=0&limit=100", "/players/abc12345/history?game=dota2&offset=0&limit=100",
      "/matches/1-ef23abf0/stats?x=1", "https://evil.example/matches/1-ef23abf0/stats", "/matches/../players/x/stats", 5, null])
      expect(faceitResearchPathAllowed(bad)).toBe(false);
  });
  it("never calls FACEIT for a refused path or without the key, and passes the status through", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("FACEIT_API_KEY", "");
    expect(await faceitResearchGet("/players/x")).toEqual({ status: 400, data: null });
    expect(await faceitResearchGet("/matches/1-ef23abf0-60b8/stats")).toEqual({ status: 401, data: null });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("FACEIT_API_KEY", "k");
    expect(await faceitResearchGet("/matches/1-ef23abf0-60b8/stats")).toEqual({ status: 429, data: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://open.faceit.com/data/v4/matches/1-ef23abf0-60b8/stats");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });
});
