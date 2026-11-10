import { afterEach, describe, expect, it, vi } from "vitest";
import { hasOddspapiKey, oddspapiProbe, oddspapiProbePathAllowed } from "./oddspapi.server";

afterEach(() => { vi.unstubAllEnvs(); });

describe("OddsPapi research probe", () => {
  it("accepts only the fixed read-only path shapes", () => {
    for (const ok of ["/v4/sports", "/v4/sports?language=en", "/v4/tournaments?sportId=17", "/v4/odds-by-tournaments?bookmaker=pinnacle&tournamentIds=17,8",
      "/v4/historical-odds?fixtureId=id1000000758265379&bookmakers=pinnacle,bet365", "/v4/fixtures?sportId=17&from=2026-11-10T00:00:00Z&to=2026-11-11T00:00:00Z"])
      expect(oddspapiProbePathAllowed(ok)).toBe(true);
    for (const bad of ["", "/v4/sports?apiKey=x", "/v4/odds?fixtureId=1&bookmakers=pinnacle&apiKey=x", "https://evil.example/v4/sports", "/v4/../admin", "/v3/sports"])
      expect(oddspapiProbePathAllowed(bad)).toBe(false);
  });
  it("is idle without the secret and never returns the key", async () => {
    vi.stubEnv("ODDSPAPI_API_KEY", "");
    expect(hasOddspapiKey()).toBe(false);
    await expect(oddspapiProbe("/v4/sports")).rejects.toThrow(/ODDSPAPI_API_KEY/);
    vi.stubEnv("ODDSPAPI_API_KEY", "secret-key-123456");
    let seen = "";
    const fake = (async (url: string) => { seen = url; return new Response(JSON.stringify({ echo: url })); }) as unknown as typeof fetch;
    const r = await oddspapiProbe("/v4/tournaments?sportId=17", fake);
    expect(seen).toBe("https://api.oddspapi.io/v4/tournaments?sportId=17&apiKey=secret-key-123456");
    expect(r.status).toBe(200);
    expect(r.body).not.toContain("secret-key-123456");
    await expect(oddspapiProbe("/v4/sports?apiKey=x", fake)).rejects.toThrow(/não permitido/);
  });
});
