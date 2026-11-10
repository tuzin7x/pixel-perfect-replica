/**
 * Progressive rendering of a long list (performance v2, 2026-11-10).
 *
 * The first render (also the server-rendered first paint) draws only the rows of the first
 * screen; the rest is added a few rows at a time, each step a transition scheduled after the
 * browser had a turn, so no single render or commit of the whole list blocks the phone. The
 * list's counts, order and content never depend on the budget: it only says how many of the
 * already-ordered rows exist in the page right now.
 */
import { startTransition, useEffect, useState } from "react";

/** Rows drawn with the first screen. */
export const FIRST_ROWS = 8;
/** Rows added per step afterwards. */
export const ROW_STEP = 12;

/** Pure: the budget after one more step; it never passes `total` and never shrinks. */
export function nextRowBudget(budget: number, total: number, step: number = ROW_STEP): number {
  if (budget >= total) return budget;
  return Math.min(total, budget + Math.max(1, step));
}

/**
 * How many rows of a list of `total` to render now: `first`, then `step` more per turn. With
 * `progressive` false (decided once, when the list mounts) the whole list is rendered at once.
 */
export function useProgressiveRows(total: number, progressive: boolean = true, first: number = FIRST_ROWS, step: number = ROW_STEP): number {
  const [budget, setBudget] = useState(() => (progressive ? first : Number.POSITIVE_INFINITY));
  useEffect(() => {
    if (budget >= total) return;
    const id = setTimeout(() => startTransition(() => setBudget((b) => nextRowBudget(b, total, step))), 0);
    return () => clearTimeout(id);
  }, [budget, total, step]);
  return budget;
}
