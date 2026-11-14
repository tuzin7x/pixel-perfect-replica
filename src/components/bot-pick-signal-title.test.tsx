/**
 * Review of audit Z3 (2026-11-14): the default "Skippar" (history lists, catalog cards: no publication
 * state known) never claims a cause; a publication state passed by the caller keeps its own title.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BotPickSignal } from "./bot-pick-signal";
import { publicationTitle } from "@/lib/publication-state";

const titleOf = (el: ReturnType<typeof render>) => el.container.querySelector("span")?.getAttribute("title");

describe("BotPickSignal without a pick", () => {
  it("the default Skippar has a neutral title, never 'com todos os modelos disponíveis'", () => {
    const r = render(<BotPickSignal visual={null}/>);
    expect(r.container.textContent).toBe("Skippar");
    expect(titleOf(r)).toBe("Nenhuma equipe selecionada antes do jogo");
  });
  it("an explicit publication state keeps its own explanation", () => {
    expect(titleOf(render(<BotPickSignal visual={null} fallback="Sem odd · sem palpite"/>))).toBe(publicationTitle("abstained_no_odd"));
    expect(titleOf(render(<BotPickSignal visual={null} fallback="Equipe trocada"/>))).toBe(publicationTitle("superseded"));
  });
  it("the decided-abstention title no longer claims every model was available (pre-p10 rows do not say)", () => {
    expect(publicationTitle("abstained_decided")).not.toMatch(/todos os modelos/);
  });
});
