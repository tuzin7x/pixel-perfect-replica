import { createServerFn } from "@tanstack/react-start";
import type { PublicChainDay } from "@/lib/engine/ledger-digest";

export type PublicLedgerDay = { day: string; opinions_count: number; digest: string; prev_chain: string; chain: string; sealed_at: string };
export type { PublicChainDay };

/** Public (no sign-in): the sealed, chained daily digests of recorded picks. */
export const getPublicLedger = createServerFn({ method: "GET" }).handler(async (): Promise<PublicLedgerDay[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { publicLedger } = await import("@/lib/ledger-digest.server");
  return publicLedger(supabaseAdmin, 120);
});

/** Public (no sign-in): the sealed, chained daily digests of RESULTS (second chain). */
export const getPublicOutcomeLedger = createServerFn({ method: "GET" }).handler(async (): Promise<PublicChainDay[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { publicOutcomeLedger } = await import("@/lib/ledger-digest.server");
  return publicOutcomeLedger(supabaseAdmin, 120);
});

/** Public (no sign-in): the pick chain v2 (each line also hashes the frozen inputs JSON). */
export const getPublicLedgerV2 = createServerFn({ method: "GET" }).handler(async (): Promise<PublicChainDay[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { publicLedgerV2 } = await import("@/lib/ledger-digest.server");
  return publicLedgerV2(supabaseAdmin, 120);
});
