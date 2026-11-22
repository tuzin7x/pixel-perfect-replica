import { afterEach, describe, expect, it, vi } from "vitest";
import { readTerminalPublicPositions } from "./terminal-public-positions.server";

const conditionId = "0x" + "b".repeat(64);
const user = (char: string) => "0x" + char.repeat(40);
const pos = (wallet: string, index: number, token = String(index + 101)) => ({
  proxy_wallet: wallet,
  condition_id: conditionId,
  outcome_index: index,
  outcome: index === 0 ? "WBT" : "Phantom",
  token_id: token,
  current_size: 3000,
  current_value: 1200,
  redeemable: false,
  status: "OPEN",
});
const page = (data: unknown[], hasMore = false, cursor: string | null = null) => ({
  data, pagination: { has_more: hasMore, next_cursor: cursor },
});
const respond = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

afterEach(() => vi.unstubAllGlobals());

describe("v2 positions server adapter is bounded and read only", () => {
  it("queries only a validated public host, with no API tokens or secret headers", async () => {
    const wallet = user("a");
    const fetch = vi.fn().mockResolvedValue(respond(page([pos(wallet, 0), pos(wallet, 1)])));
    vi.stubGlobal("fetch", fetch);
    const snapshot = await readTerminalPublicPositions({ wallet, conditionId });
    expect(snapshot.status).toBe("complete");
    expect(snapshot.positions).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [input, init] = fetch.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin).toBe("https://data-api.polymarket.com");
    expect(url.pathname).toBe("/v2/positions");
    expect(url.searchParams.get("user")).toBe(wallet);
    expect(url.searchParams.get("condition")).toBe(conditionId);
    expect(url.searchParams.get("status")).toBe("OPEN");
    expect(url.searchParams.get("include_archived")).toBe("true");
    expect(init.headers).toEqual({ accept: "application/json" });
    expect((await readTerminalPublicPositions({ wallet, conditionId })).checkedAt)
      .toBe(snapshot.checkedAt);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("follows opaque cursor under the same user anchor without duplicating rows", async () => {
    const wallet = user("c");
    const fetch = vi.fn()
      .mockResolvedValueOnce(respond(page([pos(wallet, 0)], true, "cursor-a")))
      .mockResolvedValueOnce(respond(page([pos(wallet, 1)], false)));
    vi.stubGlobal("fetch", fetch);
    const result = await readTerminalPublicPositions({ wallet, conditionId });
    expect(result.status).toBe("complete");
    expect(result.pagesRead).toBe(2);
    expect(result.positions).toHaveLength(2);
    const next = new URL(String(fetch.mock.calls[1]![0]));
    expect(next.searchParams.get("cursor")).toBe("cursor-a");
    expect(next.searchParams.get("user")).toBe(wallet);
    expect(next.searchParams.get("condition")).toBe(conditionId);
    expect(next.searchParams.get("include_archived")).toBe("true");
  });

  it("fails closed when a source claims another page without a usable cursor", async () => {
    const wallet = user("d");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(page([], true))));
    const result = await readTerminalPublicPositions({ wallet, conditionId });
    expect(result.status).toBe("partial");
    expect(result.reason).toBe("pagination_cursor_missing_or_repeated");
  });

  it("rejects rate limiting instead of substituting a zero position", async () => {
    const wallet = user("e");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(readTerminalPublicPositions({ wallet, conditionId }))
      .rejects.toThrow("positions_public_api_429");
  });

  it("does not assign different result labels to the same outcome index", async () => {
    const wallet = user("9");
    const fetch = vi.fn()
      .mockResolvedValueOnce(respond(page([pos(wallet, 0, "111")], true, "cursor2")))
      .mockResolvedValueOnce(respond(page([
        { ...pos(wallet, 0, "222"), outcome: "Different team" },
      ], false)));
    vi.stubGlobal("fetch", fetch);
    const result = await readTerminalPublicPositions({ wallet, conditionId });
    expect(result.status).toBe("partial");
    expect(result.reason).toBe("conflicting_outcome_labels");
  });

  it("marks a duplicated outcome token as partial coverage", async () => {
    const wallet = user("f");
    const fetch = vi.fn()
      .mockResolvedValueOnce(respond(page([pos(wallet, 0)], true, "page2")))
      .mockResolvedValueOnce(respond(page([pos(wallet, 0)], false)));
    vi.stubGlobal("fetch", fetch);
    const result = await readTerminalPublicPositions({ wallet, conditionId });
    expect(result.status).toBe("partial");
    expect(result.reason).toBe("duplicate_position_token");
  });
});
