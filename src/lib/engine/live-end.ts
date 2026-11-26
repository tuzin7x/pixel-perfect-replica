/**
 * Has a live series already ended? (owner 2026-11-26: "mesmo o jogo que acabou tá aparecendo na tela, resolva isso").
 * Ended when the live source says so, or when one side already has the maps needed by the format (BO1 1, BO3 2, BO5 3),
 * even if the official feed has not closed the fixture yet. Pure; display only.
 */
export function mapsToWin(format: string | null | undefined): number | null {
  const m = /bo\s*(\d+)/i.exec(String(format ?? ""));
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n / 2) + 1 : null;
}

export function liveSeriesEnded(format: string | null | undefined, series: readonly [number, number] | null | undefined, sourceFinished = false): boolean {
  if (sourceFinished) return true;
  const need = mapsToWin(format);
  return !!series && need !== null && Math.max(series[0], series[1]) >= need;
}
