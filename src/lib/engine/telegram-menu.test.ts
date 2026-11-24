import { describe, expect, it } from "vitest";
import { DEFAULT_TG_PREFS, applyCallback, categoryOf, menuKeyboard, menuText, sanitizePrefs, wants } from "./telegram-menu";

const NOW = 1_800_000_000_000;

describe("telegram menu", () => {
  it("maps every site alert to a category", () => {
    expect(categoryOf({ kind: "suspeita", key: "fix:m:alta" })).toBe("fix");
    expect(categoryOf({ kind: "coleta", key: "aprovacao:u" })).toBe("contas");
    expect(categoryOf({ kind: "coleta", key: "coletor:parado:1" })).toBe("sistema");
    expect(categoryOf({ kind: "copytrade", key: "real:1:filled" })).toBe("ordens");
  });
  it("filters by category, level and pause", () => {
    const fix = { kind: "suspeita", key: "fix:m:alta", priority: 2 };
    expect(wants(DEFAULT_TG_PREFS, fix, NOW)).toBe(true);
    expect(wants({ ...DEFAULT_TG_PREFS, level: 1 }, fix, NOW)).toBe(false);
    expect(wants({ ...DEFAULT_TG_PREFS, cats: { ...DEFAULT_TG_PREFS.cats, fix: false } }, fix, NOW)).toBe(false);
    expect(wants({ ...DEFAULT_TG_PREFS, muteUntil: NOW + 1 }, fix, NOW)).toBe(false);
    expect(wants(DEFAULT_TG_PREFS, { kind: "entrada", key: "entrada:1", priority: 3 }, NOW)).toBe(false); // off by default
  });
  it("buttons toggle, change the level and pause", () => {
    const p = applyCallback(DEFAULT_TG_PREFS, "t:fix", NOW)!;
    expect(p.cats.fix).toBe(false);
    expect(applyCallback(p, "l:3", NOW)!.level).toBe(3);
    expect(applyCallback(p, "m:60", NOW)!.muteUntil).toBe(NOW + 3_600_000);
    expect(applyCallback(p, "m:0", NOW)!.muteUntil).toBe(0);
    expect(applyCallback(p, "x:1", NOW)).toBeNull();
    expect(applyCallback(p, "t:hack", NOW)).toBeNull();
  });
  it("menu shows the state and every button fits Telegram's 64-byte callback limit", () => {
    expect(menuText(DEFAULT_TG_PREFS, NOW)).toMatch(/6 de 7/);
    for (const row of menuKeyboard({ ...DEFAULT_TG_PREFS, muteUntil: NOW + 1 }, NOW)) for (const b of row) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
    expect(sanitizePrefs({ level: 9, cats: { fix: "x" } })).toEqual(DEFAULT_TG_PREFS);
  });
});
