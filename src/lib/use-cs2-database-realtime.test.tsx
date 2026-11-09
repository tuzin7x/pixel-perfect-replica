import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

type Handler = () => void;
const channels: Array<{ handlers: Map<string, Handler[]>; status: (s: string) => void; removed: boolean }> = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: () => {
      const entry = { handlers: new Map<string, Handler[]>(), status: (_s: string) => {}, removed: false };
      const ch: any = {
        on: (_t: string, f: { table: string }, h: Handler) => {
          entry.handlers.set(f.table, [...(entry.handlers.get(f.table) ?? []), h]); return ch;
        },
        subscribe: (cb: (s: string) => void) => { entry.status = cb; return ch; },
      };
      entry.status = () => {};
      channels.push(entry);
      (ch as any).__entry = entry;
      return ch;
    },
    removeChannel: (ch: any) => { ch.__entry.removed = true; return Promise.resolve("ok"); },
  },
}));

import { flushDelay, FLUSH_MIN_GAP_MS, HIDDEN_RELEASE_MS, useCs2DatabaseRealtime } from "./use-cs2-database-realtime";

let visibility: DocumentVisibilityState = "visible";
const setVisibility = (v: DocumentVisibilityState) => {
  visibility = v;
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("Realtime load limits", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    channels.length = 0;
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("flushes the first change quickly and then at most once per 15 s", () => {
    expect(flushDelay(1_000, null)).toBe(700);
    expect(flushDelay(10_000, 0)).toBe(FLUSH_MIN_GAP_MS - 10_000);
    expect(flushDelay(60_000, 0)).toBe(700);
  });

  it("coalesces a burst of sync UPDATEs into few invalidations and releases the channel when hidden", async () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    renderHook(() => useCs2DatabaseRealtime("user-1"), { wrapper });
    expect(channels).toHaveLength(1);
    const first = channels[0]!;
    act(() => first.status("SUBSCRIBED"));
    act(() => { vi.advanceTimersByTime(800); });
    const afterSubscribe = spy.mock.calls.length;
    expect(afterSubscribe).toBeGreaterThan(0);
    // 120 match UPDATEs over 30 s (one every 250 ms): at most 2 flushes, not 120.
    const flushesBefore = spy.mock.calls.length;
    let waves = 0, prev = spy.mock.calls.length;
    for (let i = 0; i < 120; i++) {
      act(() => { first.handlers.get("matches")![1]!(); vi.advanceTimersByTime(250); });
      if (spy.mock.calls.length !== prev) { waves++; prev = spy.mock.calls.length; }
    }
    act(() => { vi.advanceTimersByTime(FLUSH_MIN_GAP_MS); });
    if (spy.mock.calls.length !== prev) waves++;
    expect(spy.mock.calls.length).toBeGreaterThan(flushesBefore);
    expect(waves).toBeLessThanOrEqual(3);
    // Hidden briefly: channel kept. Hidden for longer: released, no new channel.
    act(() => setVisibility("hidden"));
    act(() => { vi.advanceTimersByTime(HIDDEN_RELEASE_MS - 1_000); });
    act(() => setVisibility("visible"));
    expect(first.removed).toBe(false);
    act(() => setVisibility("hidden"));
    act(() => { vi.advanceTimersByTime(HIDDEN_RELEASE_MS + 1); });
    expect(first.removed).toBe(true);
    expect(channels).toHaveLength(1);
    // Back to visible: re-subscribes and refreshes every watched table.
    spy.mockClear();
    act(() => setVisibility("visible"));
    expect(channels).toHaveLength(2);
    act(() => channels[1]!.status("SUBSCRIBED"));
    act(() => { vi.advanceTimersByTime(FLUSH_MIN_GAP_MS + 1); });
    const keys = spy.mock.calls.map((c) => JSON.stringify((c[0] as any).queryKey));
    expect(keys).toContain(JSON.stringify(["match_maps"]));
    expect(keys).toContain(JSON.stringify(["team_statistics"]));
    expect(keys).toContain(JSON.stringify(["matches"]));
  });
});
