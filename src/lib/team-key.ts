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

/** Liquipedia team-template names ("sparta.ru", "pain.a", "empire (american team)")
 * keyed like ours: country suffix and disambiguators dropped, ".a" = academy,
 * plus abbreviations observed in Liquipedia CS map results. */
const LIQUIPEDIA_ALIASES: Record<string, string> = {
  inox: "inoxdivision", sashi: "sashiesport", bounty: "bountyhunters", overtake: "overtakesector", dendele: "dendelecs",
  keydstars: "keyd", imp: "imperial", chinggis: "chinggiswarriors", vit: "vitality", trickedesport: "tricked",
  gaimin: "gaimingladiators", insiders: "insidersesport", unity: "unityesports", aimclub: "aimclub",
};
export const liquipediaTeamKey = (name: string) => {
  let n = name.trim().toLowerCase().replace(/\s*\([^)]*\)\s*$/, "");
  let academy = false;
  if (/\.a$/.test(n)) { academy = true; n = n.slice(0, -2); }
  n = n.replace(/\.[a-z]{2}$/, "");
  const k = teamKey(n + (academy ? " academy" : ""));
  return LIQUIPEDIA_ALIASES[k] ?? aliases[k] ?? k;
};
