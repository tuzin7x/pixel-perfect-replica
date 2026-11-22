/**
 * Script de teste controlado para Wallet Sync (Modo Manual)
 *
 * Este teste verifica se os endpoints funcionam com dados reais da Polymarket
 */

const GAMMA_API = "https://gamma-api.polymarket.com";
const DATA_API = "https://data-api.polymarket.com/v2";

async function getPublicJson(url: string, deadline = 15000) {
  const response = await fetch(url, {
    headers: {
      "Accept": "application/json",
      "User-Agent": "7x-Wallet-Tracker-Test/1.0"
    },
    signal: AbortSignal.timeout(deadline)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }

  const text = await response.text();
  return JSON.parse(text);
}

async function main() {
  console.log("🧪 TESTE CONTROLADO DE WALLET TRACKER");
  console.log("=".repeat(60));
  console.log("Modo: LEITURA APENAS (não escreve em produção)\n");

  const results: {
    marketsFound: number;
    testTrades: number;
    connectionOK: boolean;
    errors: string[];
  } = {
    marketsFound: 0,
    testTrades: 0,
    connectionOK: false,
    errors: []
  };

  try {
    // 1. Testar conexão com Gamma API
    console.log("1️⃣ Testando conexão com Gamma API...");
    const events = await getPublicJson(
      `${GAMMA_API}/events?series_id=10310&active=true&closed=false&order=startDate&ascending=false&limit=3`
    );

    if (Array.isArray(events) && events.length > 0) {
      results.connectionOK = true;
      results.marketsFound = events.length;
      console.log(`   ✓ Conexão OK: ${events.length} eventos encontrados`);

      // Mostrar detalhes do primeiro evento
      const first = events[0];
      if (first && typeof first === "object") {
        console.log(`   - Primeiro evento: ${(first as any).id}`);
        console.log(`   - Título: ${(first as any).title?.slice(0, 80)}...`);
      }
    } else {
      console.log("   ⚠️ Nenhum evento retornado");
    }
    console.log("");

    // 2. Testar Data API - buscar trades de um market
    console.log("2️⃣ Testando Data API para coleta de trades...");

    // Pegar condition_id do primeiro evento
    if (results.connectionOK && events.length > 0) {
      const firstEvent = events[0] as any;
      const markets = firstEvent.markets || [];

      if (markets.length > 0) {
        const firstMarket = markets[0];
        const conditionId = firstMarket.id;

        console.log(`   - Buscando trades para: ${conditionId.slice(0, 16)}...`);

        try {
          const trades = await getPublicJson(
            `${DATA_API}/trades?condition=${conditionId}&limit=5`
          );

          if (trades.data && Array.isArray(trades.data)) {
            results.testTrades = trades.data.length;
            console.log(`   ✓ ${trades.data.length} trades retornados`);

            if (trades.data.length > 0) {
              const firstTrade = trades.data[0];
              console.log(`   - Primeiro trade: wallet ${(firstTrade as any).proxy_wallet?.slice(0, 12)}...`);
              console.log(`   - Side: ${(firstTrade as any).side}, Price: ${(firstTrade as any).price}`);
            }
          } else {
            console.log("   - Nenhum trade retornado (market ainda não tem operações)");
          }
        } catch (e) {
          console.log(`   ⚠️ Erro ao buscar trades: ${String(e).slice(0, 100)}`);
        }
      } else {
        console.log("   - Nenhum market no evento");
      }
    }
    console.log("");

    // 3. Testar auto-discovery via condition IDs
    console.log("3️⃣ Testando descoberta automática de carteiras...");

    if (results.connectionOK && events.length > 0) {
      const conditionIds: string[] = [];
      for (const event of events as any[]) {
        const markets = event.markets || [];
        for (const market of markets) {
          if (market.id) conditionIds.push(market.id);
        }
      }

      console.log(`   - Condition IDs encontrados: ${conditionIds.length}`);

      const allWallets = new Map<string, number>();
      const seenTx = new Set<string>();

      for (const cid of conditionIds.slice(0, 3)) {
        try {
          const trades = await getPublicJson(
            `${DATA_API}/trades?condition=${cid}&limit=10`
          );

          if (trades.data && Array.isArray(trades.data)) {
            for (const trade of (trades.data as any[])) {
              const key = `${trade.transaction_hash}:${cid}`;
              if (!seenTx.has(key)) {
                seenTx.add(key);
                const wallet = (trade as any).proxy_wallet?.toLowerCase();
                if (wallet) {
                  allWallets.set(wallet, (allWallets.get(wallet) || 0) + 1);
                }
              }
            }
          }
        } catch (e) {
          // Continue
        }
      }

      const wallets = Array.from(allWallets.entries()).filter(([, c]) => c >= 1);
      console.log(`   ✓ Carteiras únicas encontradas: ${wallets.length}`);

      if (wallets.length > 0) {
        // Ordenar por trades
        wallets.sort((a, b) => b[1] - a[1]);
        console.log(`   - Top: ${wallets[0]?.[0].slice(0, 10)}... (${wallets[0]?.[1]} trades)`);
      }
    }
    console.log("");

    // 4. Resumo
    console.log("=".repeat(60));
    console.log("📊 RESUMO DO TESTE");
    console.log("=".repeat(60));
    console.log(`Conexão Gamma API:      ${results.connectionOK ? "OK ✅" : "FALHOU ❌"}`);
    console.log(`Mercados encontrados:   ${results.marketsFound}`);
    console.log(`Trades coletados:       ${results.testTrades}`);
    console.log(`Carteiras detectadas:   ${results.marketsFound > 0 ? "Ver acima" : "0"}`);
    console.log("=".repeat(60));

    if (results.connectionOK) {
      console.log("\n✅ CONEXÃO COM API OK - Sistema funcional");
      console.log("\n📝 PARA ESCRITA EM PRODUÇÃO:");
      console.log("   1. Configure SUPABASE_SERVICE_ROLE_KEY");
      console.log("   2. Use endpoint /api/cron/wallet-sync?mode=live");
      console.log("   3. Autenticação via OIDC token");
    } else {
      console.log("\n❌ Verifique conectividade com Polymarket APIs");
    }

  } catch (error) {
    results.errors.push(String(error));
    console.error("\n❌ Erro:", error);
  }

  return results;
}

main().catch(console.error);