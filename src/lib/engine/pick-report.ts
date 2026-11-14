import { frozenBotPickFromOpinion, type FrozenBotOpinion } from "@/lib/frozen-bot-pick";

/**
 * Deterministic pick report (audit, 2026-11-13). Built ONLY from the official recorded opinion
 * (`pregame_opinions`, the same row the screen renders through `frozenBotPickFromOpinion`), never
 * from a live re-analysis, so it can never explain another side or a different abstention.
 * No LLM: every sentence comes from a template over recorded facts. Context that did not enter the
 * model (form, H2H, ranking) is labelled as context, without claiming causality. Several versions
 * of one model family count as ONE signal.
 */
export type OpinionForReport = FrozenBotOpinion & {
  summary?: string | null; evidence?: string[] | null; evidence_level?: number | null;
  reference_odds?: number | string | null; reference_odds_source?: string | null; reference_odds_captured_at?: string | null;
  void_detail?: string | null;
};
export type ReportFixture = { id: string; team1_id: string | null; team2_id: string | null; team1Name: string; team2Name: string; status: string; scheduled_at: string | null };

export type ModelSignal = { family: string; version: string | null; pickedSideProbability: number; agrees: boolean };
export type PickReport = {
  status: "pick" | "abstain" | "void" | "not_recorded";
  team: string | null;
  /** Exact recorded probability of the picked side (null for tiers recorded without a number). */
  probability: number | null;
  basis: string | null;
  model: string | null;
  policyVersion: string | null;
  recordedAt: string | null;
  odd: { decimal: number; impliedProbability: number; source: string | null; capturedAt: string | null } | null;
  signals: ModelSignal[];
  /** Facts recorded with the pick that point to the picked side / against it. */
  forPick: string[];
  againstPick: string[];
  /** Displayed context that did NOT enter the model. */
  context: string[];
  gaps: string[];
  abstentionReason: string | null;
  liveNote: string | null;
  paragraphs: string[];
};

