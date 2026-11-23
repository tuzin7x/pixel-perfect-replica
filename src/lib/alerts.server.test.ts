import { describe, expect, it } from "vitest";
import { suspicionAlerts } from "./alerts.server";

describe("alert center: suspicion alerts", () => {
  it("alerts once per level reached, never for the same level twice or for a drop", () => {
    const rows = [
      { match_id: "m", as_of: "2026-11-23T10:00:00Z", verdict: "alta", score: 50 },
      { match_id: "m", as_of: "2026-11-23T10:10:00Z", verdict: "alta", score: 55 },
      { match_id: "m", as_of: "2026-11-23T10:20:00Z", verdict: "extremamente_alta", score: 80 },
      { match_id: "m", as_of: "2026-11-23T10:30:00Z", verdict: "alta", score: 60 },
    ];
    const a = suspicionAlerts(rows, new Map([["m", "A x B"]]));
    expect(a.map((x) => x.key)).toEqual(["suspeita:m:alta", "suspeita:m:extremamente_alta"]);
    expect(a[1]!.priority).toBe(1);
    expect(a[0]!.title).toMatch(/A x B/);
    expect(a[0]!.detail).toMatch(/Não é prova/);
  });
});
