import { describe, expect, it } from "vitest";
import { normalizePagePath } from "./page-views";

describe("page view paths", () => {
  it("replaces ids, addresses and numbers and drops the query string", () => {
    expect(normalizePagePath("/partidas/49cdf957-1af5-45b3-bd3b-0ac05dfff2a8")).toBe("/partidas/:id");
    expect(normalizePagePath("/pro-terminal/wallets/0xAbCdEf0123456789abcdef0123456789ABCDEF01")).toBe("/pro-terminal/wallets/:id");
    expect(normalizePagePath("/pro-terminal/jogos?tab=x#y")).toBe("/pro-terminal/jogos");
    expect(normalizePagePath("/inicio/")).toBe("/inicio");
    expect(normalizePagePath("/")).toBe("/");
  });
  it("refuses anything that is not a plain path", () => {
    expect(normalizePagePath("/a b")).toBeNull();
    expect(normalizePagePath("/" + "x".repeat(200))).toBeNull();
  });
});
