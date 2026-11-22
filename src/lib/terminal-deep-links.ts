/** Small, bounded, URL-safe references to recorded Terminal investigations. */
export type TerminalDeepLink =
  | { kind: "alert"; id: string }
  | { kind: "trade"; id: string }
  | { kind: "movement"; id: string };
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const terminalMovementHash = (id: string) => `movement-${encodeURIComponent(id)}`;

export function parseTerminalDeepLink(rawHash: string): TerminalDeepLink | null {
  if (typeof rawHash !== "string") return null;
  const hash = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  for (const kind of ["alert", "trade"] as const) {
    if (hash.startsWith(`${kind}-`)) {
      const id = hash.slice(kind.length + 1);
      return UUID.test(id) ? { kind, id: id.toLowerCase() } : null;
    }
  }
  if (!hash.startsWith("movement-")) return null;
  const encoded = hash.slice("movement-".length);
  if (!encoded || encoded.length > 4096) return null;
  try {
    const id = decodeURIComponent(encoded);
    if (!id || id.length > 2048) return null;
    return { kind: "movement", id };
  } catch {
    return null;
  }
}
