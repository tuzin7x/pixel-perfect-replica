import type { FixStep } from "@/lib/engine/fix-score";

const TONE: Record<FixStep["verdict"], string> = {
  normal: "border-emerald-500/40 text-emerald-300", sinal: "border-red-500/50 text-red-300",
  atenuante: "border-sky-500/40 text-sky-300", sem_dados: "border-border text-muted-foreground",
};
const MARK: Record<FixStep["verdict"], string> = { normal: "ok", sinal: "sinal", atenuante: "atenua", sem_dados: "aguarda" };

/** The same six-step line of reasoning of the fix index v5, shown for every match (owner 2026-11-24). */
export function FixSteps({ steps, open = false }: { steps: FixStep[] | undefined; open?: boolean }) {
  if (!steps?.length) return null;
  return (
    <details className="mt-3 rounded-lg border border-border/60 bg-black/20 p-2.5" open={open}>
      <summary className="cursor-pointer text-xs font-bold">Como o 7x pensou (6 passos)</summary>
      <ol className="mt-2 space-y-2">
        {steps.map((s) => (
          <li key={s.n} className="flex gap-2 text-xs">
            <span className={"mt-0.5 h-fit shrink-0 rounded border px-1.5 font-mono text-[10px] font-bold uppercase " + TONE[s.verdict]}>{s.n} · {MARK[s.verdict]}</span>
            <span><b className="text-foreground">{s.title}</b> <span className="text-muted-foreground">{s.text}</span></span>
          </li>
        ))}
      </ol>
    </details>
  );
}
