import { describe, expect, it, vi } from "vitest";
import { resetWorkerMemos, workerMemo } from "./worker-memo";

describe("workerMemo", () => {
  it("serves the value inside the TTL and reloads after it", async () => {
    const m = workerMemo<number>(1000);
    const load = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    expect(await m.get(load, 10_000)).toBe(1);
    expect(await m.get(load, 10_999)).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await m.get(load, 11_000)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("dedupes concurrent loads", async () => {
    const m = workerMemo<string>(1000);
    let resolve!: (v: string) => void;
    const load = vi.fn(() => new Promise<string>((r) => { resolve = r; }));
    const a = m.get(load, 1), b = m.get(load, 2);
    resolve("x");
    expect(await Promise.all([a, b])).toEqual(["x", "x"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("never caches a failure", async () => {
    const m = workerMemo<number>(1000);
    await expect(m.get(() => Promise.reject(new Error("db")), 1)).rejects.toThrow("db");
    expect(await m.get(() => Promise.resolve(7), 2)).toBe(7);
  });

  it("a clock that went backwards reloads instead of serving a value 'from the future'", async () => {
    const m = workerMemo<number>(1000);
    await m.get(() => Promise.resolve(1), 5000);
    expect(await m.get(() => Promise.resolve(2), 4000)).toBe(2);
  });

  it("resetWorkerMemos clears every memo", async () => {
    const m = workerMemo<number>(60_000);
    await m.get(() => Promise.resolve(1), 1);
    resetWorkerMemos();
    expect(m.peek(2)).toBeNull();
  });
});
