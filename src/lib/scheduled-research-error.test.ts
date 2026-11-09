import { describe, expect, it } from "vitest";
import { stepErrorText } from "./scheduled-research.server";

describe("stepErrorText", () => {
  it("keeps the code and message of database errors instead of a bare 'falha'", () => {
    expect(stepErrorText({ code: "PGRST204", message: "Could not find the 'event_type' column" })).toBe("PGRST204 Could not find the 'event_type' column");
    expect(stepErrorText(new Error("timeout"))).toBe("timeout");
    expect(stepErrorText(null)).toBe("falha sem detalhe");
  });
});
