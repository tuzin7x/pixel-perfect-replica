/**
 * Script de verificação de runtime Lovable Cloud
 * Executa dentro do runtime para verificar disponibilidade de credenciais
 * Sem criar variáveis ou modificar dados
 */

// Esta função pode ser invocada via edge function ou server endpoint
export async function checkRuntimeStatus() {
  const results: {
    timestamp: string;
    supabase: {
      url: "available" | "missing";
      serviceKey: "available" | "missing";
    };
    cron: {
      secret: "available" | "missing";
    };
    integration: {
      supabaseClient: "works" | "error";
      database: "reachable" | "error";
    };
    walletTracker: {
      endpoint: "exists" | "missing";
      migration0180: "tablesAccessible" | "tablesMissing";
    };
  } = {
    timestamp: new Date().toISOString(),
    supabase: { url: "missing", serviceKey: "missing" },
    cron: { secret: "missing" },
    integration: { supabaseClient: "error", database: "error" },
    walletTracker: { endpoint: "missing", migration0180: "tablesMissing" },
  };

  // Check env vars (only availability, not values)
  results.supabase.url = process.env.SUPABASE_URL ? "available" : "missing";
  results.supabase.serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ? "available" : "missing";
  results.cron.secret = process.env.LOVABLE_CRON_SECRET ? "available" : "missing";

  // Check Supabase client
  try {
    const { supabaseAdmin } = await import("../src/integrations/supabase/client.server");
    results.integration.supabaseClient = "works";

    // Check database connection
    try {
      const { error } = await supabaseAdmin.from("wallet_addresses").select("id").limit(1);
      results.integration.database = error ? "error" : "reachable";
      results.walletTracker.migration0180 = error ? "tablesMissing" : "tablesAccessible";
    } catch (e) {
      results.integration.database = "error";
    }
  } catch (e) {
    results.integration.supabaseClient = "error";
  }

  // Check endpoint file exists
  try {
    const fs = await import("node:fs");
    const endpointPath = "./src/routes/api/cron/wallet-sync.ts";
    if (fs.existsSync(endpointPath)) {
      results.walletTracker.endpoint = "exists";
    }
  } catch (e) {
    // ignore
  }

  return results;
}

// Run if executed directly
if (import.meta?.main || process.argv[1]?.endsWith("runtime-check.ts")) {
  console.log("🔍 DIAGNÓSTICO DE RUNTIME LOVABLE CLOUD");
  console.log("=================================================\n");

  checkRuntimeStatus()
    .then((results) => {
      console.log(JSON.stringify(results, null, 2));

      const allGood =
        results.supabase.url === "available" &&
        results.supabase.serviceKey === "available" &&
        results.cron.secret === "available" &&
        results.integration.supabaseClient === "works" &&
        results.walletTracker.endpoint === "exists";

      if (allGood) {
        console.log("\n✅ RUNTIME PRONTO PARA TESTE CONTROLADO");
        console.log("📝 Execute: POST /api/cron/wallet-sync");
      } else {
        console.log("\n⚠️ PROBLEMAS DE RUNTIME DETECTADOS");
        console.log("🔧 Configurar secrets no Lovable Cloud");
      }
    })
    .catch((e) => {
      console.error("❌ Erro:", e);
      process.exit(1);
    });
}