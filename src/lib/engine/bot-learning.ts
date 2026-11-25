/**
 * What the bot learns from its wins and losses (owner 2026-11-25, "coloca o bot pra aprender com as derrotas e vitórias,
 * pra não errar nas próximas"). Rule `aprendizado-v1`, fixed before it ever blocked anything: every settled pick is
 * grouped by odd range, moment (before / live), tier, elite wallet present and new account present; a group is BLOCKED
 * when it has 12+ results and even the optimistic hit rate (Wilson upper bound, 90%) stays 2 points below the chance
 * the market gave (average entry price): there, entering has been losing money beyond chance. A blocked group still
 * records its would-be picks as "observado" (outside the ROI), so it keeps learning and unblocks by the same rule once
 * the results improve. Pure.
 */
export const LEARNING = { version: "aprendizado-v1", minN: 12, z: 1.645, marginPp: 2 } as const;

export interface LearnRow {
  price: number; won: boolean | null; stakeUsd: number; feeUsd: number;
  stage: string; tier: string | null; elite: boolean | null; nova: boolean | null;
}
export interface LearnGroup { key: string; label: string; n: number; won: number; implied: number; hit: number; roi: number; upper: number; blocked: boolean }

export function oddBucket(price: number): string {
  const o = 1 / price;
  return o < 1.6 ? "odd 1,30–1,59" : o < 2 ? "odd 1,60–1,99" : o < 3 ? "odd 2,00–2,99" : "odd 3,00+";
}
const tierLabel = (t: string | null) => { const x = (t ?? "").toLowerCase(); return x === "s" || x === "a" ? "Tier S/1" : x === "b" ? "Tier 2" : x === "c" ? "Tier 3" : "Tier 4"; };

/** The groups a pick belongs to (keys stable across versions of the page). */
export function groupsOf(r: Pick<LearnRow, "price" | "stage" | "tier" | "elite" | "nova">): { key: string; label: string }[] {
  const g = [
    { key: `odd:${oddBucket(r.price)}`, label: oddBucket(r.price) },
    { key: `stage:${r.stage === "live" ? "live" : "pre"}`, label: r.stage === "live" ? "entrada ao vivo" : "entrada antes do jogo" },
    { key: `tier:${tierLabel(r.tier)}`, label: tierLabel(r.tier) },
  ];
  if (r.elite !== null) g.push({ key: `elite:${r.elite ? 1 : 0}`, label: r.elite ? "com carteira elite" : "sem carteira elite" });
  if (r.nova !== null) g.push({ key: `nova:${r.nova ? 1 : 0}`, label: r.nova ? "com conta nova" : "sem conta nova" });
  return g;
}

export function wilsonUpper(won: number, n: number, z: number = LEARNING.z): number {
  if (!n) return 1;
  const p = won / n, d = 1 + (z * z) / n;
  return Math.min(1, (p + (z * z) / (2 * n) + z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d);
}

export function learn(rows: LearnRow[]): LearnGroup[] {
  const by = new Map<string, { label: string; rows: LearnRow[] }>();
  for (const r of rows) {
    if (r.won === null) continue;
    for (const g of groupsOf(r)) { const cur = by.get(g.key) ?? { label: g.label, rows: [] }; cur.rows.push(r); by.set(g.key, cur); }
  }
  return [...by].map(([key, { label, rows: rs }]) => {
    const n = rs.length, won = rs.filter((r) => r.won).length;
    const implied = rs.reduce((s, r) => s + r.price, 0) / n;
    const staked = rs.reduce((s, r) => s + r.stakeUsd, 0);
    const profit = rs.reduce((s, r) => s + (r.won ? r.stakeUsd / r.price - r.stakeUsd - r.feeUsd : -r.stakeUsd - r.feeUsd), 0);
    const upper = wilsonUpper(won, n);
    return { key, label, n, won, implied, hit: won / n, roi: staked ? profit / staked : 0, upper,
      blocked: n >= LEARNING.minN && upper * 100 < implied * 100 - LEARNING.marginPp };
  }).sort((a, b) => Number(b.blocked) - Number(a.blocked) || a.roi - b.roi);
}

/** Groups of a candidate pick that the learning blocked (empty = the bot enters). */
export function blockedFor(groups: LearnGroup[], r: Pick<LearnRow, "price" | "stage" | "tier" | "elite" | "nova">): LearnGroup[] {
  const keys = new Set(groupsOf(r).map((g) => g.key));
  return groups.filter((g) => g.blocked && keys.has(g.key));
}

/** One plain line about a group, for the page and the result message. */
export function groupLine(g: LearnGroup): string {
  const roi = `${g.roi >= 0 ? "+" : "−"}${Math.abs(Math.round(g.roi * 100))}%`;
  return `${g.label}: ${g.won}/${g.n} acertos (mercado dava ${Math.round(g.implied * 100)}%) · ROI ${roi}${g.blocked ? " · BLOQUEADO" : g.n < LEARNING.minN ? ` · aprendendo (${g.n}/${LEARNING.minN})` : ""}`;
}
