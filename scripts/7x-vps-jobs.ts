import { createHmac } from "node:crypto";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const job = process.argv[2];
if (!["fix", "settlement", "ml", "sync"].includes(job ?? "")) throw new Error("Job do 7x desconhecido.");
const credential = process.env.CREDENTIALS_DIRECTORY;
if (!credential) throw new Error("Credencial do banco não configurada.");
const signingKey = (await readFile(join(credential, "jwt"), "utf-8")).trim();
const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
const claims = Buffer.from(JSON.stringify({
  role: "service_role", iss: "supabase", exp: Math.floor(Date.now() / 1000) + 1800,
})).toString("base64url");
const signature = createHmac("sha256", signingKey).update(`${header}.${claims}`).digest("base64url");

// PostgREST is reachable only on loopback. Run the standard Supabase client against its normal prefix.
const gateway = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/rest/v1/")) return new Response(null, { status: 404 });
    const target = new URL("http://127.0.0.1:17300");
    target.pathname = url.pathname.slice("/rest/v1".length);
    target.search = url.search;
    return fetch(new Request(target, request));
  },
});
process.env.SUPABASE_URL = gateway.url.origin;
process.env.SUPABASE_SERVICE_ROLE_KEY = `${header}.${claims}.${signature}`;

try {
  const { supabaseAdmin: db } = await import("../src/integrations/supabase/client.server");
  if (job === "fix") {
    const { recordIntegrity } = await import("../src/lib/integrity-recorder.server");
    console.log(JSON.stringify(await recordIntegrity(db, Date.now(), Date.now() + 60_000)));
  }
  if (job === "settlement") {
    const { runScheduledSettlement } = await import("../src/lib/scheduled-settlement.server");
    console.log(JSON.stringify(await runScheduledSettlement()));
  }
  if (job === "sync") {
    const { runScheduledSync } = await import("../src/lib/scheduled-sync.server");
    const response = await runScheduledSync("full", { budgetMs: 120_000 });
    console.log(await response.text());
    if (!response.ok) process.exitCode = 1;
  }
  if (job === "ml") {
    const ml = await import("../src/lib/ml-platform.server");
    const python = process.env.SEVENX_ML_PYTHON;
    if (!python) throw new Error("Python do ML não configurado.");
    const scratch = await mkdtemp(join(tmpdir(), "sevenx-ml-"));
    const codeSha = process.env.SEVENX_CODE_SHA;
    try {
      const datasetPath = join(scratch, "dataset.json");
      const predictionsPath = join(scratch, "predictions.json");
      const data = await ml.mlDataset(db);
      await writeFile(datasetPath, JSON.stringify(data));
      const process = Bun.spawn([python, "-m", "cs2ml.cli", "predict", datasetPath, predictionsPath], {
        cwd: join(import.meta.dir, "..", "ml"),
        stdout: "inherit",
        stderr: "inherit",
        env: { PATH: "/usr/local/bin:/usr/bin:/bin", LD_LIBRARY_PATH: process.env.SEVENX_ML_LIB ?? "",
          OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1", MKL_NUM_THREADS: "1" },
      });
      if (await process.exited) throw new Error("A inferência do ML falhou.");
      const predictions = JSON.parse(await readFile(predictionsPath, "utf-8"));
      const result = await ml.mlRecordPredictions(db, predictions.rows ?? [],
        { ...ml.mlRunRef({ ...predictions, codeSha }), source: "7x-vps" });
      await ml.mlLogRun(db, "predict", result.rejected && !result.recorded ? "partial" : "success",
        { ...result, source: "7x-vps", finishedN: predictions.finishedN, dataHash: predictions.dataHash }, { codeSha });
      console.log(JSON.stringify(result));
    } catch (error) {
      await ml.mlLogRun(db, "predict", "error", { source: "7x-vps" },
        { codeSha, error: error instanceof Error ? error.message.slice(0, 300) : "Falha no ML" });
      throw error;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
} finally {
  gateway.stop();
}
