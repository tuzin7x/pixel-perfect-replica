/** Datas são armazenadas em UTC e exibidas no fuso do usuário. */
export const DEFAULT_TZ = "America/Sao_Paulo";

// Intl formatters are expensive to build; reuse one per time zone.
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
export function formatDateTime(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  let f = dateTimeFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("pt-BR", {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    dateTimeFormatters.set(tz, f);
  }
  return f.format(new Date(iso));
}

/** "dd/mm" of an instant in the user's zone; a bare "AAAA-MM-DD" date is shown as
 * "dd/mm/aaaa" without zone conversion (it is a calendar date, not an instant). */
export function formatDay(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (d) return `${d[3]}/${d[2]}/${d[1]}`;
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(t);
}

export function formatPct(p: number | null | undefined, digits = 1): string {
  if (p == null || Number.isNaN(p)) return "—";
  return `${(p * 100).toFixed(digits).replace(".", ",")}%`;
}

/** Chave de dia (AAAA-MM-DD) no fuso informado, para agrupar "hoje". */
export function dayKey(iso: string | Date, tz: string = DEFAULT_TZ): string {
  // Locale output can vary between browsers/Workers (YYYY-MM-DD vs M/D/YYYY).
  // The SQL claim_day column always uses ISO dates; assemble from parts.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(typeof iso === "string" ? new Date(iso) : iso);
  const field = (kind: string) => parts.find(p => p.type === kind)?.value ?? "";
  return `${field("year")}-${field("month")}-${field("day")}`;
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();
/** Short kickoff label for compact lists: "HH:MM" today, "amanhã HH:MM" tomorrow,
 * otherwise "dd/mm HH:MM" (days compared in the user's zone, never UTC). */
export function formatKickoffShort(iso: string | null | undefined, nowMs: number, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "—";
  let f = timeFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    timeFormatters.set(tz, f);
  }
  const time = f.format(t);
  const day = dayKey(t, tz);
  const today = dayKey(new Date(nowMs), tz);
  if (day === today) return time;
  // Next calendar day of `today` (date arithmetic in UTC on the key, so DST never skips a day).
  const tomorrow = new Date(Date.parse(today + "T12:00:00Z") + 24 * 3600_000).toISOString().slice(0, 10);
  if (day === tomorrow) return "amanhã " + time;
  return day.slice(8, 10) + "/" + day.slice(5, 7) + " " + time;
}