const pct = (p: number) => (Math.round(p * 1000) / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const BASIS_LABEL: Record<string, string> = {
  model: "Elo de séries (modelo validado)", moderate: "Elo de séries (faixa moderada)", consensus: "consenso Elo + V6",
  ml: "Machine Learning", ensemble: "ensemble calibrado",
  lean: "inclinação da regra p11, abaixo dos limiares de confiança",
};

export function buildPickReport(o: OpinionForReport | null, fx: ReportFixture, now: number): PickReport {
  const base: PickReport = { status: "not_recorded", team: null, probability: null, basis: null, model: null, policyVersion: null,
    recordedAt: null, odd: null, signals: [], forPick: [], againstPick: [], context: [], gaps: [], abstentionReason: null, liveNote: null, paragraphs: [] };
  const live = fx.status === "live" || fx.status === "finished";
  if (!o) {
    base.paragraphs = [live
      ? "Este jogo não tem palpite registrado antes do início. Nada é calculado depois que o jogo começa."
      : "O palpite deste jogo ainda não foi registrado. O registro abre 3 horas antes do início e só acontece com odd verificada da Polymarket."];
    return base;
  }
  const inputs = obj(o.inputs);
  base.policyVersion = typeof inputs["policyVersion"] === "string" ? (inputs["policyVersion"] as string) : null;
  base.recordedAt = o.recorded_at;
  if (live) base.liveNote = "Jogo em andamento ou encerrado: esta é a análise registrada antes do início. Uma reanálise depois não muda o palpite.";
  if (o.outcome === "void") {
    return { ...base, status: "void", paragraphs: ["O palpite deste jogo foi anulado (" + (o.void_detail || "a partida mudou ou foi cancelada") + "). Ele não conta no placar."] };
  }

  const frozen = frozenBotPickFromOpinion(o, { id: fx.id, team1_id: fx.team1_id, team2_id: fx.team2_id }, now);
  const name = (side: "team1" | "team2") => (side === "team1" ? fx.team1Name : fx.team2Name);
  const p1raw = num(inputs["probability1"]);
  const team1IsO1 = o.team1_id === fx.team1_id;
  // Each family once (Elo, V6 consensus, ensemble, ML), oriented to the picked side.
  const pickedIsO1 = o.picked_team_id === o.team1_id;
  const signal = (family: string, version: string | null, pO1: number): ModelSignal | null =>
    Number.isFinite(pO1) && pO1 > 0 && pO1 < 1 ? { family, version, pickedSideProbability: pickedIsO1 ? pO1 : 1 - pO1, agrees: (pickedIsO1 ? pO1 : 1 - pO1) > 0.5 } : null;
  // Whose number `probability1` is. The recorder stores the FALLBACK's (ML / ensemble) probability there and
  // the Elo in `eloProbability1` also when the fallback side ends as a no-odd abstention (basis
  // "hypothesis"): the version fields say which model it was, the row's basis does not (performance
  // mission, 2026-11-14: the ML probability was shown as the Elo's).
  // p11 lean: `leanSource` names the model behind `probability1` (Elo, ensemble, ML) or form (no model,
  // probability1 null); the Elo is always in `eloProbability1`.
  const leanSource = o.basis === "lean" && typeof inputs["leanSource"] === "string" ? (inputs["leanSource"] as string) : null;
  const fallback = leanSource ? (leanSource === "elo" ? null : leanSource === "ml" ? "ml" : leanSource === "ensemble" ? "ensemble" : "form")
    : o.basis === "ml" || typeof inputs["mlVersion"] === "string" ? "ml"
    : o.basis === "ensemble" || typeof inputs["ensembleVersion"] === "string" ? "ensemble" : null;
  const eloP = fallback ? num(inputs["eloProbability1"]) : (o.kind === "recorded_model" ? p1raw : NaN);
  const sigs = [
    signal("Elo de séries", typeof inputs["eloSource"] === "string" ? (inputs["eloSource"] as string) : "elo-series-v1/k24", eloP),
    signal("V6 (consenso)", null, num(inputs["consensusP1"])),
    signal("ensemble", typeof inputs["ensembleVersion"] === "string" ? (inputs["ensembleVersion"] as string) : "ensemble-v1/elo-glicko-ctx", num(inputs["ensembleP1"])),
    signal("Machine Learning", typeof inputs["mlVersion"] === "string" ? (inputs["mlVersion"] as string) : null, fallback === "ml" ? p1raw : NaN),
  ].filter((s): s is ModelSignal => !!s);

  // Context recorded with the opinion that is NOT a model input.
  const f1 = obj(inputs["form1"]), f2 = obj(inputs["form2"]), h2h = obj(inputs["h2h"]);
  const formTxt = (f: Record<string, unknown>, n: string) => typeof f["wins"] === "number" && typeof f["played"] === "number" && (f["played"] as number) > 0
    ? `${n}: ${f["wins"]} vitória(s) em ${f["played"]} série(s) recentes` : null;
  const o1Name = team1IsO1 ? fx.team1Name : fx.team2Name, o2Name = team1IsO1 ? fx.team2Name : fx.team1Name;
  const ctx = [formTxt(f1, o1Name), formTxt(f2, o2Name),
    typeof h2h["total"] === "number" && (h2h["total"] as number) > 0 ? `Confronto direto: ${o1Name} ${h2h["team1Wins"]} x ${h2h["team2Wins"]} ${o2Name}` : null,
    typeof obj(inputs["rank1"])["position"] === "number" && typeof obj(inputs["rank2"])["position"] === "number"
      ? `Ranking Valve: ${o1Name} #${obj(inputs["rank1"])["position"]}, ${o2Name} #${obj(inputs["rank2"])["position"]}` : null,
  ].filter((x): x is string => !!x);
  base.context = ctx.map((c) => c + " (contexto exibido; não entrou no cálculo)");
  base.signals = sigs;
  const unavailable = Array.isArray(inputs["unavailable"]) ? (inputs["unavailable"] as string[]) : [];
  const cov = num(inputs["coveragePct"]);
  base.gaps = [
    ...unavailable.map((u) => `Entrada indisponível no registro: ${u === "ml" ? "previsão de ML" : u === "ensemble" ? "ensemble" : u === "elo" ? "Elo gravado" : u}`),
    ...(Number.isFinite(cov) && cov < 60 ? [`Cobertura de dados de ${Math.round(cov)}%`] : []),
    ...(ctx.length === 0 ? ["Sem forma recente, confronto direto ou ranking registrados"] : []),
  ];

  if (!frozen) {
    const gate = obj(inputs["marketGate"]);
    const reason = gate["reason"] === "no_polymarket_odd"
      ? "Os modelos tinham um lado, mas não havia odd verificada da Polymarket até 1 hora antes do início; sem odd, o bot não registra palpite."
      : unavailable.length ? "Uma ou mais entradas dos modelos não estavam disponíveis até 1 hora antes do início; o bot preferiu não palpitar."
      : Array.isArray(inputs["unavailable"]) ? "Nenhum modelo atingiu o limite mínimo de confiança para este jogo."
      : "O registro desta abstenção é anterior à política p10 e não guarda o motivo (limite não atingido ou modelo ausente).";
    return { ...base, status: "abstain", abstentionReason: reason,
      paragraphs: [`7x Intelligence AI se absteve neste jogo. ${reason}`,
        ...(sigs.length ? ["Leitura dos modelos no registro: " + sigs.map((s) => `${s.family} ${pct(s.pickedSideProbability > 0.5 ? s.pickedSideProbability : 1 - s.pickedSideProbability)} para ${s.agrees === pickedIsO1 ? o1Name : o2Name}`).join("; ") + "."] : []),
        ...(base.gaps.length ? ["Lacunas: " + base.gaps.join("; ") + "."] : []),
        ...(base.liveNote ? [base.liveNote] : [])] };
  }

  const team = name(frozen.side);
  const prob = frozen.probability ?? null;
  const oddRaw = num(o.reference_odds);
  const odd = Number.isFinite(oddRaw) && oddRaw > 1
    ? { decimal: oddRaw, impliedProbability: 1 / oddRaw, source: o.reference_odds_source ?? null, capturedAt: o.reference_odds_captured_at ?? null } : null;
  const agree = sigs.filter((s) => s.agrees), disagree = sigs.filter((s) => !s.agrees);
  const forPick = agree.map((s) => `${s.family}: ${pct(s.pickedSideProbability)} para ${team}`);
  const against = [...disagree.map((s) => `${s.family}: ${pct(1 - s.pickedSideProbability)} para o adversário`),
    ...(odd && prob !== null && odd.impliedProbability > prob ? [`O mercado (odd ${odd.decimal.toFixed(2).replace(".", ",")}) já dava ${pct(odd.impliedProbability)}: o preço não oferece vantagem sobre a chance do modelo`] : []),
    ...(odd && prob !== null && odd.impliedProbability < prob - 0.1 ? [`O mercado dava só ${pct(odd.impliedProbability)}: discordância grande com o modelo, que historicamente costuma favorecer o mercado`] : [])];
  const model = o.basis === "ml" ? String(inputs["mlVersion"] ?? "ML") : o.basis === "ensemble" ? String(inputs["ensembleVersion"] ?? "ensemble") : (BASIS_LABEL[o.basis ?? ""] ?? null);
  const paragraphs = [
    `Palpite registrado: ${team}${prob !== null ? ` com ${pct(prob)} de chance pelo modelo` : ""} (${BASIS_LABEL[o.basis ?? ""] ?? "registro"}${base.policyVersion ? `, política ${base.policyVersion}` : ""}). A chance é a do modelo no momento do registro; não é garantia de vitória.`,
    ...(odd ? [`Odd de referência no registro: ${odd.decimal.toFixed(2).replace(".", ",")} (${odd.source ?? "Polymarket"}), que equivale a ${pct(odd.impliedProbability)}.`] : []),
    ...(forPick.length ? ["A favor: " + forPick.join("; ") + "."] : []),
    ...(against.length ? ["Contra ou com cautela: " + against.join("; ") + "."] : ["Nenhum modelo registrado discordou do lado escolhido."]),
    ...(base.context.length ? ["Contexto (não entrou no cálculo): " + ctx.join("; ") + "."] : []),
    ...(base.gaps.length ? ["Lacunas: " + base.gaps.join("; ") + "."] : []),
    ...(base.liveNote ? [base.liveNote] : []),
  ];
  return { ...base, status: "pick", team, probability: prob, basis: o.basis, model, odd, forPick, againstPick: against, paragraphs };
}
