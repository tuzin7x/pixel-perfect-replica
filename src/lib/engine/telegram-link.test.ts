import { describe, expect, it } from "vitest";
import { makeLinkCode, readLinkCode } from "./telegram-link";

const sign = async (m: string) => { const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("k:" + m))); return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); };
const U = "f1ead688-1234-4abc-9def-0123456789ab";

describe("Telegram link code", () => {
  it("round-trips within 30 min, fits Telegram's start parameter", async () => {
    const c = await makeLinkCode(U, 1_795_000_000_000, sign);
    expect(c.length).toBeLessThanOrEqual(64);
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await readLinkCode(c, 1_795_000_000_000 + 10 * 60_000, sign)).toBe(U);
  });
  it("refuses an old, tampered or foreign code", async () => {
    const c = await makeLinkCode(U, 1_795_000_000_000, sign);
    expect(await readLinkCode(c, 1_795_000_000_000 + 31 * 60_000, sign)).toBeNull();
    expect(await readLinkCode(c.replace(/^f1/, "f2"), 1_795_000_000_000, sign)).toBeNull();
    expect(await readLinkCode("abc", 1_795_000_000_000, sign)).toBeNull();
  });
});
