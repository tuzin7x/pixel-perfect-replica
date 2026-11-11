/**
 * Links the collected Polymarket price history to our finished fixtures (research only).
 * Same rule as market-correction-history-study.ts: the same two teams by normalized name, a
 * kickoff within 6 h, exactly one candidate, and the market's winner equal to ours. Output: one
 * row per linked fixture with the prices ORIENTED TO OUR team1 (matches.team1_id).
 *
 * Usage: bunx tsx scripts/research/polymarket-link-fixtures.ts <closes.csv> <finished.json> <teams.json> <out.csv>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { normalizedTeam } from "../../src/lib/polymarket/market-data";

const [fCloses, fFinished, fTeams, fOut] = process.argv.slice(2);
if (!fCloses || !fFinished || !fTeams || !fOut) throw new Error("usage: <closes.csv> <finished.json> <teams.json> <out.csv>");
const MAX_GAP_MS = 6 * 3600_000;
type Fx = { id: string; scheduled_at: string | null; status: string; team1_id: string | null; team2_id: string | null; team1_score: number | null; team2_score: number | null; winner_team_id: string | null };
const fixtures = (JSON.parse(readFileSync(fFinished, "utf8")) as Fx[]).filter((m) => m.status === "finished" && m.scheduled_at && m.team1_id && m.team2_id && m.winner_team_id);
const teams = new Map((JSON.parse(readFileSync(fTeams, "utf8")) as { id: string; name: string }[]).map((t) => [t.id, normalizedTeam(t.name)]));
const byPair = new Map<string, Fx[]>();
for (const m of fixtures) {
  const a = teams.get(m.team1_id!), b = teams.get(m.team2_id!);
  if (!a || !b || a === b) continue;
  const key = [a, b].sort().join("|");
  (byPair.get(key) ?? byPair.set(key, []).get(key)!).push(m);
}
const lines = readFileSync(fCloses, "utf8").trim().split("\n");
const head = lines[0]!.trim().split(",");
const col = (name: string) => head.indexOf(name);
const parse = (line: string) => { const out: string[] = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };
const flip = (v: string | undefined) => (v === undefined || v === "" ? "" : String(Math.round((1 - Number(v)) * 1e5) / 1e5));
const count = { markets: 0, noFixture: 0, ambiguous: 0, winnerMismatch: 0, duplicate: 0, linked: 0 };
const seen = new Set<string>();
const out = ["match_id,start,p30,n30,p60,n60,p180,n180,last_p,last_age_s,volume,condition_id"];
for (const line of lines.slice(1)) {
  const c = parse(line.replace(/\r$/, ""));
  count.markets++;
  const t1 = normalizedTeam(c[col("team1")]!), t2 = normalizedTeam(c[col("team2")]!);
  const start = Number(c[col("start")]) * 1000;
  const cand = (byPair.get([t1, t2].sort().join("|")) ?? []).filter((m) => Math.abs(Date.parse(m.scheduled_at!) - start) <= MAX_GAP_MS);
  if (!cand.length) { count.noFixture++; continue; }
  if (cand.length > 1) { count.ambiguous++; continue; }
  const m = cand[0]!;
  const sameOrder = teams.get(m.team1_id!) === t1;
  const ourTeam1Won = m.winner_team_id === m.team1_id;
  if (((Number(c[col("win1")]) === 1) === sameOrder) !== ourTeam1Won) { count.winnerMismatch++; continue; }
  if (seen.has(m.id)) { count.duplicate++; continue; }
  seen.add(m.id);
  const price = (name: string) => (sameOrder ? c[col(name)] ?? "" : flip(c[col(name)]));
  out.push([m.id, Math.round(start / 1000), price("p30"), c[col("n30")], price("p60"), c[col("n60")], price("p180"), c[col("n180")], price("last_p"),
    c[col("last_age_s")], c[col("volume")], c[col("condition_id")]].join(","));
  count.linked++;
}
writeFileSync(fOut, out.join("\n") + "\n");
console.log(JSON.stringify(count));
