/** Re-audit F12: forged traffic is limited per client and never charges the authenticated delivery quota. */
import { describe, expect, it } from "vitest";
import { citoClientKey, createCitoGate } from "./cito-webhook-gate";

describe("Cito webhook gate (re-audit F12)", () => {
  it("failed attempts are counted per client; other clients are not refused", () => {
    const g = createCitoGate({ invalidPerClient: 2, deliveries: 5, windowMs: 1000 });
    expect(g.refused("evil", 0)).toBe(false);
    g.invalid("evil", 0); g.invalid("evil", 1);
    expect(g.refused("evil", 2)).toBe(true);
    expect(g.refused("cito", 2)).toBe(false);
    expect(g.refused("evil", 1002)).toBe(false); // new window
  });
  it("failed attempts never consume the authenticated quota; the quota itself still applies", () => {
    const g = createCitoGate({ invalidPerClient: 1000, deliveries: 3, windowMs: 1000 });
    for (let i = 0; i < 500; i++) g.invalid("evil", 10);
    expect([g.delivery(10), g.delivery(11), g.delivery(12), g.delivery(13)]).toEqual([true, true, true, false]);
    expect(g.delivery(2000)).toBe(true);
  });
  it("memory is bounded: the oldest client is dropped first", () => {
    const g = createCitoGate({ invalidPerClient: 1, maxClients: 2, windowMs: 1000 });
    g.invalid("a", 0); g.invalid("b", 0); g.invalid("c", 0);
    expect([g.refused("a", 1), g.refused("b", 1), g.refused("c", 1)]).toEqual([false, true, true]);
  });
  it("the client key is the edge's connecting IP, never a caller header", () => {
    expect(citoClientKey(new Headers({ "cf-connecting-ip": " 1.2.3.4 " }))).toBe("1.2.3.4");
    expect(citoClientKey(new Headers({ "x-forwarded-for": "9.9.9.9" }))).toBe("sem-ip");
  });
});
