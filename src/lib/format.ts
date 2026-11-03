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

export function formatPct(p: number | null | undefined, digits = 1): string {
  if (p == null || Number.isNaN(p)) return "—";
  return `${(p * 100).toFixed(digits).replace(".", ",")}%`;
}

/** Chave de dia (AAAA-MM-DD) no fuso informado, para agrupar "hoje". */
export function dayKey(iso: string | Date, tz: string = DEFAULT_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    typeof iso === "string" ? new Date(iso) : iso,
  );
}
