import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Info } from "lucide-react";
import { usePublicBotStats } from "@/components/landing/showcase";
import { getMarketReality } from "@/lib/market-reality.functions";
import { populationNote } from "@/lib/population-note";
import { cn } from "@/lib/utils";

/**
 * Members' disclosure under the market scoreboard (auditor review 2026-11-09,
 * round 2): the WinRate and the "bot vs market" banner count different picks.
 * Reads the same cached aggregates as the landing card and the banner.
 */
export function PopulationNote({ className }: { className?: string }) {
  const stats = usePublicBotStats();
  const fetchReality = useServerFn(getMarketReality);
  const reality = useQuery({ queryKey: ["market_reality_v5"], queryFn: () => fetchReality(), staleTime: 10 * 60_000 });
  const marketN = typeof reality.data?.n === "number" ? reality.data.n : null;
  const text = populationNote(stats.data?.population, marketN);
  // A failed read says so; it never silently drops the disclosure (designer v1).
  if (!text && (stats.isError || reality.isError))
    return (
      <p role="status" className={cn("flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground", className)}>
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
        Não foi possível carregar quantos palpites cada número conta.
        <button type="button" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2 sm:min-h-0"
          onClick={() => { void stats.refetch(); void reality.refetch(); }}>Tentar de novo</button>
      </p>
    );
  if (!text) return null;
  return (
    <p role="note" className={cn("flex items-start gap-1.5 text-[11px] text-muted-foreground", className)}>
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}
