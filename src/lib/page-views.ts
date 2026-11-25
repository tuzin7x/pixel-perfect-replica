/**
 * Page-use count (owner 2026-11-25, "o site tem muita coisa que os usuários nem usam"): which pages are really opened,
 * so what nobody uses leaves the menu on data, not guesswork. Pure path normalisation, shared by browser and server.
 */
const ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|0x[0-9a-fA-F]{40}|\d+)$/;

/** "/partidas/<uuid>" → "/partidas/:id"; ids, wallet addresses and numbers become ":id"; never a query string. */
export function normalizePagePath(pathname: string): string | null {
  const clean = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
  const out = clean.split("/").map((s, i) => (i > 0 && ID.test(s) ? ":id" : s)).join("/") || "/";
  return out.length <= 120 && /^\/[A-Za-z0-9/:._-]*$/.test(out) ? out : null;
}
