/** Presence (pure): online if the last heartbeat is within ONLINE_WINDOW_MS. */
export const PRESENCE_PING_MS = 60_000;
export const ONLINE_WINDOW_MS = 3 * 60_000;

export function isOnline(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  const t = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
  return Number.isFinite(t) && now - t <= ONLINE_WINDOW_MS && t <= now + 60_000;
}

/** "agora", "há 5 min", "há 2 h", "há 3 dias", or null when never seen. */
export function lastSeenLabel(lastSeenAt: string | null | undefined, now = Date.now()): string | null {
  const t = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "há 1 dia" : `há ${d} dias`;
}
