import { describe, expect, it } from "vitest";
import { dayKey, formatDate, formatDateTime, formatDay, isCivilDate } from "./format";

/** D3 (Analista Esportivo v1): a bare "AAAA-MM-DD" (Valve VRS `published_on`) is a civil
 * date. Parsed as an instant it is UTC midnight, i.e. 21:00 of the previous day in BRT. */
describe("datas sem hora são datas civis, sem fuso", () => {
  it("recognises bare dates only", () => {
    expect(isCivilDate("2026-11-02")).toBe(true);
    expect(isCivilDate("2026-11-02T00:00:00Z")).toBe(false);
    expect(isCivilDate(null)).toBe(false);
  });
  it("formatDateTime shows the same day, without a time", () => {
    expect(formatDateTime("2026-11-02", "America/Sao_Paulo")).toBe("02 de nov.");
    expect(formatDateTime("2026-11-02", "Asia/Tokyo")).toBe("02 de nov.");
    // Instants keep the zone conversion.
    expect(formatDateTime("2026-11-02T00:00:00Z", "America/Sao_Paulo")).toBe("01 de nov., 21:00");
  });
  it("formatDate and dayKey keep the civil day in every zone", () => {
    for (const tz of ["America/Sao_Paulo", "America/Los_Angeles", "UTC", "Pacific/Kiritimati"]) {
      expect(formatDate("2026-11-02", tz)).toBe("02/11/2026");
      expect(dayKey("2026-11-02", tz)).toBe("2026-11-02");
      expect(formatDay("2026-11-02", tz)).toBe("02/11/2026");
    }
    expect(formatDate("2026-11-02T01:00:00Z", "America/Sao_Paulo")).toBe("01/11/2026");
    expect(formatDate(null)).toBe("—");
  });
});
