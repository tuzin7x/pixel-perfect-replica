/** Datas são armazenadas em UTC e exibidas no fuso do usuário. */
export const DEFAULT_TZ = "America/Sao_Paulo";

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** True for a bare calendar date "AAAA-MM-DD" (no time, no zone), e.g. the Valve VRS
 * edition `published_on`. It is a civil date, not an instant: converting it to a zone
 * west of UTC moved it to the previous day (02/11 shown as 01/11, Analista Esportivo v1). */
export function isCivilDate(s: string | null | undefined): s is string {
  return typeof s === "string" && CIVIL_DATE.test(s);
}

// Intl formatters are expensive to build; reuse one per time zone.
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();
const civilShort = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", day: "2-digit", month: "short" });
/** An instant in the user's zone ("02 de nov., 14:00"); a bare "AAAA-MM-DD" date is a
 * civil date, shown without time and without zone conversion ("02 de nov."). */
export function formatDateTime(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  if (isCivilDate(iso)) return civilShort.format(new Date(iso + "T12:00:00Z"));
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
/** `Intl.DateTimeFormat` is expensive to build: `dayKey` runs for every row of every list and
 * built a new one per call (~190 ms of main-thread time on the Painel of a slow phone,
 * performance v1, 2026-11-10). One formatter per (kind, zone). */
const FORMATTERS = new Map<string, Intl.DateTimeFormat>();
function cachedFormat(kind: string, tz: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  const key = kind + "|" + tz;
  let f = FORMATTERS.get(key);
  if (!f) { f = make(); FORMATTERS.set(key, f); }
  return f;
}

export function formatDay(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  const d = CIVIL_DATE.exec(iso);
  if (d) return `${d[3]}/${d[2]}/${d[1]}`;
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "—";
  return cachedFormat("day", tz, () => new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" })).format(t);
}

/** "dd/mm/aaaa": a bare "AAAA-MM-DD" date stays the same civil date (never shifted by a
 * zone); an instant becomes its calendar day in the user's zone. "—" when missing. */
export function formatDate(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return "—";
  const d = CIVIL_DATE.exec(iso);
  if (d) return `${d[3]}/${d[2]}/${d[1]}`;
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return "—";
  return cachedFormat("date", tz, () => new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" })).format(t);
}

export function formatPct(p: number | null | undefined, digits = 1): string {
  if (p == null || Number.isNaN(p)) return "—";
  return `${(p * 100).toFixed(digits).replace(".", ",")}%`;
}

/** Chave de dia (AAAA-MM-DD) no fuso informado, para agrupar "hoje". */
/** "15:00" of an instant in a time zone: the kickoff time of the match rows, with one cached
 * formatter per zone (each row built its own on every render; performance v2, 2026-11-10). */
export function formatClockTime(iso: string, tz: string = DEFAULT_TZ): string {
  return cachedFormat("clock", tz, () => new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  })).format(new Date(iso));
}
/** "15:00:07" of an instant in a time zone (live sports updates; one cached formatter per zone). */
export function formatClockSeconds(iso: string, tz: string = DEFAULT_TZ): string {
  return cachedFormat("clock_s", tz, () => new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: tz,
  })).format(new Date(iso));
}

export function dayKey(iso: string | Date, tz: string = DEFAULT_TZ): string {
  // A bare civil date is already its own day key (converting it shifted it one day back).
  if (typeof iso === "string" && isCivilDate(iso)) return iso;
  // Locale output can vary between browsers/Workers (YYYY-MM-DD vs M/D/YYYY).
  // The SQL claim_day column always uses ISO dates; assemble from parts.
  const parts = cachedFormat("dayKey", tz, () => new Intl.DateTimeFormat("en-US", {
    timeZone: tz, calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  })).formatToParts(typeof iso === "string" ? new Date(iso) : iso);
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
