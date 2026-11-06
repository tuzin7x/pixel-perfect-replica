import { createServerFn } from "@tanstack/react-start";

export type PublicLedgerDay = { day: string; opinions_count: number; digest: string; prev_chain: string; chain: string; sealed_at: string };

/** Public (no sign-in): the sealed, chained daily digests of recorded picks. */
export const getPublicLedger = createServerFn({ method: "GET" }).handler(async (): Promise<PublicLedgerDay[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { publicLedger } = await import("@/lib/ledger-digest.server");
  return publicLedger(supabaseAdmin, 120);
});
