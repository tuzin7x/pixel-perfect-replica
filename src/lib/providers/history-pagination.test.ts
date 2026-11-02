import { describe, expect, it } from "vitest";
import { nextHistoricalPage } from "./history-pagination";

describe("PandaScore historical cursor", () => {
  it("starts at the first page without a valid previous checkpoint", () => {
    expect(nextHistoricalPage(null)).toBe(1);
    expect(nextHistoricalPage({ details: {} })).toBe(1);
    expect(nextHistoricalPage({ details: { historyPage: "10" } })).toBe(1);
  });

  it("walks the history forward rather than repeating the same 12 pages", () => {
    expect(nextHistoricalPage({ details: { historyPage: 1, historyExhausted: false } })).toBe(2);
    expect(nextHistoricalPage({ details: { historyPage: 12, historyExhausted: false } })).toBe(13);
    expect(nextHistoricalPage({ details: { historyPage: 93, historyExhausted: false } })).toBe(94);
  });

  it("restarts after the final page and rejects broken cursors", () => {
    expect(nextHistoricalPage({ details: { historyPage: 19, historyExhausted: true } })).toBe(1);
    expect(nextHistoricalPage({ details: { historyPage: -1 } })).toBe(1);
    expect(nextHistoricalPage({ details: { historyPage: 1000 } })).toBe(1);
  });
});
