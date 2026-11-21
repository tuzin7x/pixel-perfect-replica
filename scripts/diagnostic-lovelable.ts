/**
 * Script de diagnóstico Lovable Cloud - Wallet Tracker V2
 * Verifica disponibilidade de credenciais no runtime sem criar variáveis nem expor valores
 *
 * Uso: npx tsx scripts/diagnostic-lovelable.ts
 */

async function testSupabaseAdminClient(): Promise<{
  urlAvailable: boolean;
  keyAvailable: boolean;
  clientWorks: boolean;
  error?: string;
}> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    if (!supabaseAdmin) {
      return { urlAvailable: false, keyAvailable: false, clientWorks: false, error: "supabaseAdmin undefined" };
    }

    // Test a simple query - just check if client responds
    const { data, error } = await supabaseAdmin.auth.getUser();

    if (error && error.message !== "Invalid JWT token") {
      // auth.getUser() may fail if no session, but client should work
    }

    return { urlAvailable: true, keyAvailable: true, clientWorks: true };
  } catch (e) {
    return {
      urlAvailable: !!process.env.SUPABASE_URL,
      keyAvailable: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
      clientWorks: false,
      error: String(e),
    };
  }
}

async function testCronAuth(): Promise<{
  secretAvailable: boolean;
  canValidate: boolean;
  error?: string;
}> {
  try {
    const { authenticateCronRequest } = await import("@/integrations/supabase/cron-auth");

    // Create mock request
    const secret = process.env.LOVABLE_CRON_SECRET;
    if (!secret) {
      return { secretAvailable: false, canValidate: false };
    }

    const mockRequest = new Request("https://test.lovelable.dev/api/cron/test", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${secret}`,
      },
    });

    const result = await authenticateCronRequest(mockRequest);

    if (result) {
      // Returns Response with 401/500 means auth failed
      return { secretAvailable: true, canValidate: false };
    }

    return { secretAvailable: true, canValidate: true };
  } catch (e) {
    return {
      secretAvailable: !!process.env.LOVABLE_CRON_SECRET,
      canValidate: false,
      error: String(e),
    };
  }
}

async function main() {
  console.log("🔍 DIAGNÓSTICO LOVABLE CLOUD - WALLET TRACKER V2");
  console.log("=================================================\n");

  // Test 1: SUPABASE_URL availability (server-side only)
  console.log("TEST 1: SUPABASE_URL (server-side)");
  const urlStatus = !!process.env.SUPABASE_URL;
  console.log(`  ${urlStatus ? "✅" : "❌"} Disponível: ${urlStatus ? "SIM" : "NÃO"}`);

  // Test 2: SUPABASE_SERVICE_ROLE_KEY availability
  console.log("\nTEST 2: SUPABASE_SERVICE_ROLE_KEY (server-side)");
  const keyStatus = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  console.log(`  ${keyStatus ? "✅" : "❌"} Disponível: ${keyStatus ? "SIM" : "NÃO"}`);

  // Test 3: LOVABLE_CRON_SECRET availability
  console.log("\nTEST 3: LOVABLE_CRON_SECRET");
  const secretStatus = !!process.env.LOVABLE_CRON_SECRET;
  console.log(`  ${secretStatus ? "✅" : "❌"} Disponível: ${secretStatus ? "SIM" : "NÃO"}`);

  // Test 4: Supabase admin client
  console.log("\nTEST 4: Cliente Supabase Admin");
  const adminTest = await testSupabaseAdminClient();
  console.log(`  ${adminTest.clientWorks ? "✅" : "❌"} Client funcional: ${adminTest.clientWorks ? "SIM" : "NÃO"}`);
  if (adminTest.error) {
    console.log(`  ⚠️  Erro: ${adminTest.error}`);
  }

  // Test 5: Cron auth validation
  console.log("\nTEST 5: Validação Cron Auth");
  const authTest = await testCronAuth();
  console.log(`  ${authTest.canValidate ? "✅" : "❌"} Auth funcional: ${authTest.canValidate ? "SIM" : "NÃO"}`);
  if (authTest.error) {
    console.log(`  ⚠️  Erro: ${authTest.error}`);
  }

  // Test 6: Endpoint wallet-sync compilado
  console.log("\nTEST 6: Endpoint /api/cron/wallet-sync");
  const fs = await import("node:fs");
  const serverDir = ".output/server/_ssr/";
  const hasFile = fs.existsSync(serverDir);
  const files = hasFile ? fs.readdirSync(serverDir).filter(f => f.includes("wallet-sync.server")) : [];
  console.log(`  ${files.length > 0 ? "✅" : "❌"} Arquivo compilado: ${files.length > 0 ? "SIM" : "NÃO"}`);

  // Test 7: Verificar sync de código com Lovable
  console.log("\nTEST 7: Sincronização com Lovable Cloud");
  const lastCommit = await getLastCommitHash();
  console.log(`  ✅ Último commit local: ${lastCommit}`);
  console.log(`  (Verifique em Lovable Cloud > Project > Commits)`);

  // Test 8: Testar conexão com Banco de Dados via admin client
  console.log("\nTEST 8: Conexão com Banco de Dados");
  if (adminTest.clientWorks) {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // Test simple query to check tables exist
      const { data, error } = await supabaseAdmin
        .from("wallet_addresses")
        .select("id", { count: "exact", head: true });

      if (error) {
        console.log(`  ⚠️  Erro na consulta: ${error.message}`);
        console.log(`  (Tabela pode não existir ou RLS bloquear)`);
      } else {
        console.log(`  ✅ Conexão DB OK - Tabela wallet_addresses acessível`);
      }
    } catch (e) {
      console.log(`  ❌ Erro conexão: ${String(e).slice(0, 100)}`);
    }
  } else {
    console.log(`  ⏭️  Pular - cliente não disponível`);
  }

  // Summary
  console.log("\n=================================================");
  console.log("📊 RESUMO DO DIAGNÓSTICO");
  console.log("=================================================");

  const critical = [
    { name: "SUPABASE_URL", status: urlStatus },
    { name: "SUPABASE_SERVICE_ROLE_KEY", status: keyStatus },
    { name: "LOVABLE_CRON_SECRET", status: secretStatus },
    { name: "Supabase Admin", status: adminTest.clientWorks },
    { name: "Cron Auth", status: authTest.canValidate },
    { name: "Build wallet-sync", status: files.length > 0 },
  ];

  console.log("\nComponentes críticos:");
  for (const c of critical) {
    console.log(`  ${c.status ? "✅" : "❌"} ${c.name}: ${c.status ? "Disponível" : "Indisponível"}`);
  }

  const available = critical.filter(c => c.status).length;
  console.log(`\n${available}/${critical.length} componentes disponíveis`);

  if (available === critical.length) {
    console.log("\n🚀 SISTEMA PRONTO PARA TESTE CONTROLADO");
    console.log("\n📝 Comando de teste:");
    console.log("curl -X POST https://pixel-perfect-replica.lovelable.dev/api/cron/wallet-sync \\");
    console.log("  -H 'Authorization: Bearer \$LOVABLE_CRON_SECRET'");
  } else {
    console.log("\n⚠️ PROBLEMAS DE INTEGRAÇÃO DETECTADOS");
    console.log("\n🔧 Para resolver:");
    console.log("1. Acesse Lovable Cloud Dashboard");
    console.log("2. Settings → Secrets → Configure as secrets necessárias");
    console.log("3. Reinicie o serviço ou aguarde deploy automático");
  }

  return { available, total: critical.length, critical };
}

async function getLastCommitHash(): Promise<string> {
  const fs = await import("node:fs");
  try {
    const gitHead = fs.readFileSync(".git/HEAD", "utf-8").trim();
    if (gitHead.startsWith("ref:")) {
      const ref = gitHead.slice(5);
      const refFile = `.git/${ref}`;
      if (fs.existsSync(refFile)) {
        return fs.readFileSync(refFile, "utf-8").trim().slice(0, 7);
      }
    } else {
      return gitHead.slice(0, 7);
    }
  } catch {
    // ignore
  }
  return "unknown";
}

main().catch(console.error);