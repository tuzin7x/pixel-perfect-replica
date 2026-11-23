import { describe, expect, it } from "vitest";
import {
  qualifyTerminalNotice, terminalWalletNotification, TERMINAL_NOTICE_POLICY,
  type StoredMovementAlert,
} from "./terminal-alert-notifications";

const now = Date.parse("2026-11-22T19:30:00Z");
const id = "123e4567-e89b-12d3-a456-426614174000";
const condition_id = `0x${"a".repeat(64)}`;
const detected_at = new Date(now - 20_000).toISOString();
function entry(fields: Partial<StoredMovementAlert> = {}, details: Record<string, unknown> = {}) {
  return {
    id, condition_id, wallet_id: "wallet-1", score: 85, detected_at,
    details: {
      scoreVersion: "wallet-movement-v2",
      movementKind: "large-buy",
      movementUsd: 8_500,
      tradeCount: 1,
      transactionCount: 1,
      lastTradeAt: new Date(now - 35_000).toISOString(),
      providerPageTruncated: false,
      evidenceScope: "current_provider_window",
      ...details,
    },
    ...fields,
  } satisfies StoredMovementAlert;
}

describe("terminal wallet alert notification gate", () => {
  it("accepts a fresh verified high-magnitude recorded movement", () => {
    const alert = qualifyTerminalNotice(entry(), now);
    expect(alert).toMatchObject({
      id, conditionId: condition_id, walletId: "wallet-1",
      kind: "large-buy", score: 85, movementUsd: 8_500, detail: "Compra grande",
    });
    const a = terminalWalletNotification(alert!, { address: "0x" + "1".repeat(40), alias: "Carteira A" }, "Equipe A x B");
    expect(a).toMatchObject({
      kind: "system", link: "/pro-terminal/anomaly",
      dedupe_key: `terminal:${TERMINAL_NOTICE_POLICY}:${id}`,
    });
    expect(a.body).toContain("Carteira A");
    expect(a.body).toContain("não chance de vitória");
    expect(a.title.length).toBeLessThanOrEqual(120);
    expect(a.body.length).toBeLessThanOrEqual(400);
  });

  it("never generates a notice from an old replay, future event, incomplete page or missing evidence", () => {
    expect(qualifyTerminalNotice(entry({ detected_at: new Date(now - 16 * 60_000).toISOString() }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { lastTradeAt: new Date(now - 16 * 60_000).toISOString() }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { lastTradeAt: new Date(now + 120_000).toISOString() }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { providerPageTruncated: true }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { transactionCount: 0 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { tradeCount: 0 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { scoreVersion: "unknown" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { evidenceScope: "guessed" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ details: null }), now)).toBeNull();
  });

  it("does not alert on an arbitrary $1k fill or weak score, and respects evidence thresholds", () => {
    expect(qualifyTerminalNotice(entry({ score: 60 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { movementUsd: 999 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ score: 58 }, { movementKind: "side-switch", transactionCount: 2 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ score: 62 }, { movementKind: "side-switch", transactionCount: 2 }), now)?.kind).toBe("side-switch");
    expect(qualifyTerminalNotice(entry({ score: 78 }, { movementKind: "burst", transactionCount: 2 }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ score: 78 }, { movementKind: "burst", transactionCount: 3 }), now)?.kind).toBe("burst");
  });

  it("refuses a missing wallet, malformed condition or unknown anomaly kind", () => {
    expect(qualifyTerminalNotice(entry({ wallet_id: null }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ condition_id: "unverified" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({ id: "arbitrary" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { movementKind: "insider" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { movementKind: "__proto__" }), now)).toBeNull();
    expect(qualifyTerminalNotice(entry({}, { movementKind: "constructor" }), now)).toBeNull();
  });

  it("keeps one stable dedupe key even if the notification is built on a retry", () => {
    const alert = qualifyTerminalNotice(entry(), now)!;
    const wallet = { address: "0x" + "2".repeat(40), alias: null };
    const a = terminalWalletNotification(alert, wallet, "Equipe A x B");
    const b = terminalWalletNotification(alert, wallet, "Equipe A x B");
    expect(a).toEqual(b);
    expect(a.link).not.toContain("#");
    expect(a.dedupe_key).toContain(id);
  });
});
