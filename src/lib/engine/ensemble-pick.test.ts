import { describe, expect, it } from "vitest";
import { ensemblePickView } from "./ensemble-pick";

describe("ensemble pick", () => {
  it("picks only at >= 65% and never when models conflict", () => {
    expect(ensemblePickView(0.7, "A", "B")).toMatchObject({ name: "A", percent: 70 });
    expect(ensemblePickView(0.3, "A", "B")).toMatchObject({ name: "B", side: "team2" });
    expect(ensemblePickView(0.62, "A", "B")).toBeNull();
    expect(ensemblePickView(0.8, "A", "B", true)).toBeNull();
    expect(ensemblePickView(null, "A", "B")).toBeNull();
  });
});
