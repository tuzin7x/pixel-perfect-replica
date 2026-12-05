import { createHmac } from "node:crypto";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const job = process.argv[2];
if (!["fix", "fix-live", "settlement", "ml", "sync", "wallet", "wallet-live", "integrity"].includes(job ?? "")) throw new Error("Job do 7x desconhecido.");
const credential = process.env.CREDENTIALS_DIRECTORY;
if (!credential) throw new Error("Credencial do banco não configurada.");
const signingKey = (await readFile(join(credential, "jwt"), "utf-8")).trim();
const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
const claims = Buffer.from(JSON.stringify({
  role: "service_role", iss: "supabase", exp: Math.floor(Date.now() / 1000) + (job==="wallet-live"||job==="fix-live"?3600:1800),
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
process.env.SEVENX_NATIVE_PUBLISH_LEGACY_NOTICES = "0";

try {
  const { supabaseAdmin: db } = await import("../src/integrations/supabase/client.server");
  if (job === "fix") {
    const { recordIntegrity } = await import("../src/lib/integrity-recorder.server");
    console.log(JSON.stringify(await recordIntegrity(db, Date.now(), Date.now() + 60_000, { snapshotsOnly: true })));
  }
// Canais ao vivo: o JWT de serviço vale 1 h. Sai limpo (código 0) aos 55 min e o systemd (Restart=always) religa com token novo.
  if(job==="wallet-live"||job==="fix-live")setTimeout(()=>{console.log("Reciclagem planejada (token de 1 h).");process.exit(0);},55*60_000);
  if(job==="fix-live"){
    const {runFixLive}=await import("./sevenx-fix-live.ts");
    await runFixLive(db);
  }
  if (job === "wallet") {
    const { data, error } = await db.rpc("sevenx_wallet_conditions" as never) as {
      data: { condition_id: string }[] | null; error: { message: string } | null;
    };
    if(error)throw new Error("Mercados da coleta: "+error.message);
    const conditions=(data??[]).map(row=>row.condition_id);
    const { runWalletIncrementalCloud }=await import("../src/lib/wallet-incremental-cloud.server");
    const result=await runWalletIncrementalCloud(db,conditions,{nativeScope:true});
    console.log(JSON.stringify({ conditions:conditions.length,...result }));
    if(result.status==="error")process.exitCode=1;
  }
  if (job === "wallet-live") {
    const {runNativeWalletLive}=await import("./sevenx-wallet-live.ts");
    await runNativeWalletLive(db);
  }
  if (job === "integrity") {
    // Fixers ao vivo do app Windows: quadro de integridade + decisão de cada partida aberta, já calculados.
    const mon = await import("../src/lib/integrity-monitor.server");
    const now = Date.now();
    const board = await mon.readIntegrityBoard(db, now);
    const stamp = new Date().toISOString();
    const rows = board.rows.map((r: any) => { const { radar, entry, ...rest } = r; return rest; });
    const { error } = await db.from("shared_cache").upsert({
      key: "7x-native:integrity-board:v1", payload: { version: board.version, at: now, rows }, computed_at: stamp,
    }, { onConflict: "key" });
    if (error) throw new Error("Quadro de integridade não publicado: " + error.message);
    const open = [...rows.filter((r: any) => r.status !== "finished").slice(0, 16), ...rows.filter((r: any) => r.status === "finished").slice(0, 20)];
    let decisions = 0;
    await mon.mapLimit(open, 3, async (r: any) => {
      const d = await mon.readMatchDecision(db, r.matchId, now).catch(() => null);
      if (!d) return;
      const { error: e } = await db.from("shared_cache").upsert({
        key: "7x-native:integrity-decision:v1:" + r.matchId, payload: { at: now, ...d }, computed_at: stamp,
      }, { onConflict: "key" });
      if (!e) decisions++;
    });
    console.log(JSON.stringify({ rows: rows.length, open: open.length, decisions, ms: Date.now() - now }));
  }
  if (job === "settlement") {
    const { runScheduledSettlement } = await import("../src/lib/scheduled-settlement.server");
    const result = await runScheduledSettlement();
    const { loadEloReport, compactEloReport } = await import("../src/lib/elo-report-view");
    const elo = compactEloReport(await loadEloReport(db));
    const { error } = await db.from("shared_cache").upsert({
      key: "7x-native:elo:v1", payload: { predictions: elo.predictions.slice(0, 300) },
      computed_at: new Date().toISOString(),
    }, { onConflict: "key" });
    if (error) throw new Error("O cálculo Elo não pôde ser publicado no painel.");
    console.log(JSON.stringify({ ...result, eloFixtures: elo.predictions.length }));
  }
  if (job === "sync") {
    const { syncNativeCitoMarkets } = await import("../src/lib/providers/cito-native-sync.server");
    const preview = process.env.SEVENX_CITO_PREVIEW === "1";
    const key = await readFile(join(credential, "cito-key"), "utf-8").catch(error => {
      if (preview) return process.env.CITO_API_KEY ?? "";
      if (error?.code === "ENOENT") throw new Error("Instale a chave CitoAPI do 7x antes de habilitar a importação.");
      throw error;
    });
    console.log(JSON.stringify(await syncNativeCitoMarkets(db, key.trim(), preview)));
  }
  if (job === "ml") {
    const ml = await import("../src/lib/ml-platform.server");
    const python = process.env.SEVENX_ML_PYTHON;
    if (!python) throw new Error("Python do ML não configurado.");
    const scratch = await mkdtemp(join(tmpdir(), "sevenx-ml-"));
    const codeSha = process.env.SEVENX_CODE_SHA;
    try {
      const datasetPath = join(scratch, "dataset.json");
      const data = await ml.mlDataset(db);
      await writeFile(datasetPath, JSON.stringify(data));
      const run = async (stage: "predict" | "contextual-live") => {
        const output = join(scratch, stage + ".json");
        const child = Bun.spawn([python, "-m", "cs2ml.cli", stage, datasetPath, output], {
          cwd: join(import.meta.dir, "..", "ml"),
          stdout: "inherit",
          stderr: "inherit",
          env: { PATH: "/usr/local/bin:/usr/bin:/bin", LD_LIBRARY_PATH: process.env.SEVENX_ML_LIB ?? "",
            OPENBLAS_NUM_THREADS: "1", OMP_NUM_THREADS: "1", MKL_NUM_THREADS: "1" },
        });
        if (await child.exited) throw new Error("Inferência falhou em " + stage);
        return JSON.parse(await readFile(output, "utf-8"));
      };
      const predictions = await run("predict");
      const result = await ml.mlRecordPredictions(db, predictions.rows ?? [],
        { ...ml.mlRunRef({ ...predictions, codeSha }), source: "7x-vps" });
      const contextual = await run("contextual-live");
      const research = await ml.mlRecordResearchForecasts(db, contextual.rows ?? [],
        { ...ml.mlRunRef({ ...contextual, codeSha }), source: "7x-vps" });
      const status = (result.rejected && !result.recorded) || (research.rejected && !research.recorded) ? "partial" : "success";
      const detail = { ...result, research, source: "7x-vps", finishedN: predictions.finishedN,
        upcoming: data.upcoming.length, activeModels: data.versions.length, dataHash: predictions.dataHash };
      await ml.mlLogRun(db, "predict", status, detail, { codeSha });
      console.log(JSON.stringify(detail));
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
