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
