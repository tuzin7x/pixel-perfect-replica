import { describe, expect, it } from "vitest";
import { fetchAllRows } from "./db-pages.server";

describe("fetchAllRows", () => {
  it("reads past the 1 000-row page until the last page", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    const calls: number[] = [];
    const r = await fetchAllRows((from, to) => { calls.push(from); return Promise.resolve({ data: rows.slice(from, to + 1), error: null }); });
    expect(r.data).toHaveLength(2500);
    expect(calls).toEqual([0, 1000, 2000]);
    expect(r.truncated).toBe(false);
  });
  it("stops on an error and says so; the ceiling only stops a runaway source", async () => {
    const err = await fetchAllRows(() => Promise.resolve({ data: null, error: { message: "x" } }));
    expect(err.error?.message).toBe("x");
    const endless = await fetchAllRows((from) => Promise.resolve({ data: Array(1000).fill(from), error: null }), 3000);
    expect(endless.truncated).toBe(true);
    expect(endless.data).toHaveLength(3000);
  });
});
