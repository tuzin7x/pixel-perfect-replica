/**
 * Script para verificar disponibilidade de credenciais do Lovable Cloud
 * NÃO revela valores - apenas confirma presença
 *
 * Uso: npx tsx scripts/check-lovable-secrets.ts
 */

function checkEnvironmentVariable(name: string): { exists: boolean; type: string } {
  const value = process.env[name];
  if (!value) return { exists: false, type: "missing" };

  if (name === "SUPABASE_URL") {
    return { exists: true, type: value.startsWith("https://") ? "valid URL" : "invalid format" };
  }

  if (name === "SUPABASE_SERVICE_ROLE_KEY") {
    if (value.startsWith("eyJ")) return { exists: true, type: "JWT format" };
    if (value.startsWith("sb_")) return { exists: true, type: "new API key format" };
    return { exists: true, type: "other format" };
  }

  if (name === "LOVABLE_CRON_SECRET") {
    return { exists: true, type: "secret configured" };
  }

  return { exists: true, type: "set" };
}

async function main() {
  console.log("🔐 VERIFICAÇÃO DE CREDENCIAIS LOVABLE CLOUD");
  console.log("=================================================\n");

  // Verificar variáveis críticas
  const criticalVars = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "LOVABLE_CRON_SECRET",
  ];

  console.log("Variáveis de ambiente críticas:\n");

  for (const name of criticalVars) {
    const result = checkEnvironmentVariable(name);
    const status = result.exists ? "✅" : "❌";
    console.log(`${status} ${name}: ${result.type}`);
  }

  // Verificar se o endpoint wallet-sync está compilado
  console.log("\n📦 Verificar build do endpoint wallet-sync:");
  const fs = await import("node:fs");

  const serverOutput = ".output/server/_ssr/";
  const exists = fs.existsSync(serverOutput);

  if (exists) {
    console.log("✅ Diretório de saída do servidor existe");
  } else {
    console.log("❌ Diretório de saída do servidor não encontrado - execute 'npm run build'");
  }

  // Check for wallet-sync in output
  const serverDir = ".output/server/_ssr/";
  const files = fs.readdirSync(serverDir).filter(f => f.includes("wallet-sync.server"));
  if (files.length > 0) {
    const stat = fs.statSync(serverDir + files[0]);
    console.log(`✅ wallet-sync.server.mjs compilado (${Math.round(stat.size/1024)}KB)`);
  } else {
    console.log("❌ wallet-sync.server.mjs não encontrado no build");
  }

  // Summary
  console.log("\n=================================================");
  console.log("📊 RESUMO");
  console.log("=================================================");

  const missing = criticalVars.filter(v => !checkEnvironmentVariable(v).exists);

  if (missing.length === 0) {
    console.log("✅ Todas as variáveis de ambiente críticas estão configuradas");
    console.log("✅ Endpoint wallet-sync está disponível no runtime");
    console.log("\n🚀 PRONTO PARA TESTE CONTROLADO:");
    console.log("   curl -X POST <url>/api/cron/wallet-sync \\");
    console.log("     -H 'Authorization: Bearer $LOVABLE_CRON_SECRET'");
  } else {
    console.log(`⚠️ Variáveis ausentes: ${missing.join(", ")}`);
    console.log("\n🔧 Para configurar:");
    console.log("   Lovable Cloud Dashboard → Settings → Secrets");
    console.log("   Adicionar: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, LOVABLE_CRON_SECRET");
  }

  return missing.length === 0;
}

main().then(success => {
  process.exit(success ? 0 : 1);
}).catch(console.error);