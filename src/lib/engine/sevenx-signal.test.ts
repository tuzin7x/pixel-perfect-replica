import { describe, expect, it } from "vitest";
import { assessSevenXSignal } from "./sevenx-signal";

const now = 2_000_000;
const base: Parameters<typeof assessSevenXSignal>[0] = {
  mode: "pre_match",
  matchStatus: "upcoming",
  kickoff: now + 60_000,
  now,
  quote: {
    source: "polymarket", observedAt: now - 400, teamId: "A", conditionId: `0x${"a".repeat(64)}`,
    ask: 0.52, bid: 0.51, askSize: 50,
  },
  forecast: { version: "fixture-model", teamId: "A", probability: 0.67, observedAt: now - 900 },
  fix: null,
  evidence: [{ source: "cito", observedAt: now - 900, description: "Forma registrada dos times" }],
};

describe("7x Intelligence", () => {
  it("usa a cotação do lado previsto e calcula vantagem líquida", () => {
    const result = assessSevenXSignal(base);
    expect(result.status).toBe("sinal_simulado");
    if (result.status !== "sinal_simulado") throw new Error("Sinal ausente");
    expect(result.cost).toBeCloseTo(0.53248);
    expect(result.edge).toBeCloseTo(0.67 / 0.53248 - 1);
    expect(assessSevenXSignal({ ...base, quote: { ...base.quote!, teamId: "B" } }).status)
      .toBe("cotacao_indisponivel");
  });

  it("recusa preço antigo, pouca liquidez e vantagens insuficientes após taxa", () => {
    expect(assessSevenXSignal({ ...base, quote: { ...base.quote!, observedAt: now - 21_000 } }).status)
      .toBe("cotacao_indisponivel");
    expect(assessSevenXSignal({ ...base, quote: { ...base.quote!, askSize: 1 } }).status)
      .toBe("cotacao_indisponivel");
    expect(assessSevenXSignal({ ...base, quote: { ...base.quote!, ask: 0.65, bid: 0.64 } }).status).toBe("sem_valor");
    expect(assessSevenXSignal({ ...base, quote: { ...base.quote!, bid: 0.44 } }).status).toBe("cotacao_indisponivel");
  });

  it("exige telemetria observada antes da entrada ao vivo", () => {
    const context = { ...base, mode: "live", matchStatus: "live", kickoff: now - 60_000, evidence: [] } as const;
    expect(assessSevenXSignal(context).status).toBe("telemetria_indisponivel");
    expect(assessSevenXSignal({ ...context, evidence: [
      { source: "cito", observedAt: now + 1, description: "Estado futuro" },
    ] }).status).toBe("telemetria_indisponivel");
    expect(assessSevenXSignal({ ...context, evidence: [
      { source: "cito", observedAt: now - 1000, description: "Mapa e placar atualizados" },
    ] }).status).toBe("sinal_simulado");
  });

  it("só registra Fix com gatilho recente e lado consistente, mesmo sem carteiras elite", () => {
    const context = { ...base, mode: "fix", evidence: [
      { source: "fix", observedAt: now - 1000, description: "Movimento registrado dos dois lados" },
    ] } as const;
    expect(assessSevenXSignal(context).status).toBe("fix_sem_gatilho");
    expect(assessSevenXSignal({ ...context, fix: { level: "alta", observedAt: now - 1000, teamId: "B" } }).status)
      .toBe("sinais_divergentes");
    expect(assessSevenXSignal({ ...context, fix: { level: "alta", observedAt: now - 1000, teamId: "A" } }).status)
      .toBe("sinal_simulado");
  });

  it("exige confluencia de 3+ evidencias independentes e bloqueia alertas contrarios no modo estrito", () => {
    expect(assessSevenXSignal({ ...base, strictConfluence: true }).status).toBe("evidencia_insuficiente");
    const richEvidence = [
      { source: "model" as const, pillar: "model", observedAt: now - 900, description: "Modelo calibrado 67%" },
      { source: "cito" as const, pillar: "form", observedAt: now - 900, description: "Forma recente favoravel" },
      { source: "cito" as const, pillar: "context", observedAt: now - 900, description: "Elenco estavel e tier 1" },
    ];
    expect(assessSevenXSignal({ ...base, strictConfluence: true, evidence: richEvidence }).status)
      .toBe("sinal_simulado");
    expect(assessSevenXSignal({ ...base, strictConfluence: true, evidence: richEvidence, opposingFlags: ["fix_contra"] }).status)
      .toBe("sinais_divergentes");
  });
});
