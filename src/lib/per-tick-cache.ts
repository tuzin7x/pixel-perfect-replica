/**
 * Memo of a PURE `(row, now) -> value` rule for as long as `now` stays the same
 * (performance v2, 2026-11-10).
 *
 * The Painel classifies every fixture (visible? which section?) with the schedule-board rules
 * at the board's 15-s tick, but re-renders far more often (every answer, the odds stream once
 * per second) and asked the same question about the same fixture two or three times per render.
 * With this, a fixture is classified once per tick. The rule itself is untouched: the value
 * returned is exactly `rule(row, now)`. Rows are compared by identity and held weakly; the
 * query cache replaces a row's object whenever any of its fields changes, so a changed fixture
 * is always classified again.
 */
export function perTickCache<Row extends object, Value>(rule: (row: Row, now: number) => Value): (row: Row, now: number) => Value {
  let at = Number.NaN;
  let seen = new WeakMap<Row, { value: Value }>();
  return (row, now) => {
    if (now !== at) { at = now; seen = new WeakMap(); }
    const hit = seen.get(row);
    if (hit) return hit.value;
    const value = rule(row, now);
    seen.set(row, { value });
    return value;
  };
}
