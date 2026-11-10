import { describe, expect, it, vi } from "vitest";
import { surviveDisconnect } from "./keep-alive";

describe("surviveDisconnect", () => {
  it("hands the work to waitUntil and still returns its result", async () => {
    const waitUntil = vi.fn();
    await expect(surviveDisconnect(Promise.resolve(7), waitUntil)).resolves.toBe(7);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
  });
  it("the registered promise never rejects, the caller still sees the error", async () => {
    const waitUntil = vi.fn();
    const work = Promise.reject(new Error("falhou"));
    await expect(surviveDisconnect(work, waitUntil)).rejects.toThrow("falhou");
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
  });
  it("works without a Worker context and with a waitUntil that throws", async () => {
    await expect(surviveDisconnect(Promise.resolve("ok"), null)).resolves.toBe("ok");
    await expect(surviveDisconnect(Promise.resolve("ok"), () => { throw new Error("sem contexto"); })).resolves.toBe("ok");
  });
});
