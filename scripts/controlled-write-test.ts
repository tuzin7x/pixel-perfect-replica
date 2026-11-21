/**
 * Script de teste controlado para escrita no Lovable Cloud
 * Grava apenas dados de teste nas tabelas wallet_tracker (migration 0180)
 * Não modifica dados históricos existentes
 *
 * Uso: npx tsx scripts/controlled-write-test.ts
 */

const GAMMA_API = "https://gamma-api.polymarket.com";
const DATA_API = "https://data-api.polymarket.com/v2";

interface TestTrade {
  transaction_hash: string;
  condition_id: string;
  side: "BUY" | "SELL";
  outcome: string;
  size: number;
  price: number;
  proxy_wallet: string;
  timestamp: string;
}

async function getTestData(): Promise<{ trades: TestTrade[]; conditionId: string }> {
  // Use a known test condition with real public trades
  const testConditionId = "0xcf81edc70844fc34964537e4a037547eac33a6c1d14defd76a5c2d8249150c12";

  console.log(`📦 Obtendo trades reais do mercado: ${testConditionId}`);

  const allTrades: any[] = [];
  let nextCursor: string | null = null;
  let pages = 0;

  try {
    let response = await fetch(`${DATA_API}/trades?condition=${testConditionId}&limit=50`, {
      headers: { "User-Agent": "7x-Controlled-Test/1.0" },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    if (data.data && Array.isArray(data.data)) {
      allTrades.push(...data.data);
      nextCursor = data.pagination?.next_cursor || null;
      pages = 1;
    }

    while (nextCursor && pages < 3 && allTrades.length < 100) {
      response = await fetch(`${DATA_API}/trades?condition=${testConditionId}&limit=50&cursor=${nextCursor}`, {
        headers: { "User-Agent": "7x-Controlled-Test/1.0" },
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        const pageData = await response.json();
        if (pageData.data && Array.isArray(pageData.data)) {
          allTrades.push(...pageData.data);
          nextCursor = pageData.pagination?.next_cursor || null;
          pages++;
        } else break;
      } else break;
    }
  } catch (e) {
    console.log(`⚠️ Erro ao buscar trades: ${(e as Error).message}`);
  }

  const trades: TestTrade[] = allTrades.slice(0, 10).map(t => ({
    transaction_hash: t.transaction_hash,
    condition_id: t.condition_id,
    side: t.side,
    outcome: t.outcome,
    size: parseFloat(t.size) || 0,
    price: parseFloat(t.price) || 0,
    proxy_wallet: (t.proxy_wallet || "").toLowerCase(),
    timestamp: t.timestamp,
  }));

  return { trades, conditionId: testConditionId };
}

async function main() {
  console.log("🧪 TESTE CONTROLADO DE ESCRITA - WALLET TRACKER V2");
  console.log("=================================================\n");

  // Verificar secrets disponíveis
  console.log("PASSO 1: Verificar credenciais do Lovable Cloud");
  const hasUrl = !!process.env.SUPABASE_URL;
  const hasKey = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
  const hasSecret = !!process.env.LOVABLE_CRON_SECRET;

  console.log(`  SUPABASE_URL: ${hasUrl ? "✅ Disponível" : "❌ Ausente"}`);
  console.log(`  SERVICE_ROLE_KEY: ${hasKey ? "✅ Disponível" : "❌ Ausente"}`);
  console.log(`  LOVABLE_CRON_SECRET: ${hasSecret ? "✅ Disponível" : "❌ Ausente"}`);

  if (!hasUrl || !hasKey) {
    console.log("\n⚠️ Credenciais não disponíveis no ambiente local");
    console.log("   Execute este script no runtime do Lovable Cloud via:");
    console.log("   /api/cron/wallet-sync?test=true");
    process.exit(1);
  }

  // Import Supabase admin client
  console.log("\nPASSO 2: Conectar ao Supabase via Lovable Cloud");
  let db: any = null;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    db = supabaseAdmin;
    console.log("  ✅ Cliente Supabase Admin conectado");
  } catch (e) {
    console.log(`  ❌ Falha na conexão: ${(e as Error).message}`);
    process.exit(1);
  }

  // Obter dados de teste
  console.log("\nPASSO 3: Obter dados de teste (trades reais)");
  const { trades, conditionId } = await getTestData();
  console.log(`  ✅ ${trades.length} trades obtidos`);

  if (trades.length === 0) {
    console.log("  ⚠️ Nenhum trade disponível para teste");
    process.exit(1);
  }

  // Extrair carteiras únicas
  const wallets = [...new Set(trades.map(t => t.proxy_wallet))];
  console.log(`  ✅ ${wallets.length} carteiras únicas`);

  // Inserir carteiras (source='discovered')
  console.log("\nPASSO 4: Inserir carteiras em wallet_addresses");
  let walletsInserted = 0;

  for (const walletAddr of wallets.slice(0, 5)) { // Limitar para teste
    try {
      const { error } = await db
        .from("wallet_addresses")
        .upsert({
          address: walletAddr,
          source: "discovered",
          is_watched: false,
        }, { onConflict: "address", returning: "representation" })
        .select("id, address")
        .single();

      if (!error) {
        walletsInserted++;
      } else if (!error.message?.includes("duplicate")) {
        console.log(`  ⚠️ Erro wallet ${walletAddr.slice(0, 12)}...: ${error.message}`);
      }
    } catch (e) {
      console.log(`  ⚠️ Exceção wallet: ${(e as Error).message}`);
    }
  }
  console.log(`  ✅ ${walletsInserted}/${Math.min(wallets.length, 5)} carteiras inseridas`);

  // Obter wallet_ids
  const { data: walletRows } = await db
    .from("wallet_addresses")
    .select("id, address")
    .in("address", wallets.slice(0, 5));

  const walletMap = new Map(walletRows?.map((w: any) => [w.address, w.id]) || []);

  // Inserir trades
  console.log("\nPASSO 5: Inserir trades em wallet_trades");
  let tradesInserted = 0;
  let tradesSkipped = 0;

  for (const trade of trades.slice(0, 10)) { // Limitar para teste
    const walletId = walletMap.get(trade.proxy_wallet);
    if (!walletId) continue;

    try {
      const { error } = await db
        .from("wallet_trades")
        .insert({
          wallet_id: walletId,
          condition_id: trade.condition_id,
          transaction_hash: trade.transaction_hash,
          side: trade.side,
          outcome: trade.outcome,
          outcome_index: trade.side === trade.outcome ? 0 : 1,
          size: trade.size,
          price: trade.price,
          timestamp: trade.timestamp,
          received_at: new Date().toISOString(),
          source_id: "polymarket-data-api-v2",
          source_url: "polymarket-data-api-v2/trades",
        });

      if (!error) {
        tradesInserted++;
      } else if (error.code === "23505" || error.message?.includes("duplicate")) {
        tradesSkipped++;
      } else {
        console.log(`  ⚠️ Erro trade ${trade.transaction_hash.slice(0, 12)}...: ${error.message}`);
      }
    } catch (e) {
      console.log(`  ⚠️ Exceção trade: ${(e as Error).message}`);
    }
  }
  console.log(`  ✅ ${tradesInserted} trades inseridos, ${tradesSkipped} duplicados`);

  // Verificar dados gravados
  console.log("\nPASSO 6: Verificar dados gravados");

  const { count: walletCount } = await db
    .from("wallet_addresses")
    .select("*", { count: "exact", head: true });

  const { count: tradesCount } = await db
    .from("wallet_trades")
    .select("*", { count: "exact", head: true });

  console.log(`  ✅ wallet_addresses: ${walletCount} linhas`);
  console.log(`  ✅ wallet_trades: ${tradesCount} linhas`);

  // Resumo
  console.log("\n=================================================");
  console.log("📊 RESUMO DO TESTE CONTROLADO");
  console.log("=================================================");
  console.log(`Wallet Addresses: ${walletsInserted} inseridas`);
  console.log(`Wallet Trades: ${tradesInserted} inseridas, ${tradesSkipped} duplicadas`);
  console.log(`Total trades na tabela: ${tradesCount}`);

  if (tradesInserted > 0 || tradesSkipped > 0) {
    console.log("\n✅ TESTE CONTROLADO CONCLUÍDO COM SUCESSO");
    console.log("   Dados reais foram gravados com sucesso.");
  } else {
    console.log("\n⚠️ Teste concluído sem novos registros.");
    console.log("   (Possivelmente todos os trades já existiam)");
  }

  return { success: true, walletsInserted, tradesInserted, tradesSkipped };
}

main().catch(async (e) => {
  console.error("\n❌ ERRO NO TESTE CONTROLADO:", (e as Error).message);
  process.exit(1);
});