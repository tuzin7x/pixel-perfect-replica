/**
 * Waits for `work` at most `ms` and never rejects: for loader reads the first render would like
 * to have but must not wait long for, nor fail on.
 */
export function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => { clearTimeout(timer); resolve(); };
    work.then(done, done);
  });
}
