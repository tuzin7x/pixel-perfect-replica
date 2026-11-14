import { createFileRoute } from "@tanstack/react-router";
import { authorizedCronRequest } from "@/lib/cron-oidc.server";

/** ML platform endpoint for the GitHub Actions workflow (OIDC only). */
export const Route = createFileRoute("/api/cron/ml")({
  server: { handlers: { POST: async ({ request }) => {
    if (!await authorizedCronRequest(request)) return Response.json({ error: "Não autorizado." }, { status: 401 });
    let body: any;
    try { body = await request.json(); } catch { return Response.json({ error: "JSON inválido." }, { status: 400 }); }
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const ml = await import("@/lib/ml-platform.server");
    const meta = { codeSha: body?.codeSha, runId: body?.runId };
    try {
      switch (body?.action) {
        case "dataset": {
          // Light refresh between stages of the same workflow run: only the parts a
          // register/evaluate can change (versions, upcoming fixtures, recorded rows).
          if (body?.part === "versions") return Response.json(await ml.mlDatasetVersions(db));
          // Full read (~33k fixtures, VRS, maps, settled forecasts) takes the global
          // heavy-job slot; when busy, 503 + Retry-After and the workflow retries.
          const { claimHeavySlot } = await import("@/lib/job-queue.server");
          const slot = await claimHeavySlot(db, "ml_dataset", { runId: typeof meta.runId === "string" ? meta.runId.slice(0, 20) : null });
          if (!slot.run) return Response.json({ status: "skipped", reason: slot.reason }, { status: 503, headers: { "Retry-After": "30" } });
          try {
            const d = await ml.mlDataset(db, undefined, { mapHistory: body?.maps === "history" });
            await slot.finish("success", null, { finished: d.finished.length, maps: d.maps.length, settled: d.settled.length }).catch(() => undefined);
            return Response.json(d);
          } catch (e) {
            await slot.finish("error", e instanceof Error ? e.message.slice(0, 200) : "falha").catch(() => undefined);
            throw e;
          }
        }
        case "register": {
          const r = await ml.mlRegister(db, body);
          await ml.mlLogRun(db, "train", "success", { registered: r.registered, report: body.report }, meta);
          return Response.json({ status: "success", ...r });
        }
        case "predictions": {
          const r = await ml.mlRecordPredictions(db, body.rows ?? [], ml.mlRunRef(body));
          await ml.mlLogRun(db, "predict", r.rejected && !r.recorded ? "partial" : "success",
            { ...r, dataHash: typeof body.dataHash === "string" ? body.dataHash.slice(0, 64) : null,
              finishedN: Number.isFinite(body.finishedN) ? body.finishedN : null }, meta);
          return Response.json({ status: "success", ...r });
        }
        case "evaluate": {
          const r = await ml.mlApplyDecisions(db, body);
          await ml.mlLogRun(db, "evaluate", "success", { applied: r.applied, summary: body.summary, familySummary: body.familySummary, decisions: body.decisions }, meta);
          return Response.json({ status: "success", ...r });
        }
        case "fail": {
          await ml.mlLogRun(db, ["train", "predict", "evaluate"].includes(body.kind) ? body.kind : "train", "error", {}, { ...meta, error: String(body.error ?? "falha").slice(0, 500) });
          return Response.json({ status: "logged" });
        }
        case "research_forecasts": {
          // Research shadows of the self-hosted runner (LightGBM v1 + player form and its paired base;
          // the Contextual/Critical/Final variants that passed their pre-registered test): fixed version
          // names, never a registered ML version, never a pick. Each row keeps the run it came from.
          return Response.json({ status: "success", ...(await ml.mlRecordResearchForecasts(db, body.rows ?? [], ml.mlRunRef(body))) });
        }
        case "faceit": {
          // Research read of the ESEA organizer for the self-hosted runner (player statistics):
          // the key never leaves the server; fixed GET paths; nothing is stored.
          const { faceitResearchGet } = await import("@/lib/providers/faceit.server");
          return Response.json(await faceitResearchGet(body?.path));
        }
        default: return Response.json({ error: "Ação desconhecida." }, { status: 400 });
      }
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "Falha." }, { status: 500 });
    }
  } } },
});
