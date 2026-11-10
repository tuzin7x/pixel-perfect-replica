import { describe, expect, it } from "vitest";
import { hasFastWebgl } from "./arena-emblems";

describe("hasFastWebgl (OWNER 3D emblem only with a hardware renderer)", () => {
  const canvas = (ok: (id: string, attrs?: Record<string, unknown>) => boolean) => () => ({ getContext: (id: string, attrs?: Record<string, unknown>) => (ok(id, attrs) ? {} : null) });
  it("accepts a context granted under failIfMajorPerformanceCaveat", () => {
    expect(hasFastWebgl(canvas((_id, a) => a?.["failIfMajorPerformanceCaveat"] === true))).toBe(true);
    expect(hasFastWebgl(canvas((id, a) => id === "webgl" && a?.["failIfMajorPerformanceCaveat"] === true))).toBe(true);
  });
  it("refuses a software renderer (context only without the caveat flag), no WebGL and a throwing canvas", () => {
    expect(hasFastWebgl(canvas((_id, a) => a?.["failIfMajorPerformanceCaveat"] !== true))).toBe(false);
    expect(hasFastWebgl(canvas(() => false))).toBe(false);
    expect(hasFastWebgl(() => { throw new Error("no canvas"); })).toBe(false);
  });
});
