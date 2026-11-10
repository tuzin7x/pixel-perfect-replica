import { Flag } from "lucide-react";
import { RED_FLAG_LABELS, type RedFlagCheck, type RedFlagsReport } from "@/lib/engine/red-flags";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FactSource } from "@/components/fact-source";

/** Discreet red-flag chip for cards and rows. Display only: never changes the
 * pick. ONE chip (first label + "+N" more, a flag count, never a model/market
 * number) in the warning tone, so red stays reserved for "Sem valor" on the card;
 * screen readers and the hover title get every flag, and the match page keeps the
 * full list with source/date (`RedFlagsDetail`). Designer review 2026-11-09. */
export function RedFlagChips({ flags, className }: { flags: { id: string; label: string; long: string }[]; className?: string }) {
  if (!flags.length) return null;
  const [first, ...rest] = flags;
  return (
    <div className={cn("flex min-w-0", className)} data-red-flags={flags.length}>
      <span title={flags.map((f) => f.long).join("\n")}
        className="inline-flex max-w-full items-center gap-1 rounded border border-warning/35 bg-warning/10 px-1.5 py-px text-[10px] font-medium text-warning">
        <Flag className="size-2.5 shrink-0" aria-hidden="true" />
        <span className="truncate" aria-hidden="true">{first!.label}</span>
        {rest.length > 0 && <span className="shrink-0 font-semibold" aria-hidden="true">+{rest.length}</span>}
        <span className="sr-only">
          {(flags.length === 1 ? "Bandeira vermelha (só alerta, não muda o palpite): "
            : flags.length + " bandeiras vermelhas (só alerta, não mudam o palpite): ") + flags.map((f) => f.label).join("; ") + "."}
        </span>
      </span>
    </div>
  );
}

const STATE = { flag: "Alerta", ok: "ok", unknown: "não encontrado" } as const;
/** A check without an observation of its own (not found, or frozen before the read
 * date was recorded) shows the report's as-of time, so no line lacks a date. */
function CheckLine({ c, tz, asOf }: { c: RedFlagCheck; tz: string; asOf: string }) {
  return (
    <li data-fact={"red_flag:" + c.id} className="flex gap-1.5 text-[11px] leading-4">
      <span className={cn("mt-px shrink-0 font-semibold", c.state === "flag" ? "text-destructive" : c.state === "ok" ? "text-success" : "text-muted-foreground")}>
        {c.state === "flag" ? "⚑" : c.state === "ok" ? "✓" : "?"}<span className="sr-only"> {STATE[c.state]}</span>
      </span>
      <span className="min-w-0">
        <span className="font-medium">{RED_FLAG_LABELS[c.id]}:</span>{" "}
        <span className="text-muted-foreground">{c.detail}</span>
        <FactSource source={c.source} date={c.observedAt ? formatDateTime(c.observedAt, tz) : "dados até " + formatDateTime(asOf, tz)} />
      </span>
    </li>
  );
}

/** Match page: every check with its source and date ("não encontrado" when missing). */
export function RedFlagsDetail({ report, team1Name, team2Name, tz }: { report: RedFlagsReport; team1Name: string; team2Name: string; tz: string }) {
  return (
    <div className="rounded-md border border-destructive/25 bg-destructive/5 p-3">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold">
        <Flag className="size-3.5 text-destructive" aria-hidden="true" />
        Bandeiras vermelhas: {report.count ? report.count + (report.count === 1 ? " alerta" : " alertas") : "nenhuma"}
      </h4>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {[{ n: team1Name, t: report.team1 }, { n: team2Name, t: report.team2 }].map(({ n, t }) => (
          <div key={t.teamId} className="min-w-0">
            <p className="mb-1 truncate text-[11px] font-semibold">{n}</p>
            <ul className="space-y-1">{t.checks.map((c) => <CheckLine key={c.id} c={c} tz={tz} asOf={report.asOf} />)}</ul>
          </div>
        ))}
      </div>
      <ul className="mt-2 space-y-1">{report.match.map((c) => <CheckLine key={c.id} c={c} tz={tz} asOf={report.asOf} />)}</ul>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Calculadas com dados até {formatDateTime(report.asOf, tz)}. Só alerta: não mudam o palpite, o filtro nem os limiares.
      </p>
    </div>
  );
}
