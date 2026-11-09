import { describe, expect, it } from "vitest";
import { missingVoidDetailColumn, updatePendingOpinion } from "./void-audit.server";

function fakeDb(failFirstWith: { code: string; message: string } | null) {
  const patches: Record<string, unknown>[] = [];
  const db = {
    from: () => ({
      update: (p: Record<string, unknown>) => {
        patches.push(p);
        const chain = { eq: () => chain, select: async () => (failFirstWith && patches.length === 1
          ? { data: null, error: failFirstWith } : { data: [{ id: "x" }], error: null }) };
        return chain;
      },
    }),
  };
  return { db, patches };
}

const audit = { reason: "kickoff_changed", seen_scheduled_at: "2026-11-09T18:00:00.000Z", seen_status: "finished", seen_at: "2026-11-09T21:00:00.000Z" };

describe("updatePendingOpinion", () => {
  it("stores the void audit with the void outcome", async () => {
    const { db, patches } = fakeDb(null);
    const r = await updatePendingOpinion(db, "x", { outcome: "void" }, audit);
    expect(r.data).toEqual([{ id: "x" }]);
    expect(patches).toEqual([{ outcome: "void", void_detail: audit }]);
  });
  it("retries without the field while migration 0065 is not applied", async () => {
    const { db, patches } = fakeDb({ code: "PGRST204", message: "Could not find the 'void_detail' column" });
    const r = await updatePendingOpinion(db, "x", { outcome: "void" }, audit);
    expect(r.error).toBeNull();
    expect(patches).toEqual([{ outcome: "void", void_detail: audit }, { outcome: "void" }]);
  });
  it("never adds the field to a won/lost settlement", async () => {
    const { db, patches } = fakeDb(null);
    await updatePendingOpinion(db, "x", { outcome: "won" }, null);
    expect(patches).toEqual([{ outcome: "won" }]);
  });
  it("does not treat other errors as a missing column", () => {
    expect(missingVoidDetailColumn({ code: "P0001", message: "Resultado do palpite já liquidado." })).toBe(false);
    expect(missingVoidDetailColumn(null)).toBe(false);
  });
});
