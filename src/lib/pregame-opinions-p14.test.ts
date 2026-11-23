import { describe, expect, it } from "vitest";
import { P14_PICKS_PAUSED, recordPregameOpinions } from "@/lib/pregame-opinions.server";

// p14 (owner, 2026-11-23): the old pick bot is paused; the recorder must not even read the fixtures.
describe("p14 pauses the pick recorder", () => {
  it("records nothing and touches no table while paused", async () => {
    expect(P14_PICKS_PAUSED).toBe(true);
    const db = new Proxy(
      {},
      {
        get: () => {
          throw new Error("db must not be used while paused");
        },
      },
    ) as Parameters<typeof recordPregameOpinions>[0];
    await expect(recordPregameOpinions(db, Date.now())).resolves.toEqual({
      recorded: 0,
      checked: 0,
      paused: true,
    });
  });
});
