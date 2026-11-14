import type { EvidenceLevel } from "@/lib/engine/evidence-level";

export const EVIDENCE_TEXT: Record<EvidenceLevel, string> = {
  0: "Sem nível de evidência", 1: "Baixa evidência", 2: "Média evidência", 3: "Alta evidência",
};
const SHORT: Record<EvidenceLevel, string> = { 0: "", 1: "Baixa", 2: "Média", 3: "Alta" };
const HEIGHTS = ["h-1.5", "h-2.5", "h-3.5"] as const;

/**
 * Three ascending bars (Wi-Fi style) showing the EVIDENCE level of a pick.
 * Not a win probability. Filled bars use the info accent; green stays
 * reserved for the chosen team's name. Non-interactive so it can live
 * inside a clickable card; the native tooltip carries the label.
 */
export function EvidenceBars({ level, legend = false, detail, className = "" }: {
  level: EvidenceLevel; legend?: boolean; detail?: string | undefined; className?: string;
}) {
  const text = EVIDENCE_TEXT[level] + (detail ? " · " + detail : "");
  return (
    <span role="img" aria-label={text} title={text} data-evidence-level={level}
      className={"inline-flex shrink-0 items-center gap-1 " + className}>
      <span aria-hidden="true" className="inline-flex h-3.5 items-end gap-[2px]">
        {HEIGHTS.map((h, i) => (
          <span key={h} data-filled={i < level ? "true" : "false"}
            className={"w-[3px] rounded-[1px] " + h + " " + (i < level ? "bg-info" : "bg-muted-foreground/30")} />
        ))}
      </span>
      {legend && level > 0 && (
        <span aria-hidden="true" className="text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">{SHORT[level]}</span>
      )}
    </span>
  );
}
