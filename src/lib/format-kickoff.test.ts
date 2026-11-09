import { describe, expect, it } from "vitest";
import { formatKickoffShort } from "./format";

const SP = "America/Sao_Paulo";
// 2026-11-09 20:00 in São Paulo (UTC-3) = 23:00Z.
const now = Date.parse("2026-11-09T23:00:00Z");

describe("formatKickoffShort", () => {
  it("shows only the time for a kickoff later today in the user's zone", () => {
    expect(formatKickoffShort("2026-11-10T01:30:00Z", now, SP)).toBe("22:30");
  });
  it("says amanhã when the local day is tomorrow, even if UTC is the same day", () => {
    expect(formatKickoffShort("2026-11-10T03:15:00Z", now, SP)).toBe("amanhã 00:15");
    expect(formatKickoffShort("2026-11-10T16:00:00Z", now, SP)).toBe("amanhã 13:00");
  });
  it("shows dd/mm after tomorrow", () => {
    expect(formatKickoffShort("2026-11-11T03:15:00Z", now, SP)).toBe("11/11 00:15");
  });
  it("uses the given zone, not UTC", () => {
    expect(formatKickoffShort("2026-11-10T01:30:00Z", now, "UTC")).toBe("amanhã 01:30");
  });
  it("is honest about a missing kickoff", () => {
    expect(formatKickoffShort(null, now, SP)).toBe("—");
    expect(formatKickoffShort("nope", now, SP)).toBe("—");
  });
});
