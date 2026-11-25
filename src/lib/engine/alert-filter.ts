/**
 * Which wallet alerts reach the Fixers bell and Telegram (owner 2026-11-25): only elite wallets, genuinely suspicious
 * wallets (possible insider, marked by the team, repeat offender) and elite candidates. Pure.
 */
export type BellKind = "elite" | "suspeita" | "candidata";
export function bellKind(i: { wallet?: { kind: string; reasons: string[] } | undefined }): BellKind | null {
  const w = i.wallet;
  if (!w) return null;
  if (w.kind === "elite") return "elite";
  const r = new Set(w.reasons ?? []);
  if (r.has("insider") || r.has("marcada") || r.has("reincidente")) return "suspeita";
  if (r.has("candidata_elite")) return "candidata";
  return null;
}
