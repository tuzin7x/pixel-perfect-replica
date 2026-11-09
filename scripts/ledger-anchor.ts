/**
 * External anchor of the public seal chains (auditor review 2026-11-09).
 * Run daily by .github/workflows/ledger-anchor.yml with bun:
 *   SITE=https://... ANCHOR_DIR=<checkout of branch ledger-anchor> bun scripts/ledger-anchor.ts
 * Reads the published chains (/api/public/ledger-chain), recomputes every day's
 * SHA-256 from its public canonical text (/api/public/ledger/<day> and
 * /api/public/ledger-outcomes/<day>, and /api/public/ledger/<day>?v=2 for the pick
 * chain v2), checks every link, and APPENDS the new days to ledger/anchor.csv
 * (picks), ledger/outcome-anchor.csv (results) and ledger/anchor-v2.csv (picks v2,
 * which also hashes each pick's frozen inputs; auditor review 2026-11-09, round 2).
 * Never rewrites a line: a day already anchored whose published seal changed
 * fails the run instead. Uses only public, secret-free endpoints.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  anchorAppend, ANCHOR_HEADER, LEDGER_GENESIS, LEDGER_V2_GENESIS, nextDay, OUTCOME_LEDGER_GENESIS, parseAnchorCsv, sealableUntil, sha256,
  type PublicChainDay, type PublishedDay,
} from "../src/lib/engine/ledger-digest";

const SITE = (process.env.SITE ?? "").replace(/\/+$/, "");
const DIR = process.env.ANCHOR_DIR ?? ".";
/** First day of the pick chain (first recorded pick); used only while the chain endpoint is not deployed. */
const LEDGER_START = process.env.LEDGER_START ?? "2026-11-03";
if (!SITE) throw new Error("SITE is required");

async function get(path: string): Promise<{ status: number; body: string }> {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(SITE + path, { headers: { "user-agent": "7x-ledger-anchor (GitHub Actions)" } });
      const body = await r.text();
      if (r.status >= 500 && attempt < 4) throw new Error("HTTP " + r.status);
      return { status: r.status, body };
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((ok) => setTimeout(ok, attempt * 3000));
    }
  }
}

async function withTexts(days: readonly PublicChainDay[], base: string, query = ""): Promise<PublishedDay[]> {
  const out: PublishedDay[] = [];
  for (const d of days) {
    const r = await get(`${base}/${d.day}${query}`);
    if (r.status !== 200) throw new Error(`${base}/${d.day}${query}: HTTP ${r.status}`);
    out.push({ day: d.day, digest: d.digest, chain: d.chain, prev_chain: d.prev_chain, recomputedDigest: await sha256(r.body) });
  }
  return out;
}

/** Fallback while /api/public/ledger-chain is not deployed: chain the public day texts ourselves. */
async function selfChained(base: string, start: string, genesis: string): Promise<PublishedDay[]> {
  const out: PublishedDay[] = [];
  let prev = genesis;
  for (let day = start; day <= sealableUntil(Date.now()); day = nextDay(day)) {
    const r = await get(`${base}/${day}`);
    if (r.status === 404) break;
    if (r.status !== 200) throw new Error(`${base}/${day}: HTTP ${r.status}`);
    const digest = await sha256(r.body), chain = await sha256(prev + ":" + digest);
    out.push({ day, digest, chain, prev_chain: prev, recomputedDigest: digest });
    prev = chain;
  }
  return out;
}

async function anchor(file: string, published: PublishedDay[], genesis: string, label: string): Promise<number> {
  const path = join(DIR, "ledger", file);
  mkdirSync(join(DIR, "ledger"), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, ANCHOR_HEADER + "\n");
  const anchored = parseAnchorCsv(readFileSync(path, "utf8"));
  const r = await anchorAppend(published, anchored, genesis);
  if (!r.ok) throw new Error(`${label}: ${r.day}: ${r.reason}`);
  if (r.append.length) appendFileSync(path, r.append.map((a) => `${a.day},${a.digest},${a.chain}`).join("\n") + "\n");
  console.log(`${label}: ${anchored.length} já ancorados, ${r.append.length} novos`);
  return r.append.length;
}

const chainResp = await get("/api/public/ledger-chain");
if (chainResp.status === 200) {
  const chains = JSON.parse(chainResp.body) as { picks: PublicChainDay[]; outcomes: PublicChainDay[]; picksV2?: PublicChainDay[] };
  await anchor("anchor.csv", await withTexts(chains.picks, "/api/public/ledger"), LEDGER_GENESIS, "palpites");
  await anchor("outcome-anchor.csv", await withTexts(chains.outcomes, "/api/public/ledger-outcomes"), OUTCOME_LEDGER_GENESIS, "resultados");
  // Pick chain v2: absent from older deployments; once published it is anchored and checked like the others.
  if (chains.picksV2?.length) await anchor("anchor-v2.csv", await withTexts(chains.picksV2, "/api/public/ledger", "?v=2"), LEDGER_V2_GENESIS, "palpites v2");
  else console.log("palpites v2: nenhum dia publicado ainda");
} else {
  console.log(`/api/public/ledger-chain: HTTP ${chainResp.status}; ancorando só os palpites a partir dos textos públicos.`);
  await anchor("anchor.csv", await selfChained("/api/public/ledger", LEDGER_START, LEDGER_GENESIS), LEDGER_GENESIS, "palpites");
}
