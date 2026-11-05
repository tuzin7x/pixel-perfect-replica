import { describe, it, expect } from "vitest";
import { strongPickNotice } from "./strong-pick-notifications.server";
describe("strongPickNotice", () => {
  it("builds a deduped, internal-link notice", () => {
    const n = strongPickNotice({ kind: "elite", matchId: "abc", team: "FURIA", opponent: "MOUZ", percent: 74.5 });
    expect(n).toMatchObject({ kind: "system", title: "⚡⚡ Elite: FURIA 74,5%", link: "/partidas/abc", dedupe_key: "strong:consensus:abc" });
    expect(n.link).toMatch(/^\/[A-Za-z0-9/_?=&.-]*$/);
  });
});
