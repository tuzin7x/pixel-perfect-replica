/**
 * Competitive importance of a fixture from its official stage text, event tier
 * and format. Pure, descriptive context for the dossier: it never changes a
 * probability or pick until a backtest shows it helps (none yet).
 */
export type MatchImportance = { level: "decisiva" | "alta" | "normal"; reasons: string[] };

export function matchImportance(stage: string | null | undefined, tier: string | null | undefined, format: string | null | undefined): MatchImportance {
  const s = (stage ?? "").toLowerCase(), reasons: string[] = [];
  let level: MatchImportance["level"] = "normal";
  if (/\bgrand[- ]?final\b|\bfinal\b(?!s? stage)/.test(s)) { level = "decisiva"; reasons.push("Final do campeonato"); }
  else if (/\b(decider|elimination|lower bracket|losers?)\b/.test(s)) { level = "decisiva"; reasons.push("Jogo eliminatório: quem perde pode estar fora"); }
  else if (/\b(semi|quarter|playoff|play-off)s?\b/.test(s)) { level = "alta"; reasons.push("Fase de playoffs"); }
  else if (/\b(qualifier|qualification|play-?in|relegation|last chance)\b/.test(s)) { level = "alta"; reasons.push("Vaga ou permanência em jogo (qualificatória/play-in/rebaixamento)"); }
  if ((tier ?? "").toLowerCase() === "s") reasons.push("Evento tier S");
  if ((format ?? "").toUpperCase() === "BO5") reasons.push("Série BO5");
  if (!reasons.length) reasons.push(stage ? `Fase: ${stage}` : "Fase não informada pela fonte");
  return { level, reasons };
}
