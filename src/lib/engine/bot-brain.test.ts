import { describe, expect, it } from "vitest";
import { decideMove, moveText, stateLabel, think, type BrainInput } from "./bot-brain";

const K = 1_000_000_000;
const base = (o: Partial<BrainInput> = {}): BrainInput => ({
  now: K + 3_600_000, teamA: "NIP", teamB: "Liquid", kickoffMs: K,
  live: { started: true, finished: false, map: 2, series: [1, 0], maps: [{ seq: 1, a: 13, b: 9, finished: true }, { seq: 2, a: 8, b: 5, finished: false }] },
  fix: { score: 72, level: "alta", side: "B", reasons: ["13 carteiras compraram Liquid em 5 min."] },
  priceA: 0.55, money: { pre: { A: 1000, B: 9000 }, live: { A: 600, B: 600 } }, switchers: { A: 0, B: 0 },
  pick: { side: "B", team: "Liquid", price: 0.5, stakeUsd: 50, at: K - 60_000, observed: false, blockedBy: [], reasons: ["13 carteiras compraram Liquid em 5 min."] },
  moves: [], day: { profit: 0 }, ...o,
});

describe("bot brain bot-brain-v1 (owner 2026-11-25)", () => {
  it("state label with rounds and series", () => {
    expect(stateLabel(base())).toBe("Mapa 2 · 8–5 · série 1–0");
    expect(stateLabel(base({ live: null, now: K - 600_000 }))).toBe("Começa em 10 min");
  });
  it("sells everything when the game turns against it (money + switches)", () => {
    const m = decideMove(base({ money: { pre: { A: 0, B: 0 }, live: { A: 3000, B: 800 } }, switchers: { A: 3, B: 0 } }))!;
    expect(m.kind).toBe("venda");
    expect(m.price).toBe(0.44);
    expect(moveText(m, "Liquid", 0, -12)).toMatch(/^VENDI TUDO a 2,27, porque o dinheiro ao vivo virou para NIP/);
  });
  it("reinforces once when the money confirms, never below the entry, never after a sale", () => {
    const conf = base({ money: { pre: { A: 0, B: 0 }, live: { A: 300, B: 2000 } } });
    expect(decideMove(conf)!.kind).toBe("reforco");
    expect(decideMove({ ...conf, priceA: 0.65 })).toBeNull(); // Liquid at 35¢: 15 points below the entry
    expect(decideMove({ ...conf, moves: [{ kind: "reforco", price: 0.46, usd: 50, at: K }] })).toBeNull();
    expect(decideMove({ ...conf, day: { profit: -250 } })).toBeNull();
  });
  it("writes the entry call, the maps and the fear of the day", () => {
    const t = think(base({ day: { profit: -220 } }));
    const keys = t.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["abertura", "nivel:alta", "risco:stop", "acao:entrada", "mapa:1:inicio", "mapa:1:fim", "mapa:2:metade", "vivo:A"]));
    expect(t.find((x) => x.key === "acao:entrada")!.text).toMatch(/^ENTREI: US\$ 50 em Liquid a 2,00\./);
    expect(t.find((x) => x.key === "mapa:1:fim")!.text).toBe("NIP fechou o mapa 1 (13–9). Ruim para mim, mas uma série não acaba num mapa.");
  });
});

describe("the end of the match (owner 2026-11-25: 'fala quanto vendeu')", () => {
  it("says what the position paid and the profit", () => {
    const t = think(base({ live: { started: true, finished: true, map: 3, series: [1, 2], maps: [] } }));
    expect(t.find((x) => x.key === "fim")!.text).toBe("ACABOU: Liquid venceu a série 1–2. Fechei a posição: recebi US$ 100 pelos US$ 50 apostados, lucro de +US$ 50.");
  });
});

describe("the deciding map (owner 2026-11-25: 'partida acabou, sigo segurando?')", () => {
  it("says who won the series, never 'sigo segurando'", () => {
    const t = think(base({ live: { started: true, finished: true, map: 3, series: [1, 2], maps: [{ seq: 1, a: 13, b: 9, finished: true }, { seq: 2, a: 5, b: 13, finished: true }, { seq: 3, a: 4, b: 13, finished: true }] } }));
    expect(t.find((x) => x.key === "mapa:3:fim")!.text).toBe("Liquid fechou o mapa 3 (13–4). Liquid venceu a série 1–2.");
    expect(t.find((x) => x.key === "mapa:1:fim")!.text).toMatch(/uma série não acaba num mapa/);
  });
});

describe("stored chat of a finished match", () => {
  it("the last map no longer says 'sigo segurando'", async () => {
    const { finishedChat } = await import("./bot-brain");
    const rows = [{ key: "mapa:2:fim", text: "A fechou o mapa 2 (13–9). Bom para a minha posição; sigo segurando." }, { key: "mapa:3:fim", text: "A fechou o mapa 3 (13–4). Bom para a minha posição; sigo segurando." }];
    const out = finishedChat(rows, true);
    expect(out[0]!.text).toMatch(/sigo segurando/);
    expect(out[1]!.text).toBe("A fechou o mapa 3 (13–4). Fim da série.");
    expect(finishedChat(rows, false)).toBe(rows);
  });
});
