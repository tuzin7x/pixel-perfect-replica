import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ProbableVeto } from "@/lib/engine/map-stats";
import { ProbableVetoCard } from "./map-stats-panel";

/** Analista Esportivo v1, critério 6: the probable veto is ALWAYS labelled as inferred
 * by frequency (literal text, not the exported constant, so the test fails if it goes). */
const LABEL = "Inferido por frequência, não é veto";
const base: ProbableVeto = {
  team: "alfa", eligible: true, mapsPlayed: 12, sinceDays: 90, from: "2026-08-11T19:00:00.000Z", to: "2026-11-09T19:00:00.000Z",
  likelyBans: ["Anubis"], likelyPicks: [{ map: "Mirage", n: 5 }, { map: "Inferno", n: 4 }],
  pool: ["Ancient", "Anubis", "Dust2", "Inferno", "Mirage", "Nuke", "Train"], poolSource: "dados",
};

describe("ProbableVetoCard", () => {
  it("labels an eligible tendency 'Inferido por frequência, não é veto'", () => {
    const { container } = render(<ProbableVetoCard name="Alfa" v={base} tz="UTC" />);
    expect(container.textContent).toContain(LABEL);
    expect(container.textContent).toContain("Provável ban:");
  });

  it("keeps the label when the sample is too small or missing (no tendency shown)", () => {
    for (const v of [{ ...base, eligible: false, mapsPlayed: 3, likelyBans: [], likelyPicks: [] }, null]) {
      const { container, unmount } = render(<ProbableVetoCard name="Beta" v={v} tz="UTC" />);
      expect(container.textContent).toContain(LABEL);
      expect(container.textContent).not.toContain("Provável ban:");
      unmount();
    }
  });
});
