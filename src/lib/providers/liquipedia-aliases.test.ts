import { describe, it, expect } from "vitest";
import { canonicalTeamNames, canonicalFromMainspace } from "./liquipedia-aliases";
describe("canonicalTeamNames", () => {
  it("follows redirects, keeps canonical pages, skips missing", () => {
    const payload = { query: {
      normalized: [{ from: "Template:TeamShort/nip", to: "Template:TeamShort/Nip" }],
      redirects: [{ from: "Template:TeamShort/fnc", to: "Template:TeamShort/fnatic" }, { from: "Template:TeamShort/Nip", to: "Template:TeamShort/ninjas in pyjamas" }],
      pages: [{ title: "Template:TeamShort/fnatic" }, { title: "Template:TeamShort/ninjas in pyjamas" }, { title: "Template:TeamShort/mouz" }, { title: "Template:TeamShort/zzz", missing: true }] } };
    const m = canonicalTeamNames(payload, ["fnc", "nip", "mouz", "zzz"]);
    expect([...m]).toEqual([["fnc", "fnatic"], ["nip", "ninjas in pyjamas"], ["mouz", "mouz"]]);
  });
});

describe("canonicalFromMainspace", () => {
  it("accepts only redirects to non-disambiguation main pages", () => {
    const payload = { query: {
      redirects: [{ from: "GL", to: "GamerLegion" }, { from: "EF", to: "Eternal Fire" }, { from: "XX", to: "XX (disambiguation)" }],
      pages: [{ title: "GamerLegion", ns: 0 }, { title: "Eternal Fire", ns: 0 }, { title: "XX (disambiguation)", ns: 0, pageprops: { disambiguation: "" } }, { title: "BBL", ns: 0 }] } };
    expect([...canonicalFromMainspace(payload, ["gl", "ef", "xx", "bbl"])]).toEqual([["gl", "gamerlegion"], ["ef", "eternal fire"]]);
  });
});
