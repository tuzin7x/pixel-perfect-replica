/**
 * Progressive rendering of the Painel's schedule (performance v2, 2026-11-10): the first screen
 * (and the server-rendered first paint) draws a few rows, the rest follows a few rows per turn,
 * so neither the render nor the commit of the whole list is one long task on a phone.
 */
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_ROWS, ROW_STEP, nextRowBudget, useProgressiveRows } from "./progressive-rows";

describe("nextRowBudget", () => {
  it("adds one step, never passes the total, never shrinks", () => {
    expect(nextRowBudget(8, 60)).toBe(8 + ROW_STEP);
    expect(nextRowBudget(56, 60)).toBe(60);
    expect(nextRowBudget(60, 60)).toBe(60);
    // the list got shorter (a filter): the budget stays, it only bounds what is rendered
    expect(nextRowBudget(60, 5)).toBe(60);
    // a zero or negative step still advances
    expect(nextRowBudget(8, 60, 0)).toBe(9);
  });
});

function List({ total, seen, progressive }: { total: number; seen: number[]; progressive?: boolean }) {
  const budget = useProgressiveRows(total, progressive);
  seen.push(budget);
  return <ul>{Array.from({ length: Math.min(total, budget) }, (_, i) => <li key={i}>{i}</li>)}</ul>;
}

describe("useProgressiveRows", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("draws the first screen at once and the rest a step at a time, each after a turn of the browser", () => {
    const seen: number[] = [];
    const { container } = render(<List total={60} seen={seen} />);
    // first commit: only the rows of the first screen, exactly what the server sends
    expect(container.querySelectorAll("li")).toHaveLength(FIRST_ROWS);
    // nothing more until the browser had a turn
    act(() => { vi.advanceTimersByTime(0); });
    expect(container.querySelectorAll("li")).toHaveLength(FIRST_ROWS + ROW_STEP);
    for (let i = 0; i < 10; i++) act(() => { vi.advanceTimersByTime(0); });
    expect(container.querySelectorAll("li")).toHaveLength(60);
    // never a jump of more than one step, never past the total
    const distinct = [...new Set(seen)];
    for (let i = 1; i < distinct.length; i++) expect(distinct[i]! - distinct[i - 1]!).toBeLessThanOrEqual(ROW_STEP);
    expect(Math.max(...seen)).toBe(60);
  });

  it("a short list is drawn whole and schedules nothing", () => {
    const seen: number[] = [];
    const { container } = render(<List total={5} seen={seen} />);
    expect(container.querySelectorAll("li")).toHaveLength(5);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("not progressive (a client navigation): the whole list at once, so the scroll position is restored over all of it", () => {
    const seen: number[] = [];
    const { container, rerender } = render(<List total={60} seen={seen} progressive={false} />);
    expect(container.querySelectorAll("li")).toHaveLength(60);
    expect(vi.getTimerCount()).toBe(0);
    rerender(<List total={240} seen={seen} progressive={false} />);
    expect(container.querySelectorAll("li")).toHaveLength(240);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps going when the list grows later (show all, a filter removed)", () => {
    const seen: number[] = [];
    const { container, rerender } = render(<List total={10} seen={seen} />);
    for (let i = 0; i < 3; i++) act(() => { vi.advanceTimersByTime(0); });
    expect(container.querySelectorAll("li")).toHaveLength(10);
    rerender(<List total={40} seen={seen} />);
    expect(container.querySelectorAll("li")).toHaveLength(10);
    for (let i = 0; i < 6; i++) act(() => { vi.advanceTimersByTime(0); });
    expect(container.querySelectorAll("li")).toHaveLength(40);
  });
});
