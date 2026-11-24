import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  inspectTerminalMarket,
  verifyTerminalArchivedLinks,
  verifyTerminalLinks,
} from "./pro-terminal.functions";
import {
  evaluateTerminalSignalHistory,
  inspectTerminalMoneyMove,
  listTerminalSignals,
  recordTerminalSignal,
} from "./terminal-signals.functions";

const readers = vi.hoisted(() => ({
  verify: vi.fn(),
  archive: vi.fn(),
  inspect: vi.fn(),
  listSignals: vi.fn(),
  recordSignal: vi.fn(),
  moneyMove: vi.fn(),
  evaluate: vi.fn(),
  privilegedClient: {},
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn() {
    const builder = {
      middleware: () => builder,
      validator: () => builder,
      handler: (run: unknown) => run,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/approved-auth", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: readers.privilegedClient,
}));
vi.mock("./terminal-market-links.server", () => ({ readVerifiedTerminalLinks: readers.verify }));
vi.mock("./terminal-market-archive.server", () => ({ readArchivedTerminalLinks: readers.archive }));
vi.mock("./terminal-market-evidence.server", () => ({
  readTerminalMarketEvidence: readers.inspect,
}));
vi.mock("./terminal-signals.server", () => ({
  readTerminalSignals: readers.listSignals,
  captureTerminalInitialSignal: readers.recordSignal,
  readTerminalMoneyMove: readers.moneyMove,
  readTerminalSignalEvaluation: readers.evaluate,
}));

const matchId = "e17f3b34-cd42-47ce-970a-ca877e00b195";
const inputFor = (admin: boolean, error: unknown = null) => ({
  context: {
    // A confirmed admin is remembered 60 s per user id (assertTerminalAdmin), so denied cases use another id.
    userId: admin && !error ? "authenticated-admin" : "authenticated-user",
    supabase: { rpc: vi.fn().mockResolvedValue({ data: admin, error }) },
  },
  data: matchId,
});
type RuntimeHandler = (input: ReturnType<typeof inputFor>) => Promise<unknown>;
const verify = verifyTerminalLinks as unknown as RuntimeHandler;
const archive = verifyTerminalArchivedLinks as unknown as (
  input: Omit<ReturnType<typeof inputFor>, "data"> & { data: string[] },
) => Promise<unknown>;
const inspect = inspectTerminalMarket as unknown as RuntimeHandler;
const signalList = listTerminalSignals as unknown as RuntimeHandler;
const recordSignal = recordTerminalSignal as unknown as RuntimeHandler;
const moneyMove = inspectTerminalMoneyMove as unknown as RuntimeHandler;
const evaluate = evaluateTerminalSignalHistory as unknown as (
  input: Omit<ReturnType<typeof inputFor>, "data"> & { data: 30 },
) => Promise<unknown>;

beforeEach(() => vi.clearAllMocks());

describe("Terminal server authorization", () => {
  it.each([
    [false, null],
    [true, new Error("role check unavailable")],
  ])(
    "denies market reads before accessing their data when admin is unconfirmed",
    async (admin, error) => {
      const input = inputFor(admin, error);
      await expect(verify(input)).rejects.toThrow("Acesso restrito a administradores.");
      await expect(inspect(input)).rejects.toThrow("Acesso restrito a administradores.");
      expect(input.context.supabase.rpc).toHaveBeenCalledWith("has_role", {
        _user_id: "authenticated-user",
        _role: "admin",
      });
      expect(readers.verify).not.toHaveBeenCalled();
      expect(readers.inspect).not.toHaveBeenCalled();
    },
  );

  it("passes the caller's scoped client to verified readers once the admin check succeeds", async () => {
    const input = inputFor(true);
    await verify(input);
    await inspect(input);
    expect(readers.verify).toHaveBeenCalledWith(input.context.supabase);
    expect(readers.inspect).toHaveBeenCalledWith(
      input.context.supabase,
      readers.privilegedClient,
      matchId,
    );
  });

  it("uses the authenticated admin's client for archived links and denies an ordinary account", async () => {
    const data = [`0x${"a".repeat(64)}`];
    await expect(archive({ ...inputFor(false), data })).rejects.toThrow("administradores");
    expect(readers.archive).not.toHaveBeenCalled();
    const input = inputFor(true);
    await archive({ ...input, data });
    expect(readers.archive).toHaveBeenCalledWith(input.context.supabase, data);
  });

  it("checks the admin role before signal reads, Money Move, or privileged capture", async () => {
    const nonAdmin = inputFor(false);
    for (const method of [signalList, recordSignal, moneyMove])
      await expect(method(nonAdmin)).rejects.toThrow("Acesso restrito a administradores.");
    expect(readers.listSignals).not.toHaveBeenCalled();
    expect(readers.recordSignal).not.toHaveBeenCalled();
    expect(readers.moneyMove).not.toHaveBeenCalled();

    const admin = inputFor(true);
    await recordSignal(admin);
    expect(readers.recordSignal).toHaveBeenCalledWith(
      admin.context.supabase,
      readers.privilegedClient,
      matchId,
    );
  });

  it("restricts signal evaluation to confirmed admins and uses the caller's RLS context", async () => {
    await expect(evaluate({ ...inputFor(false), data: 30 })).rejects.toThrow(
      "Acesso restrito a administradores.",
    );
    expect(readers.evaluate).not.toHaveBeenCalled();
    const admin = inputFor(true);
    await evaluate({ ...admin, data: 30 });
    expect(readers.evaluate).toHaveBeenCalledWith(admin.context.supabase, 30);
  });
});
