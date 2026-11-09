/**
 * Bug hunt 2026-11-09: `/partidas/not-a-uuid` sent the malformed id to PostgREST
 * (400, code 22P02 "invalid input syntax for type uuid") and the route loader threw,
 * so the page showed the root error screen instead of "Partida não encontrada".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const from = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (...a: unknown[]) => from(...a) } }));

import { isMatchId, matchQuery } from "./queries";

const run = (id: string) => (matchQuery(id).queryFn as unknown as () => Promise<unknown>)();
/** PostgREST answer for one fixture read. */
function answer(result: { data: unknown; error: unknown }) {
  const b: any = { select: () => b, eq: () => b, maybeSingle: async () => result };
  from.mockReturnValue(b);
}

beforeEach(() => from.mockReset());

describe("matchQuery with a malformed id", () => {
  it("answers 'not found' (null) without querying the database", async () => {
    // What PostgREST really answers for a non-uuid id (plain object, not an Error).
    answer({ data: null, error: { code: "22P02", details: null, hint: null, message: 'invalid input syntax for type uuid: "not-a-uuid"' } });
    await expect(run("not-a-uuid")).resolves.toBeNull();
    await expect(run("123")).resolves.toBeNull();
    await expect(run("fa91ac50-ad33-496a-be41-7c1aeb0a7a0")).resolves.toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it("still reads a well-formed id and still throws a real database error", async () => {
    const id = "fa91ac50-ad33-496a-be41-7c1aeb0a7a02";
    answer({ data: { id }, error: null });
    await expect(run(id)).resolves.toEqual({ id });
    expect(from).toHaveBeenCalledWith("matches");
    const dbError = { code: "57014", message: "canceling statement due to statement timeout" };
    answer({ data: null, error: dbError });
    await expect(run(id.toUpperCase())).rejects.toBe(dbError);
  });

  it("isMatchId accepts only a full uuid", () => {
    expect(isMatchId("00000000-0000-0000-0000-000000000000")).toBe(true);
    expect(isMatchId("FA91AC50-AD33-496A-BE41-7C1AEB0A7A02")).toBe(true);
    expect(isMatchId("")).toBe(false);
    expect(isMatchId("fa91ac50-ad33-496a-be41-7c1aeb0a7a02 or 1=1")).toBe(false);
  });
});
