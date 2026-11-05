/** Name key used to match ranking team names to local teams (logos, follow). */
const normalize = (s: string) => s.toLocaleLowerCase().normalize("NFD")
  .replace(/[̀-ͯ]/g, "").replace(/\b(the|team|esports|gaming)\b/g, "")
  .replace(/[^a-z0-9]/g, "");
const aliases: Record<string, string> = {
  navi: "natusvincere", natusvincere: "natusvincere",
  g2: "g2", g2esports: "g2", themongolz: "mongolz", betboomteam: "betboom",
};
export const teamKey = (s: string) => aliases[normalize(s)] ?? normalize(s);
