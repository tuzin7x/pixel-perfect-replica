import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText } from "lucide-react";
import { getFinalReport } from "@/lib/integrity-monitor.functions";

/** "Relatório final" do bot (dona 2026-11-24): resumo do que o 7x viu quando a partida acabou. Só exibição. */
export function FinalReportCard({ matchId }: { matchId: string }) {
  const read = useServerFn(getFinalReport);
  const q = useQuery({ queryKey: ["integrity", "final-report", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 20_000, refetchInterval: 60_000, meta: { persist: false } });
  const r = q.data;
  if (!r) return null;
  const tone = r.indexHit === true ? "border-red-500/50 bg-red-500/[0.06]" : r.priority === 2 ? "border-amber-500/50 bg-amber-500/[0.05]" : "border-emerald-500/40 bg-emerald-500/[0.04]";
  return (
    <section className={"rounded-xl border-2 p-4 " + tone} aria-label="Relatório final" data-final-report="">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground"><FileText className="size-4" aria-hidden="true" />Relatório final do 7x</h3>
      <p className="mt-1 text-lg font-black">{r.headline}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {r.lines.map((l, i) => <li key={i} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" aria-hidden="true" /><span>{l}</span></li>)}
      </ul>
      <p className="mt-2 text-[10px] text-muted-foreground">Gerado quando a partida acabou, com o que o 7x observou. O índice é um indício, não prova de manipulação.</p>
    </section>
  );
}
