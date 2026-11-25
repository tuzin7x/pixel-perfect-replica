import { describe, expect, it } from "vitest";
import { bigBetsToNotify, bigBetText, noticeReason, type BigBetTrade } from "./big-bet-alerts";

const NOW = Date.parse("2026-11-25T12:00:00Z");
const D = 86_400_000;
const t = (o: Partial<BigBetTrade>): BigBetTrade => ({ id: "a", side: "BUY", usd: 1317, price: 0.78, outcome: "Milk", wallet: "0x1234567890abcdef1234567890abcdef12345678",
  market: "Map 2 Winner", match: "FlyQuest RED x Milk", matchId: "m", prevUsd: 450, totalUsd: 1767, ts: NOW, elite: false, joinedAt: NOW - 900 * D, ...o });

describe("Windows notices (owner 2026-11-25)", () => {
  it("bets of US$ 1,000+, elite wallets and new accounts; nothing under US$ 100, no sells", () => {
    expect(noticeReason(t({}), NOW)).toBe("grande");
    expect(noticeReason(t({ usd: 999 }), NOW)).toBeNull();
    expect(noticeReason(t({ usd: 150, elite: true }), NOW)).toBe("elite");
    expect(noticeReason(t({ usd: 150, joinedAt: NOW - 21 * D }), NOW)).toBe("nova");
    expect(noticeReason(t({ usd: 99, joinedAt: NOW - 21 * D }), NOW)).toBeNull();
    expect(noticeReason(t({ side: "SELL", usd: 5000 }), NOW)).toBeNull();
  });
  it("only movements after the page opened and not shown yet; a late profile still gets its notice", () => {
    const list = [t({ id: "old", ts: NOW - 60_000 }), t({ id: "a" }), t({ id: "b", usd: 200 }), t({ id: "c", usd: 200, elite: true }), t({ id: "d" })];
    expect(bigBetsToNotify(list, new Set(["d"]), NOW - 1000, NOW).map((x) => x.id)).toEqual(["a", "c"]);
  });
  it("text like the example: who, value, team, price, market, position, account age", () => {
    const x = bigBetText(t({ joinedAt: NOW - 21 * D }), "MAPA 2", NOW);
    expect(x.title).toBe("Conta nova apostou US$ 1.317 em Milk a 78¢");
    expect(x.body).toContain("FlyQuest RED x Milk · MAPA 2");
    expect(x.body).toContain("Anterior no mercado: US$ 450 · Total após compra: US$ 1.767");
    expect(x.body).toContain("Carteira 0x1234…5678 · conta de 21 dias");
    expect(bigBetText(t({}), "MAPA 2", NOW).title).toBe("Aposta de US$ 1.317 em Milk a 78¢");
  });
});
