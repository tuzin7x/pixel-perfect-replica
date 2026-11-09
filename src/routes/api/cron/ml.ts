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
        case "dataset": return Response.json(await ml.mlDataset(db));
        case "register": {
          const r = await ml.mlRegister(db, body);
          await ml.mlLogRun(db, "train", "success", { registered: r.registered, report: body.report }, meta);
          return Response.json({ status: "success", ...r });
        }
        case "predictions": {
          const r = await ml.mlRecordPredictions(db, body.rows ?? []);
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
        default: return Response.json({ error: "Ação desconhecida." }, { status: 400 });
      }
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "Falha." }, { status: 500 });
    }
  } } },
});
