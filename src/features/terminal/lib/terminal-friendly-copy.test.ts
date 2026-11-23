import { describe, expect, it } from "vitest";
import {
  recordedAction, recordedActionExplanation, recordedMarketKind,
  movementHumanTitle, movementHumanExplanation, scoreIntensity,
} from "./terminal-friendly-copy";

describe("friendly terminal copy is grounded and cautious", () => {
  it("uses an observed BUY/SELL and actual result, never presumes a winning bet", () => {
    expect(recordedAction("BUY", "Sinners")).toBe("Comprou cotas de Sinners");
    expect(recordedAction("SELL", "Envy")).toBe("Vendeu cotas de Envy");
    expect(recordedAction("BUY", null)).toMatch(/não identificado/);
    expect(recordedAction("UNVERIFIED", "Envy")).toMatch(/não verificada/);
    expect(recordedActionExplanation("SELL")).not.toMatch(/encerrou toda|lucro garantido/);
  });
  it("distinguishes maps, series, totals and handicaps without inventing outcomes", () => {
    expect(recordedMarketKind("Counter-Strike: Envy vs Sinners (BO3)")).toBe("Vencedor da série");
    expect(recordedMarketKind("Counter-Strike: Envy vs Sinners - Map 2 Winner")).toBe("Vencedor do mapa");
    expect(recordedMarketKind("Map Handicap: Envy (-1.5)")).toBe("Handicap");
    expect(recordedMarketKind("O/U 2.5 Games")).toBe("Total de mapas");
    expect(recordedMarketKind(null)).toMatch(/não identificado/);
  });
  it("uses names only when supported by recorded activity", () => {
    expect(movementHumanTitle("large-buy", "Envy")).toBe("Compra grande em Envy");
    expect(movementHumanTitle("side-switch")).toMatch(/Vendeu um resultado/);
    expect(movementHumanExplanation("correlated")).toMatch(/não prova coordenação/);
  });
  it("does not interpret a risk score as fraud probability or evidence of guilt", () => {
    expect(scoreIntensity(90).label).toBe("Intensidade muito alta");
    expect(scoreIntensity(90).description).toMatch(/não probabilidade de fraude/);
    expect(scoreIntensity(65).label).toBe("Intensidade alta");
    expect(scoreIntensity(40).label).toBe("Intensidade moderada");
    expect(scoreIntensity(12).label).toBe("Intensidade baixa");
    expect(scoreIntensity(null).label).toBe("Intensidade não verificada");
    expect(scoreIntensity(200).label).toBe("Intensidade não verificada");
  });
});

import { marketChip, splitEventTitle } from "./terminal-friendly-copy";
describe("card market labels", () => {
  it("names the market a fill belongs to", () => {
    expect(marketChip("Counter-Strike: Virtus.pro vs Betclic Apogee Esports - Map 1 Winner")).toBe("MAPA 1");
    expect(marketChip("Counter-Strike: Virtus.pro vs Iberian Soul (BO3) - NODWIN Clutch Series Playoffs")).toBe("SÉRIE");
    expect(marketChip("Map Handicap: Virtus.pro (-1.5) vs Iberian Soul")).toMatch(/^HANDICAP/);
    expect(marketChip(null)).toBe("MERCADO");
  });
  it("splits the event title into match and tournament", () => {
    expect(splitEventTitle("Counter-Strike: Virtus.pro vs Iberian Soul (BO3) - NODWIN Clutch Series Playoffs"))
      .toEqual({ match: "Virtus.pro x Iberian Soul (BO3)", tournament: "NODWIN Clutch Series Playoffs" });
  });
});
