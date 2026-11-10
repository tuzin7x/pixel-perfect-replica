/** Name key used to match ranking team names to local teams (logos, follow). */
const normalize = (s: string) => s.toLocaleLowerCase().normalize("NFD")
  .replace(/[̀-ͯ]/g, "").replace(/\b(the|team|esports|gaming)\b/g, "")
  .replace(/[^a-z0-9]/g, "");
const aliases: Record<string, string> = {
  navi: "natusvincere", natusvincere: "natusvincere",
  g2: "g2", g2esports: "g2", themongolz: "mongolz", betboomteam: "betboom",
  // Liquipedia team-template short/canonical names that differ from ours.
  ef: "eternalfire", fazeclan: "faze", vp: "virtuspro", tl: "liquid", fnc: "fnatic", nip: "ninjasinpyjamas",
};
export const teamKey = (s: string) => aliases[normalize(s)] ?? normalize(s);

/** Women's roster marker at the end of a team name, ours or Liquipedia's: ".fe" / " fe",
 * "female", "women", "ladies", or a "(female team)" disambiguator. A women's roster is
 * ANOTHER team than the club's main roster ("mibr.fe" is not MIBR). */
const WOMEN_TAIL = /(?:[.\s]fe|[.\s]female|\swomen|\sladies)$/;
const WOMEN_PAREN = /\((?=[^)]*\b(?:female|women)\b)[^)]*\)\s*$/;
const noParen = (n: string) => n.replace(/\s*\([^)]*\)\s*$/, "");
export const isWomenRosterName = (name: string) => {
  const n = name.trim().toLowerCase();
  return WOMEN_PAREN.test(n) || WOMEN_TAIL.test(noParen(n));
};

/** OUR team name keyed without a trailing two-letter dot suffix ("KUUSAMO.gg" ->
 * "kuusamo"): the suffix `liquipediaTeamKey` drops from Liquipedia names, so both
 * sides can meet. ".fe" is kept ("Akuma.fe" is not "akuma"): it names the women's
 * roster, not a country. No Liquipedia abbreviation dictionary is applied to our names. */
export const teamKeyNoDotSuffix = (name: string) => teamKey(name.trim().toLowerCase().replace(/\.(?!fe$)[a-z]{2}$/, ""));

/** Liquipedia team-template names ("sparta.ru", "pain.a", "empire (american team)")
 * keyed like ours: country suffix and disambiguators dropped, ".a" = academy,
 * ".fe" and "(female team)" = women's roster (kept in the key as "fe", like our
 * "MIBR fe"; before 2026-11-10 ".fe" was dropped like a country and "mibr.fe"
 * became MIBR), plus abbreviations observed in Liquipedia CS map results. */
const LIQUIPEDIA_ALIASES: Record<string, string> = {
  inox: "inoxdivision", sashi: "sashiesport", bounty: "bountyhunters", overtake: "overtakesector", dendele: "dendelecs",
  keydstars: "keyd", imp: "imperial", chinggis: "chinggiswarriors", vit: "vitality", trickedesport: "tricked",
  gaimin: "gaimingladiators", insiders: "insidersesport", unity: "unityesports", aimclub: "aimclub",
};
export const liquipediaTeamKey = (name: string) => {
  const raw = name.trim().toLowerCase();
  let n = noParen(raw);
  let women = WOMEN_PAREN.test(raw) && !WOMEN_TAIL.test(n);
  if (/\.fe$/.test(n)) { women = true; n = n.slice(0, -3); }
  let academy = false;
  if (/\.a$/.test(n)) { academy = true; n = n.slice(0, -2); }
  n = n.replace(/\.[a-z]{2}$/, "");
  const k = teamKey(n + (academy ? " academy" : ""));
  return (LIQUIPEDIA_ALIASES[k] ?? aliases[k] ?? k) + (women ? "fe" : "");
};

/** A stored Liquipedia alias is usable unless its name marks a women's roster and the
 * linked team's own name does not ("mibr.fe" -> MIBR, linked by the old name rule).
 * A `manual` link is a person's decision and is kept. */
export const liquipediaAliasUsable = (alias: string, teamName: string, method?: string | null) =>
  method === "manual" || !isWomenRosterName(alias) || isWomenRosterName(teamName);

/** alias -> OUR team key from `team_aliases` rows (source liquipedia, with the linked
 * team's name): the one alias map of `loadLiquipediaKeyOf` and `dossierKeyOf`. */
export function liquipediaAliasKeys(rows: readonly any[] | null | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of rows ?? []) {
    const alias = r?.alias, teamName = r?.team?.name;
    if (typeof alias !== "string" || typeof teamName !== "string" || !teamName) continue;
    if (liquipediaAliasUsable(alias, teamName, r?.method)) map.set(alias, teamKey(teamName));
  }
  return map;
}
