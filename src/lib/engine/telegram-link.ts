/**
 * Telegram link codes (owner 2026-11-25, "todo mundo que tiver acesso ao bot"): an approved site account opens
 * t.me/<bot>?start=<code>; the code carries the account id, when it was made and a signature, so the bot links that
 * chat to that account without storing codes. Valid 30 min. Pure; the signature function is passed in.
 */
export const LINK_TTL_MS = 30 * 60_000;

export async function makeLinkCode(userId: string, now: number, sign: (msg: string) => Promise<string>): Promise<string> {
  const id = userId.replace(/-/g, "").toLowerCase();
  const ts = Math.floor(now / 1000).toString(36);
  return `${id}_${ts}_${(await sign(`${id}.${ts}`)).slice(0, 16)}`;
}

/** The account id (with dashes) when the code is valid and fresh, else null. */
export async function readLinkCode(code: string, now: number, sign: (msg: string) => Promise<string>): Promise<string | null> {
  const m = /^([0-9a-f]{32})_([0-9a-z]{1,10})_([0-9a-f]{16})$/.exec(code.trim());
  if (!m) return null;
  const [, id, ts, sig] = m as unknown as [string, string, string, string];
  const at = parseInt(ts, 36) * 1000;
  if (!(now - at >= 0 && now - at <= LINK_TTL_MS)) return null;
  if ((await sign(`${id}.${ts}`)).slice(0, 16) !== sig) return null;
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}
