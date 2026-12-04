export type Row = Record<string, unknown>;
export type Snapshot = Record<string, Row[]>;
export const backend = 'https://7x.70-34-199-35.sslip.io';

export function obj(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}

export function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.map(obj) : [];
}

export function str(value: unknown, fallback = '—') {
  return typeof value === 'string' && value.length ? value : fallback;
}

export function number(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function odds(value: unknown) {
  const result = number(value);
  return result !== null && result > 1 ? result.toFixed(2) : '—';
}

export function logo(value: unknown) {
  return typeof value === 'string' && /^[a-z0-9_-]+\.(webp|png|jpe?g|svg)$/i.test(value)
    ? backend + '/windows/team-logo/' + encodeURIComponent(value) : undefined;
}

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
export function time(value: unknown) {
  const date = new Date(str(value, ''));
  return Number.isFinite(date.getTime()) ? clock.format(date) : '—';
}

export function pair(item: Row): [string, string] {
  return [str(item.team1 ?? item.team1_name ?? item.teamA ?? obj(item.a).name), str(item.team2 ?? item.team2_name ?? item.teamB ?? obj(item.b).name)];
}

export const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' });
export const mode = (value: unknown) => ({ pre_match: 'Pré-match', live: 'Ao vivo', fix: 'Fix' })[str(value) as 'pre_match'] ?? '—';

export function series(input: Row[]) {
  let balance = 0;
  const bySecond = new Map<number, number>();
  const closed = input.flatMap(row => {
    const second = Math.floor(new Date(str(row.closed_at, '')).getTime() / 1000);
    const profit = number(row.profit);
    return Number.isFinite(second) && profit !== null && ['win', 'loss', 'sell'].includes(str(row.state))
      ? [{ second, profit }] : [];
  }).sort((a, b) => a.second - b.second);
  if (closed.length) bySecond.set(closed[0].second - 1, 0);
  for (const point of closed) {
    balance += point.profit;
    bySecond.set(point.second, balance);
  }
  return [...bySecond].map(([time, value]) => ({ time, value }));
}

export function winRate(input: Row[]) {
  const wins = input.filter(row => row.state === 'win').length;
  const total = wins + input.filter(row => row.state === 'loss').length;
  return { wins, total, rate: total ? wins / total : null };
}

const timestamp = (value: unknown) => Date.parse(str(value, '')) || 0;

export function mergeFrame(current: Row, patch: Row) {
  if (patch.id !== current.id || current.status === 'finished') return current;
  const next = { ...patch };
  const olderMap = timestamp(patch.map_seen_at) > 0 && timestamp(patch.map_seen_at) < timestamp(current.map_seen_at);
  const olderFrame = timestamp(patch.captured_at) > 0 && timestamp(patch.captured_at) < timestamp(current.captured_at);
  const sameMap = patch.map_name === current.map_name;
  const priorScore = (number(current.round1) ?? 0) + (number(current.round2) ?? 0);
  const nextScore = (number(patch.round1) ?? 0) + (number(patch.round2) ?? 0);
  if (olderMap || olderFrame || sameMap && nextScore < priorScore) {
    for (const field of ['map_name','current_round','round1','round2','map_seen_at','captured_at','round_clock','round_clock_at','bomb_planted','bomb_detail','players','players_at']) delete next[field];
  }
  if (timestamp(patch.players_at) > 0 && timestamp(patch.players_at) < timestamp(current.players_at)) {
    delete next.players;
    delete next.players_at;
  }
  return { ...current, ...next };
}

export function mergeBoard(previous: Row[], fresh: Row[]) {
  return fresh.map(row => {
    const newer = previous.find(item => item.id === row.id);
    if (!newer || timestamp(newer.captured_at) <= timestamp(row.captured_at)) return row;
    const telemetry = Object.fromEntries(['id','map_name','current_round','round1','round2','map_seen_at','captured_at','round_clock','round_clock_at',
      'bomb_planted','bomb_detail','players','players_at'].filter(field => field in newer).map(field => [field,newer[field]]));
    return mergeFrame(row, telemetry);
  });
}

export function verifiedIds(data: Snapshot) {
  return new Set([...(data.live ?? []),...(data.markets ?? [])].map(row => str(row.id ?? row.match_id, '')).filter(Boolean));
}
