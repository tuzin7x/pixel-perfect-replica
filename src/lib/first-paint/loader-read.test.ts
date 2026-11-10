/**
 * Loader read of the Painel and of the match page (performance v2, 2026-11-10).
 *
 * R32: a repeat visit renders at once from the saved query cache and refreshes in the
 * background; the network is not awaited. Only while the SERVER's first screen is really on
 * screen (newer than the saved copy) does the page wait for a fresh read, and a failed read
 * still falls back to the saved copy.
 */
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endFirstPaintBoot, firstPaintOnScreen, resetFirstPaintBootForTests } from "./holder";
import { loaderRead } from "./loader-read";

const KEY = ["matches"] as const;
const SAVED = [{ id: "salvo" }];
const FRESH = [{ id: "novo" }];

/** The app's defaults (router.tsx), without the retry so a failing read ends at once. */
const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
/** A copy restored from the saved cache: it keeps the time it was read at (query-persist.ts). */
const restore = (qc: QueryClient, ageMs: number) => qc.setQueryData(KEY, SAVED, { updatedAt: Date.now() - ageMs });
const query = (queryFn: () => Promise<unknown>) => ({ queryKey: KEY, queryFn, staleTime: 30_000 });

/** The document as the server sent it: the slot, with or without the first screen inside. */
function serverSlot(inner: string) {
  document.body.innerHTML = `<div data-7x-first-paint="">${inner}</div>`;
}
const FIRST_SCREEN = '<!--$--><section class="hud-backdrop">BoyBand 69,4%</section><!--/$-->';

beforeEach(() => { document.body.innerHTML = ""; window.history.replaceState({}, "", "/"); resetFirstPaintBootForTests(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("loaderRead without the server's first screen (the path of before)", () => {
  it("a repeat visit uses the saved copy, however old, without waiting for the network", async () => {
    for (const slot of [null, "", '<!--$?--><template id="B:0"></template><!--/$-->']) {
      document.body.innerHTML = "";
      resetFirstPaintBootForTests();
      if (slot !== null) serverSlot(slot);
      expect(firstPaintOnScreen()).toBe(false);
      const qc = client();
      restore(qc, 6 * 3600_000);
      const read = vi.fn(async () => FRESH);
      expect(await loaderRead(qc, query(read)), String(slot)).toBe(SAVED);
      expect(read, String(slot)).not.toHaveBeenCalled();
    }
  });

  it("a first visit (nothing saved) reads once", async () => {
    const read = vi.fn(async () => FRESH);
    expect(await loaderRead(client(), query(read))).toBe(FRESH);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("once the first page mounted or the visitor navigated, the saved copy is used again", async () => {
    serverSlot(FIRST_SCREEN);
    expect(firstPaintOnScreen()).toBe(true);
    endFirstPaintBoot();
    const qc = client();
    restore(qc, 6 * 3600_000);
    const read = vi.fn(async () => FRESH);
    expect(await loaderRead(qc, query(read))).toBe(SAVED);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("loaderRead while the server's first screen is on screen", () => {
  beforeEach(() => { serverSlot(FIRST_SCREEN); });

  it("waits for a fresh read instead of putting an older saved copy over newer markup", async () => {
    expect(firstPaintOnScreen()).toBe(true);
    const qc = client();
    restore(qc, 6 * 3600_000);
    const read = vi.fn(async () => FRESH);
    expect(await loaderRead(qc, query(read))).toEqual(FRESH);
    expect(read).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(KEY)).toEqual(FRESH);
  });

  it("the query's own staleTime decides: a copy still fresh is used without a request", async () => {
    const qc = client();
    restore(qc, 5_000);
    const read = vi.fn(async () => FRESH);
    expect(await loaderRead(qc, query(read))).toBe(SAVED);
    expect(read).not.toHaveBeenCalled();
  });

  it("falls back to the saved copy when the fresh read fails", async () => {
    const qc = client();
    restore(qc, 6 * 3600_000);
    const read = vi.fn(async () => { throw new Error("rede fora"); });
    expect(await loaderRead(qc, query(read))).toBe(SAVED);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("with nothing saved a failed read is the page's error, as before", async () => {
    const read = vi.fn(async () => { throw new Error("rede fora"); });
    await expect(loaderRead(client(), query(read))).rejects.toThrow("rede fora");
  });
});
