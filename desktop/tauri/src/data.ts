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
  return [str(item.team1 ?? item.team1_name ?? obj(item.a).name), str(item.team2 ?? item.team2_name ?? obj(item.b).name)];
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
