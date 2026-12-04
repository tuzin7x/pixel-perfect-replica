import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SEVENX_FEATURE_VERSION, trainSevenXChallenger, type LearningExample, type SportingFeatures } from "../src/lib/engine/sevenx-learning.ts";
import type { SevenXEvidence, SevenXMode } from "../src/lib/engine/sevenx-signal.ts";
import { studyForecast, values, type Fixture as SignalFixture } from "./sevenx-bot-signal-runner.ts";
import { scoutingCandidates } from "../src/lib/engine/sevenx-scout.ts";

type Player = { team_id: string; alive: boolean };
type Fixture = {
  id: string; status: "upcoming" | "live"; scheduledAt: string; format: string | null;
  marketVerified?:boolean;
  team1: string; team2: string; team1Name: string; team2Name: string;
  providerTeam1: string | null; providerTeam2: string | null;
  citoSeenAt: string | null; series1: number | null; series2: number | null;
  map: string | null; round: number | null; round1: number | null; round2: number | null;
  liveAt: string | null; playersAt: string | null; players: Player[] | null;
  prior: number | null; priorAt: string | null; priorVersion: string | null;
  formA: number; formB: number; formSampleA: number; formSampleB: number;
  fixLevel: string | null; fixSide: "A" | "B" | null; fixScore: number | null; fixAt: string | null;
};

const credentialDir = process.env.CREDENTIALS_DIRECTORY;
if (!credentialDir) throw new Error("Credencial da API interna ausente");
const key = (await readFile(join(credentialDir, "jwt"), "utf8")).trim();
const jwtPayload = [
  { alg: "HS256", typ: "JWT" },
  { role: "service_role", iss: "supabase", exp: Math.floor(Date.now() / 1000) + 120 },
].map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
const jwt = `${jwtPayload}.${createHmac("sha256", key).update(jwtPayload).digest("base64url")}`;
const now = Date.now();

