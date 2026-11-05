import { describe, it, expect } from "vitest";
import { newsAlerts } from "./news-alerts";
describe("newsAlerts", () => {
  it("classifies, attributes the team and keeps the source", () => {
    const a = newsAlerts([
      { title: "FURIA to use stand-in for IEM match", url: "https://x/1" },
      { title: "NAVI signs new coach", description: "Natus Vincere appoints", url: "https://x/2" },
      { title: "ESIC opens investigation into betting violations", url: "https://x/3" },
      { title: "Weekly recap", url: "https://x/4" },
    ], "FURIA", "Natus Vincere");
    expect(a.map(x => [x.kind, x.team, x.risk])).toEqual([["lineup", "FURIA", true], ["roster", "Natus Vincere", false], ["integrity", null, true]]);
  });
});
