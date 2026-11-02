import {describe,expect,it} from "vitest";
import {missingBotLedgerSchema} from "./bot-ledger-errors";

describe("bot ledger database error classification",()=>{
  it("recognizes actual missing migration objects",()=>{
    expect(missingBotLedgerSchema({code:"42P01",message:'relation "bot_picks" does not exist'})).toBe(true);
    expect(missingBotLedgerSchema({code:"PGRST205",message:'Could not find table "bot_pick_reviews" in the schema cache'})).toBe(true);
    expect(missingBotLedgerSchema({code:"PGRST202",message:'Could not find function public.bot_winrate_metrics in the schema cache'})).toBe(true);
  });
  it("does not disguise permission or upstream failures as missing migrations",()=>{
    expect(missingBotLedgerSchema({code:"42501",message:'permission denied for table bot_picks'})).toBe(false);
    expect(missingBotLedgerSchema({code:"PGRST301",message:'JWT expired for bot_picks'})).toBe(false);
    expect(missingBotLedgerSchema({code:"42P01",message:'relation "teams" does not exist'})).toBe(false);
    expect(missingBotLedgerSchema({code:"PGRST202",message:'Could not find function public.other_function'})).toBe(false);
    expect(missingBotLedgerSchema(null)).toBe(false);
  });
});
