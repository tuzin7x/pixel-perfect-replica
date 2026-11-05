import { describe, it, expect } from "vitest";
import { canonicalTeamNames } from "./liquipedia-aliases";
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
