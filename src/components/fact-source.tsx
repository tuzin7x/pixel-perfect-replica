import { cn } from "@/lib/utils";

/**
 * "Fonte · data" line of ONE dossier fact (Analista Esportivo v1, critérios 4-5):
 * every fact shown in the pre-game dossier carries where it came from and when
 * it was read or recorded. The container of the fact gets `data-fact`; this line
 * carries `data-fact-source` / `data-fact-date`, so a render test can count the
 * facts without a source or a date (expected: 0). Display only.
 */
export function FactSource({ source, date, className }: { source: string; date: string; className?: string }) {
  return (
    <span data-fact-source={source} data-fact-date={date}
      className={cn("block text-[10px] leading-4 text-muted-foreground/80", className)}>
      {source} · {date}
    </span>
  );
}
