# Wallet Tracker V2 - Checklist de Deploy e Verificação

## 🎯 OBJETIVO
Verificar e comprovar a implantação do Wallet Tracker V2 no Lovable Cloud, com teste controlado de escrita em tabelas de produção.

---

## ✅ VERIFICAÇÕES POSSÍVEIS LOCALMENTE

### 1. Commit Remoto
```bash
$ git log --oneline
d11d40e fix: correct wallet_id FK, source='discovered', omit value_usd, INSERT ON CONFLICT DO NOTHING ✅
9fc8889 fix: correct wallet_id handling and supabaseAdmin integration ✅
e96c930 feat: implement full wallet sync pipeline with real persistence ✅

✅ Status: Código corrigido e enviado ao GitHub
```

### 2. Build Local
```bash
$ npm run build
✅ built in 1.34s
✅ wallet-sync.server.mjs compilado (21KB)
```

### 3. Código Corrigido
| Problema | Solução | Arquivo |
|----------|---------|---------|
| `source: "market"` → CHECK violation | `source: "discovered"` | wallet-sync.server.ts |
| `value_usd` manual insert | Omitido (GENERATED ALWAYS) | wallet-sync.server.ts |
| upsert em tabela imutável | INSERT + error 23505 | wallet-sync.server.ts |
| Métricas inventadas | NULL quando sem evidência | wallet-sync.server.ts |

---

## ⚠️ VERIFICAÇÕES QUE PRECISAM SER FEITAS NO RUNTIME LOVABLE CLOUD

### 1. Deploy no Lovable Cloud

**Para verificar**:
- Acesse Lovable Cloud Dashboard → Project → Deploys
- Verifique se o último deploy aparece na lista
- Status deve ser: "Deployed" ou "Running"

**Se não estiver deployado**:
```bash
# Via CLI do Lovable (se disponível)
lovable deploy --branch feature/7x-wallet-tracker-v2
```

### 2. Variáveis de Ambiente Gerenciadas

**Para verificar** (via Lovable Dashboard):
1. Acesse: `Settings → Environment Variables`
2. Verifique presença de:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `LOVABLE_CRON_SECRET`

**NÃO expor valores** - apenas confirmar que existem.

### 3. Teste Controlado de Escrita

**Comando a executar** (via Lovable Cloud, não local):

```bash
# Opção A: Via curl no deploy
curl -X POST https://pixel-perfect-replica.lovelable.dev/api/cron/wallet-sync \
  -H "Authorization: Bearer $LOVABLE_CRON_SECRET"

# Opção B: Via gerenciador de tarefas do Lovable (se disponível)
# Agendar execução única de /api/cron/wallet-sync
```

**Output esperado**:
```json
{
  "status": "success",
  "mode": "full",
  "marketsProcessed": 5,
  "walletsProcessed": 18,
  "tradesInserted": 150,
  "tradesSkipped": 30,
  "anomaliesDetected": 3,
  "newWallets": 18,
  "errors": [],
  "timestamp": "2026-11-21T..."
}
```

### 4. Verificação de Dados Persistidos

**Comando a executar no Lovable Cloud** (via SQL editor ou console):

```sql
-- Contagens esperadas após sincronização
SELECT COUNT(*) as wallet_count FROM wallet_addresses WHERE source='discovered';
SELECT COUNT(*) as trade_count FROM wallet_trades;
SELECT COUNT(*) as anomaly_count FROM trade_anomalies WHERE score > 0;
SELECT id, run_started_at, wallets_processed, trades_inserted 
FROM wallet_sync_runs 
ORDER BY run_started_at DESC 
LIMIT 1;
```

### 5. Leitura pelos Pro Terminal Readers

**Código a testar** (via console do Lovable ou script):

```typescript
import { readWatchedWallets, readWalletDetail } from "@/lib/pro-terminal-readers";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// Test 1: Lista carteiras monitoradas
const wallets = await readWatchedWallets(supabaseAdmin);
console.log("Watched wallets:", wallets.length);
wallets.slice(0, 3).forEach(w => {
  console.log(`  - ${w.address}: ${w.analytics?.total_trades} trades`);
});

// Test 2: Detalhe de carteira específica
if (wallets[0]?.id) {
  const detail = await readWalletDetail(supabaseAdmin, wallets[0].address);
  console.log(`Trades for ${detail.wallet?.address}:`, detail.trades.length);
}
```

---

## 🚨 ERROS COMUNS E SOLUÇÕES

### Erro: "Endpoint não encontrado (404)"
- **Causa**: Deploy não foi feito ou branch está incorreta
- **Solução**: Verificar deploy no Lovable Dashboard

### Erro: "Unauthorized (401)"
- **Causa**: LOVABLE_CRON_SECRET não configurado ou token expirado
- **Solução**: Recriar secret no Lovable Dashboard

### Erro: "Database connection error"
- **Causa**: SUPABASE_URL ou SERVICE_ROLE_KEY não configurados
- **Solução**: Verificar secrets em Lovable > Settings > Environment

### Erro: "wallet_addresses source violation"
- **Causa**: Código antigo com `source: "market"`
- **Solução**: Re-deploy com código atualizado (commit d11d40e)

### Erro: "value_usd cannot be inserted"
- **Causa**: Código tentando inserir em coluna GENERATED ALWAYS
- **Solução**: Re-deploy com código atualizado

---

## 📋 RESUMO DAS AÇÕES NECESSÁRIAS

### Pelo DONO do projeto (necessário):

1. **[ ] Verificar deploy no Lovable Cloud**
   - Dashboard → Project → Deploys
   - Confirmar branch `feature/7x-wallet-tracker-v2`

2. **[ ] Verificar secrets em Lovable Cloud**
   - Settings → Environment Variables
   - Confirmar: SUPABASE_URL, SERVICE_ROLE_KEY, CRON_SECRET

3. **[ ] Executar teste controlado**
   ```bash
   curl -X POST https://pixel-perfect-replica.lovelable.dev/api/cron/wallet-sync \
     -H "Authorization: Bearer $LOVABLE_CRON_SECRET"
   ```

4. **[ ] Verificar dados no banco**
   - SQL Editor do Lovable Cloud
   - Executar queries de verificação acima

5. **[ ] Testar Pro Terminal Readers**
   - Console do Lovable
   - Executar código de teste acima

---

## 🟢 DECLARAÇÃO DE SUCESSO

Só declarar **SUCESSO** após:
- ✅ Deploy verificado
- ✅ Secrets verificados
- ✅ Teste de escrita com trades reais executado
- ✅ Dados verificados em wallet_addresses, wallet_trades, wallet_sync_runs
- ✅ Pro Terminal readers retornando dados reais

**NÃO declarar sucesso se**:
- Apenas build local passou
- Apenas código foi commitado
- Apenas variáveis foram configuradas localmente
- Apenas SQL foi executado offline

---

## 📞 CONTATO PARA DIAGNÓSTICO

Se houver bloqueios de autenticação, deploy ou runtime:

1. **Screen do erro completo** (incluindo código de status HTTP)
2. **Log do Lovable Cloud** (Deployment Logs)
3. **Configuração atual dos secrets** (sem valores)
4. **Status do deploy** (Dashboard → Deployments)