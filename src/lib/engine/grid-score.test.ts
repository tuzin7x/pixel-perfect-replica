import { describe, expect, it } from "vitest";
import { gridLines, sideOf, type GridSeriesState } from "./grid-score";

const st = (m2: [number, number], done = false): GridSeriesState => ({ started: true, finished: false, teams: [{ id: "1", name: "Empire", score: 1 }, { id: "2", name: "KODEX ESPORTS", score: 0 }],
  games: [{ sequenceNumber: 1, started: true, finished: true, teams: [{ id: "1", name: "Empire", score: 13, won: true }, { id: "2", name: "KODEX ESPORTS", score: 6 }] },
    { sequenceNumber: 2, started: true, finished: done, teams: [{ id: "1", name: "Empire", score: m2[0], won: done && m2[0] > m2[1] }, { id: "2", name: "KODEX ESPORTS", score: m2[1], won: done && m2[1] > m2[0] }] }] });

describe("GRID score lines (owner 2026-11-25)", () => {
  it("maps GRID names to the page teams", () => {
    expect(sideOf("KODEX ESPORTS", "EMPIRE", "Kodex Esports")).toBe(1);
    expect(sideOf("Empire", "EMPIRE", "Kodex Esports")).toBe(0);
  });
  it("one line per round won, then the map end", () => {
    expect(gridLines(null, st([3, 2]), "EMPIRE", "Kodex Esports")[0]!.text).toMatch(/mapas EMPIRE 1 x Kodex Esports 0 · mapa 2: 3–2/);
    const l = gridLines(st([3, 2]), st([4, 2]), "EMPIRE", "Kodex Esports");
    expect(l).toEqual([{ key: "r:2:1:4", kind: "round", side: 0, text: "Mapa 2 · round 6: EMPIRE venceu (4–2)" }]);
    const end = gridLines(st([9, 12]), st([9, 13], true), "EMPIRE", "Kodex Esports");
    expect(end.map((x) => x.kind)).toEqual(["round", "map"]);
    expect(end[1]!.text).toBe("Mapa 2 encerrado: Kodex Esports venceu 9–13");
  });
});
