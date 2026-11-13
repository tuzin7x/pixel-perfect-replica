import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/**
 * Pick explanation (audit 2026-11-13). Deterministic and free: built by `buildPickReport` from the
 * OFFICIAL recorded opinion (`pregame_opinions`, the same row the screen renders as the frozen pick),
 * never from a fresh re-analysis, so it cannot explain another side or abstention. No LLM and no paid
 * gateway: a future LLM may only re-word these facts, optionally, with explicit authorisation,
 * budget, cache and this text as fallback. It never computes a chance, chooses a team or a gate.
 */
export const explainPick=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchId:string})=>{
    if(typeof input?.matchId!=="string"||!/^[0-9a-f-]{36}$/i.test(input.matchId))
      throw new Error("Partida inválida.");
    return {matchId:input.matchId};
  })
  .handler(async({context,data})=>{
    const db:any=context.supabase;
    const [{data:m,error:me},{data:ops,error:oe}]=await Promise.all([
      db.from("matches").select("id,status,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
        .eq("id",data.matchId).maybeSingle(),
      db.from("pregame_opinions").select("match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at,kind,basis,outcome,inputs,summary,evidence,evidence_level,reference_odds,reference_odds_source,reference_odds_captured_at,void_detail")
        .eq("match_id",data.matchId).order("recorded_at",{ascending:true}).limit(1),
    ]);
    if(me||oe)throw new Error("Falha ao ler o palpite registrado.");
    if(!m)return {text:null as string|null,reason:"Partida não encontrada.",report:null};
    const {buildPickReport}=await import("@/lib/engine/pick-report");
    const report=buildPickReport(ops?.[0]??null,{id:m.id,team1_id:m.team1_id,team2_id:m.team2_id,
      team1Name:m.team1?.name??"Time 1",team2Name:m.team2?.name??"Time 2",status:m.status,scheduled_at:m.scheduled_at},Date.now());
    return {text:report.paragraphs.join("\n\n"),reason:null,report};
  });
