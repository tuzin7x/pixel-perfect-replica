import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/** Read-only progress, explicitly restricted to CS2 Intelligence admins. */
export const get2026ArchiveStatus=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context})=>{
    const {data:allowed,error:roleError}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(roleError||!allowed)throw new Error("Acesso restrito a administradores.");
    const {supabaseAdmin:db}=await import("@/integrations/supabase/client.server");
    const [latest,succeeded,countResponse,oldest]=await Promise.all([
      db.from("data_sync_logs").select("started_at,status,error_message")
        .eq("source_id","pandascore").eq("job_type","scheduled_history_2026")
        .order("started_at",{ascending:false}).limit(1).maybeSingle(),
      db.from("data_sync_logs").select("started_at,details")
        .eq("source_id","pandascore").eq("job_type","scheduled_history_2026")
        .eq("status","success").order("started_at",{ascending:false})
        .limit(1).maybeSingle(),
      db.from("matches").select("id",{count:"exact",head:true})
        .eq("status","finished")
        .gte("scheduled_at","2026-01-01T00:00:00.000Z")
        .lt("scheduled_at","2027-01-01T00:00:00.000Z"),
      db.from("matches").select("scheduled_at")
        .eq("status","finished")
        .gte("scheduled_at","2026-01-01T00:00:00.000Z")
        .lt("scheduled_at","2027-01-01T00:00:00.000Z")
        .order("scheduled_at",{ascending:true}).limit(1).maybeSingle(),
    ]);
    if(latest.error||succeeded.error||countResponse.error||oldest.error)
      throw new Error("Não foi possível verificar o histórico de 2026.");
    const raw=succeeded.data?.details;
    const details=raw&&typeof raw==="object"&&!Array.isArray(raw)
      ?raw as Record<string,unknown>:{};
    const safeNumber=(n:unknown):number|null=>
      typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?n:null;
    return {
      completed:details.historyExhausted===true,
      latestStatus:latest.data?.status??"not_started",
      latestError:latest.data?.status==="error"?
        (latest.data.error_message??"Erro não detalhado"):null,
      lastRunAt:latest.data?.started_at??null,
      lastSuccessAt:succeeded.data?.started_at??null,
      lastPage:safeNumber(details.historyPage),
      lastBatchPages:safeNumber(details.historyPagesFetched),
      lastBatchSourceRows:safeNumber(details.historySourceRows),
      lastBatchValid:safeNumber(details.historyEligible),
      lastBatchUndated:safeNumber(details.historyUndated),
      finished2026Count:countResponse.count??0,
      oldest2026Date:oldest.data?.scheduled_at??null,
    };
  });
