/**
 * What reaches the Fixers bell and Telegram (owner 2026-11-25, "só carteira elite ou partidas suspeitas"): an elite
 * wallet (the hand-picked list) entering a match, or a match whose fix index reached "Suspeita alta" (`fix:` alerts).
 * Suspicious wallets and elite candidates stay in the match pages and Fixers › Alertas, not here. Pure.
 */
export type BellKind = "elite" | "partida";
export function bellKind(i: { key?: string; wallet?: { kind: string; reasons: string[] } | undefined }): BellKind | null {
  if (i.wallet?.kind === "elite") return "elite";
  if (!i.wallet && typeof i.key === "string" && i.key.startsWith("fix:")) return "partida";
  return null;
}
