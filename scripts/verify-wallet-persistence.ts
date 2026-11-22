/**
 * Script de verificação de persistência Wallet Tracker
 * Execute após o teste de escrita no Lovable Cloud
 * Valida: contagens de linhas, integridade de FK, dados coerentes
 *
 * Uso: npx tsx scripts/verify-wallet-persistence.ts
 */
import { createClient } from "@supabase/supabase-js";

async function main() {
  console.log("🔍 VERIFICAÇÃO DE PERSISTÊNCIA WALLET TRACKER");
  console.log("=================================================\n");

  // Conectar via supabaseAdmin (Lovable Cloud managed)
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.log("❌ Erro: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são necessários");
    console.log("   Configure em Lovable Cloud > Settings > Secrets");
    process.exit(1);
  }

  const db = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log("✅ Conexão estabelecida com Supabase\n");

  // Test 1: Contar carteiras por source
  console.log("TEST 1: Contagem de carteiras por source");
  const { data: walletCounts, error: wErr } = await db
    .from("wallet_addresses")
    .select("source, count(*)", { count: "exact", head: false });

  if (wErr) {
    console.log(`  ❌ Erro: ${wErr.message}`);
  } else {
    console.log("  ✅ wallet_addresses:", walletCounts?.length || 0, "buckets");
    for (const row of (walletCounts as any[]) || []) {
      console.log(`     - ${row.source}: ${(row.count as number) || 0} carteiras`);
    }
  }

  // Test 2: Contar trades
  console.log("\nTEST 2: Contagem de trades");
  const { count: tradeCount, error: tErr } = await db
    .from("wallet_trades")
    .select("*", { count: "exact", head: true });

  if (tErr) {
    console.log(`  ❌ Erro: ${tErr.message}`);
  } else {
    console.log(`  ✅ wallet_trades: ${tradeCount} trades`);
  }

  // Test 3: Verificar FK wallet_trades -> wallet_addresses
  console.log("\nTEST 3: Verificar integridade de foreign keys");
  const { data: orphanTrades, error: orphanErr } = await db
    .from("wallet_trades")
    .select("id, transaction_hash, wallet_id")
    .not("wallet_id", "in",
      (await db.from("wallet_addresses").select("id")).data?.map((w: any) => w.id)
    )
    .limit(10);

  if (orphanErr) {
    console.log(`  ⚠️  Não foi possível verificar orphan trades: ${orphanErr.message}`);
  } else if ((orphanTrades as any[])?.length > 0) {
    console.log(`  ❌ ${((orphanTrades as any[])?.length || 0)} trades com wallet_id inválido`);
  } else {
    console.log("  ✅ Todos os trades referem-se a carteiras válidas");
  }

  // Test 4: Analytics por wallet
  console.log("\nTEST 4: Analytics de carteiras");
  const { data: analytics, error: aErr } = await db
    .from("wallet_analytics")
    .select("wallet_id, total_trades, total_buys, total_sells, total_buy_volume, total_sell_volume");

  if (aErr) {
    console.log(`  ❌ Erro: ${aErr.message}`);
  } else if ((analytics as any[])?.length > 0) {
    console.log(`  ✅ ${analytics.length} wallets com analytics`);
    for (const row of (analytics as any[]).slice(0, 5)) {
      console.log(`     - ${String(row.wallet_id).slice(0, 8)}...: ${row.total_trades} trades, buy$${Math.round(row.total_buy_volume)}/sell$${Math.round(row.total_sell_volume)}`);
    }
  } else {
    console.log("  ℹ️  Nenhum analytics ainda (aguarda syncs)");
  }

  // Test 5: Anomalies
  console.log("\nTEST 5: Anomalias detectadas");
  const { count: anomalyCount, error: anErr } = await db
    .from("trade_anomalies")
    .select("*", { count: "exact", head: true });

  if (anErr) {
    console.log(`  ❌ Erro: ${anErr.message}`);
  } else {
    console.log(`  ✅ trade_anomalies: ${anomalyCount} registros`);
  }

  // Test 6: Sync runs
  console.log("\nTEST 6: Histórico de sync runs");
  const { data: syncRuns, error: sErr } = await db
    .from("wallet_sync_runs")
    .select("run_started_at, run_completed_at, wallets_processed, trades_inserted, trades_skipped, error_count")
    .order("run_started_at", { ascending: false })
    .limit(5);

  if (sErr) {
    console.log(`  ❌ Erro: ${sErr.message}`);
  } else if ((syncRuns as any[])?.length > 0) {
    console.log(`  ✅ ${syncRuns.length} syncs registrados`);
    for (const run of (syncRuns as any[])) {
      console.log(`     - ${run.run_started_at.slice(0, 19)}: ${run.wallets_processed} wallets, ${run.trades_inserted} trades`);
    }
  } else {
    console.log("  ℹ️  Nenhum sync run ainda");
  }

  // Test 7: Verificar source='discovered' compliance
  console.log("\nTEST 7: Validação de source values");
  const { data: invalidSources, error: isErr } = await db
    .from("wallet_addresses")
    .select("address, source")
    .not("source", "in", ["manual", "automatic", "discovered"]);

  if (isErr) {
    console.log(`  ❌ Erro: ${isErr.message}`);
  } else if ((invalidSources as any[])?.length > 0) {
    console.log(`  ❌ ${((invalidSources as any[])?.length || 0)} carteiras com source inválido`);
  } else {
    console.log("  ✅ Todos os sources são válidos ('manual', 'automatic', 'discovered')");
  }

  // Test 8: Verificar value_usd gerado corretamente
  console.log("\nTEST 8: Validar value_usd (GENERATED ALWAYS)");
  const { data: sampleTrades, error: vsErr } = await db
    .from("wallet_trades")
    .select("size, price, value_usd")
    .gt("size", 0)
    .limit(10);

  if (vsErr) {
    console.log(`  ❌ Erro: ${vsErr.message}`);
  } else if ((sampleTrades as any[])?.length > 0) {
    let correctValues = 0;
    for (const t of sampleTrades as any[]) {
      const expected = parseFloat(t.size) * parseFloat(t.price);
      const actual = parseFloat(t.value_usd);
      if (Math.abs(expected - actual) < 0.01) correctValues++;
    }
    console.log(`  ✅ ${correctValues}/10 value_usd corretos (size * price)`);
  }

  console.log("\n=================================================");
  console.log("📊 VERIFICAÇÃO CONCLUÍDA");
  console.log("=================================================");
}

main().catch((e) => {
  console.error("❌ Erro fatal:", e);
  process.exit(1);
});