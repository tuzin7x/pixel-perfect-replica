import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Admin overview of the ML platform: registry, runs, latest prospective evaluation. */
export const getMlOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const db: any = context.supabase;
    const [versions, runs, evalRun] = await Promise.all([
      db.from("ml_model_versions").select("version,family,status,created_at,status_changed_at,status_reason,metrics,code_sha,data_cutoff_at")
        .order("created_at", { ascending: false }).limit(30),
      db.from("ml_runs").select("kind,status,started_at,finished_at,error_message,github_run_id,details->registered,details->recorded,details->rejected,details->applied")
        .order("started_at", { ascending: false }).limit(25),
      db.from("ml_runs").select("started_at,details").eq("kind", "evaluate").eq("status", "success").order("started_at", { ascending: false }).limit(1),
    ]);
    if (versions.error?.code === "42P01" || versions.error?.code === "PGRST205") return { available: false as const };
    if (versions.error || runs.error) throw new Error("Falha ao ler a plataforma de ML.");
    return { available: true as const, versions: versions.data ?? [], runs: runs.data ?? [],
      evaluation: evalRun.data?.[0] ? { at: evalRun.data[0].started_at, summary: evalRun.data[0].details?.summary ?? {},
        familySummary: evalRun.data[0].details?.familySummary ?? {} } : null };
  });