async function rest(path: string, body?: unknown) {
  const response = await fetch(`http://127.0.0.1:17300/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`API interna do bot: HTTP ${response.status}`);
  return response;
}

const timestamp = (value: string | null) => Date.parse(value ?? "");
const recent = (value: string | null, maxAge: number) => {
  const t = timestamp(value);
  return t <= now && t >= now - maxAge;
};
const delta = (a: number | null, b: number | null, denominator: number) =>
  a === null || b === null ? null : Math.min(1, Math.max(-1, (a - b) / denominator));

function fallbackForecast(f:Fixture, features:SportingFeatures, now:number) {
  const prior = recent(f.priorAt,24*3600_000) && f.prior !== null && f.prior > 0 && f.prior < 1 ? f.prior : null;
  const hasForm = f.formSampleA >= 3 && f.formSampleB >= 3;
  const form = hasForm ? (f.formA + 2) / (f.formSampleA + 4) - (f.formB + 2) / (f.formSampleB + 4) : 0;
  const base = prior ?? (.5 + .4 * form);
  const live = features.roundScore != null;
  const logit = Math.log(base / (1 - base)) + 2.3 * (features.roundScore ?? 0) +
    2.4 * (features.seriesScore ?? 0) + .45 * (features.playersAlive ?? 0);
  const chance = Math.min(.98,Math.max(.02,1/(1+Math.exp(-logit))));
  const directional = Math.abs(chance-.5)>1e-8;
  const version = live ? "Base interna · placar Cito" : prior !== null ? "Base interna · pré-jogo arquivado" :
    hasForm ? "Base interna · forma Cito" : "Referência neutra · dados insuficientes";
  return { teamId:directional?(chance>.5?f.team1:f.team2):null,
    trainingPrior:prior!==null||hasForm||live?base:null,
    probability:directional?Math.max(chance,1-chance):.5,
    team1Probability:directional?chance:.5,version,baseline:true,observedAt:now };
}

function build(f: Fixture, enriched?: SignalFixture) {
  const upcoming = f.status === "upcoming";
  const hasRound = !upcoming && recent(f.liveAt, 30_000) && f.round1 !== null && f.round2 !== null;
  const hasPlayers = hasRound && recent(f.playersAt, 30_000) && !!f.providerTeam1 && !!f.providerTeam2 && !!f.players?.length;
  const alive = (id: string | null) => f.players?.filter(p => p.team_id === id && p.alive).length ?? 0;
  const features: SportingFeatures = enriched ? values(enriched, now) : {
    prior: f.prior ?? NaN,
    recentForm: f.formSampleA >= 3 && f.formSampleB >= 3 ? f.formA / f.formSampleA - f.formB / f.formSampleB : null,
    mapForm: null, rosterContinuity: null, rank: null,
    seriesScore: hasRound ? delta(f.series1, f.series2, 3) : null,
    roundScore: hasRound ? delta(f.round1, f.round2, 13) : null,
    playersAlive: hasPlayers ? delta(alive(f.providerTeam1), alive(f.providerTeam2), 5) : null,
    equipment: null, advantageUpsets: null, moneyShare: null, eliteFlow: null, similarFlow: null, sideSwitches: null,
  };
  const phase = upcoming ? "upcoming" : "live";
  const mode: SevenXMode = upcoming ? "pre_match" : "live";
  const evidence: SevenXEvidence[] = [];
  if (recent(f.citoSeenAt, 3 * 3600_000)) evidence.push({ source: "cito", observedAt: timestamp(f.citoSeenAt),
    description: `CitoAPI: ${f.team1Name} × ${f.team2Name}, ${f.format}. Forma registrada: ${f.formA}/${f.formSampleA} e ${f.formB}/${f.formSampleB}.` });
  if (hasRound) evidence.push({ source: "cito", observedAt: timestamp(f.liveAt),
    description: `${f.map ?? "Mapa em jogo"}, round ${f.round ?? "—"}: ${f.round1}–${f.round2}.` });
  if (hasPlayers) evidence.push({ source: "cito", observedAt: timestamp(f.playersAt),
    description: `Jogadores vivos: ${alive(f.providerTeam1)}–${alive(f.providerTeam2)}.` });
  const version=enriched?.priorVersion??f.priorVersion;
  const priorAt=enriched?.priorAt??f.priorAt;
  if (version && recent(priorAt, 24 * 3600_000)) evidence.push({ source: "model", observedAt: timestamp(priorAt),
    description: `Probabilidade pré-jogo registrada por ${version}.` });
  const kickoff = timestamp(f.scheduledAt);
  if (!Number.isFinite(kickoff) || (!evidence.length&&!f.marketVerified)) return [];
  if(!evidence.length)evidence.push({source:"model",observedAt:now,description:"Partida da Polymarket acompanhada. Fontes ainda sem dados para uma previsão."});
  const scouting=upcoming&&now<kickoff&&enriched?
    scoutingCandidates(enriched.scout,[enriched.providerTeam1,enriched.providerTeam2],features.prior,now):null;
  const baseline=f.marketVerified?fallbackForecast(f,features,now):null;
  const modelWatch=enriched?studyForecast(enriched,mode,features,now):null;
  const watch=modelWatch??baseline;
  if (!modelWatch && baseline && baseline.trainingPrior !== null) {
    features.prior = baseline.trainingPrior;
    evidence.push({source:"model",observedAt:now,description:baseline.version});
  }
  const context={map:hasRound?f.map:null,round:hasRound?f.round:null,
    rounds:hasRound?[f.round1,f.round2]:null,series:hasRound?[f.series1,f.series2]:null};
  const row = { match_id: f.id, phase, bucket: Math.floor(now / (upcoming ? 300_000 : 60_000)),
    feature_version: SEVENX_FEATURE_VERSION, team1_id: f.team1, team2_id: f.team2,
    kickoff_at: f.scheduledAt, features:{...features,scouting,watch,context}, mode, evidence };
  const recentFix=recent(f.fixAt,6*60_000)&&f.fixLevel;
  if(!f.marketVerified&&(recentFix!=="alta"))return [row];
  return [row, { ...row, mode: "fix" as const,
    features:{...row.features,fixLevel:recentFix||null,
      watch:(enriched&&recentFix?studyForecast(enriched,"fix",features,now):null)??baseline},
    evidence:recentFix?[...evidence,{source:"fix" as const,observedAt:timestamp(f.fixAt),
      description:`Índice Fix: ${f.fixScore} pontos, nível ${recentFix}.`}]:evidence }];
}

if (process.argv.includes("--train")) {
  const rows: LearningExample[] = [];
  for (const source of ["sevenx_bot_training_input","sevenx_cito_training_input"]) {
    for (let offset = 0; ; offset += 500) {
      const batch = await (await rest(`rpc/${source}?p_offset=${offset}`)).json() as LearningExample[];
      rows.push(...batch);
      if (batch.length < 500) break;
    }
  }
  const modes: SevenXMode[] = ["pre_match", "live", "fix"];
  const results = modes.map(mode => ({ mode, result: trainSevenXChallenger(rows, mode, now) }));
  await rest("sevenx_bot_training_runs", results);
  console.log(JSON.stringify({ mode: "treino", eligible: rows.length,
    statuses: results.map(row => [row.mode, row.result.status]) }));
} else {
  const [input, marketFixtures] = await Promise.all([
    rest("rpc/sevenx_bot_observation_input").then(async response => await response.json() as Fixture[]),
    rest("rpc/sevenx_bot_signal_input", { p_ids: null })
      .then(async response => await response.json() as SignalFixture[])
      .catch(error => {console.warn(String(error));return [];}),
  ]);
  const marketById = new Map(marketFixtures.map(fixture => [fixture.id, fixture]));
  const records = input.flatMap(fixture => build(fixture, marketById.get(fixture.id)));
  if (records.length) await rest("sevenx_bot_observations", records);
  const study=await (await rest("rpc/sevenx_bot_study_refresh",{})).json();
  console.log(JSON.stringify({study}));
  console.log(JSON.stringify({ fixtures: input.length, observations: records.length, mode: "observacao" }));
}
