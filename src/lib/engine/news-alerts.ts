/**
 * Concrete alerts from public news search results (title + snippet only).
 * Pure keyword rules, no generative AI. A headline is not a verified fact:
 * alerts are WARNINGS with the source link. They never change a probability or
 * the registered pick; integrity alerts name official processes, never accuse.
 */
export type NewsAlertKind = "lineup" | "roster" | "integrity";
export type NewsAlert = { kind: NewsAlertKind; team: string | null; title: string; url: string; risk: boolean };

const RULES: [NewsAlertKind, RegExp][] = [
  ["integrity", /\b(match[- ]?fixing|esic|integrity (commission|investigation)|betting (violation|ban)|banned|suspended|suspension|under investigation)\b/i],
  ["lineup", /\b(stand[- ]?in|substitute|replac(es|ing)|benched|to the bench|visa (issue|problem)s?|illness|sick|will not play|won'?t play|ruled out|emergency)\b/i],
  ["roster", /\b(signs?|signed|joins?|joined|parts? ways|departs?|departure|leaves?|transfer|new coach|appoints?|head coach|roster change|lineup change)\b/i],
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ");

export function newsAlerts(sources: readonly { title: string; description?: string; url: string }[], team1: string, team2: string): NewsAlert[] {
  const out: NewsAlert[] = []; const seen = new Set<string>();
  const t1 = norm(team1).trim(), t2 = norm(team2).trim();
  for (const s of sources) {
    const text = `${s.title} ${s.description ?? ""}`;
    const rule = RULES.find(([, re]) => re.test(text));
    if (!rule || seen.has(s.url)) continue;
    const n = norm(text);
    const has1 = t1.length >= 2 && n.includes(t1), has2 = t2.length >= 2 && n.includes(t2);
    seen.add(s.url);
    out.push({ kind: rule[0], team: has1 && !has2 ? team1 : has2 && !has1 ? team2 : null, title: s.title.slice(0, 160), url: s.url, risk: rule[0] !== "roster" });
  }
  return out.slice(0, 6);
}

export const NEWS_ALERT_LABELS: Record<NewsAlertKind, string> = {
  lineup: "Possível mudança na escalação", roster: "Movimentação de elenco", integrity: "Processo oficial de integridade",
};
