import { formatDate, formatDateTime } from "@/lib/format";
import { H2H_EMBARGO_MS, recordOf, type TeamSeriesItem } from "@/lib/engine/team-history";

/** One line of the match summary with where it came from and when (Analista Esportivo v1). */
export type SummaryFact = { id: string; label: string; text: string; source: string; date: string };

const PS = "PandaScore · resultados oficiais";

/** "3V-2D nas últimas 5 · última: venceu X 2-1", with source and the date of that last
 * series; with no series, the cutoff the search used (strictly before kickoff). */
export function formSummaryFact(id: string, label: string, items: readonly TeamSeriesItem[],
  kickoff: string | null, tz: string): SummaryFact {
  if (!items.length) return { id, label, text: "não disponível", source: PS,
    date: kickoff ? "nenhuma série antes de " + formatDateTime(kickoff, tz) : "sem horário de início para recortar o histórico" };
  const r = recordOf(items);
  const latest = items[0]!;
  return { id, label, source: PS, date: "última em " + formatDateTime(latest.scheduledAt, tz),
    text: r.wins + "V-" + r.losses + "D nas últimas " + items.length +
      (latest.opponentName ? " · última: " + (latest.result === "W" ? "venceu " : "perdeu para ") + latest.opponentName +
        " " + latest.scoreFor + "-" + latest.scoreAgainst : "") };
}

/** The four summary lines (both teams' form, head-to-head, Valve ranking), each with source and date. */
export function matchSummaryFacts(x: {
  team1: string; team2: string; last1: readonly TeamSeriesItem[]; last2: readonly TeamSeriesItem[];
  kickoff: string | null; tz: string;
  h2h: { total: number; team1Wins: number };
  rank: { team1: number | null; team2: number | null; date: string | null } | null;
}): SummaryFact[] {
  const k = x.kickoff ? Date.parse(x.kickoff) : NaN;
  const h2hCut = Number.isFinite(k) ? new Date(k - H2H_EMBARGO_MS).toISOString() : null;
  const r = x.rank;
  return [
    formSummaryFact("form1", x.team1, x.last1, x.kickoff, x.tz),
    formSummaryFact("form2", x.team2, x.last2, x.kickoff, x.tz),
    { id: "h2h", label: "Confronto direto", source: "PandaScore · confrontos diretos",
      text: x.h2h.total ? x.h2h.team1Wins + "-" + (x.h2h.total - x.h2h.team1Wins) + " em " + x.h2h.total +
        (x.h2h.total === 1 ? " série" : " séries") + " (base verificada, até 24h antes)" : "não disponível",
      date: h2hCut ? "séries até " + formatDateTime(h2hCut, x.tz) : "sem horário de início para recortar o histórico" },
    { id: "rank", label: "Ranking Valve", source: "Valve VRS",
      text: r && (r.team1 || r.team2) ? (r.team1 ? "#" + r.team1 : "sem ranking") + " × " + (r.team2 ? "#" + r.team2 : "sem ranking") : "não disponível",
      // The edition is a civil date: shown as the same dd/mm/aaaa, never zone-shifted.
      date: r?.date ? "edição de " + formatDate(r.date.slice(0, 10), x.tz) : "nenhuma edição usável até o início" },
  ];
}
