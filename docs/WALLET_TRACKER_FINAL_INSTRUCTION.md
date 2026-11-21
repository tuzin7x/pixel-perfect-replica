# Wallet Tracker V2 - Instruções Finais para Teste Controlado

## 📋 RESUMO DA SITUAÇÃO

| Item | Status |
|------|--------|
| Código corrigido | ✅ Commitado (d11d40e) |
| Build local | ✅ Sucesso |
| GitHub sincronizado | ✅ Sim (via Lovable) |
| Deploy no Lovable | ⚠️ Precisa ser feito |

---

## 🎯 AÇÃO A SER TESTADA

**Teste controlado de escrita** nas tabelas `wallet_addresses`, `wallet_trades`, `wallet_sync_runs` usando trades reais de CS2 da Polymarket.

---

## 🔧 INSTRUÇÕES EXATAS PARA O TESTE

### Passo 1: Verificar Deploy no Preview

1. Acesse: **Lovable Cloud → Seu Projeto**
2. Clique em: **Deploy** (ou **Preview**)
3. Procure por: **"In sync with GitHub"**
   - ✅ Se aparecer: Deploy está sincronizado
   - ❌ Se não aparecer: Clique em "Deploy" ou "Resync"

### Passo 2: Testar Endpoint de Debug (Recomendado)

Este endpoint retorna mais detalhes sem fazer escrita:

1. Copie o endpoint: `/api/cron/debug-wallet-sync`
2. No Lovable Cloud, procure por **"Run Job"** ou **"Test Endpoint"**
3. Execute:

```
POST https://pixel-perfect-replica.lovelable.dev/api/cron/debug-wallet-sync
Authorization: Bearer [seu LOVABLE_CRON_SECRET]
```

**Output esperado**:
```json
{
  "timestamp": "2026-11-21T...",
  "env": {
    "SUPABASE_URL": "set",
    "SUPABASE_SERVICE_ROLE_KEY": "set",
    "LOVABLE_CRON_SECRET": "set"
  },
  "status": "success",
  "syncResult": {
    "status": "success" | "partial" | "error",
    "marketsProcessed": 5,
    "walletsProcessed": 18,
    "tradesInserted": 150,
    "tradesSkipped": 30,
    "anomaliesDetected": 3,
    "errors": []
  }
}
```

### Passo 3: Teste Controlado Final

Se o debug funcionar, execute o endpoint principal:

```
POST https://pixel-perfect-replica.lovelable.dev/api/cron/wallet-sync
Authorization: Bearer [seu LOVABLE_CRON_SECRET]
```

### Passo 4: Verificar Resultados

**Via Lovable Cloud SQL Editor** (Dashboard → SQL Editor):

```sql
-- Contagem de carteiras
SELECT COUNT(*) as wallet_count FROM wallet_addresses WHERE source='discovered';

-- Contagem de trades
SELECT COUNT(*) as trade_count FROM wallet_trades;

-- Último sync
SELECT id, run_started_at, wallets_processed, trades_inserted, trades_skipped, error_count 
FROM wallet_sync_runs 
ORDER BY run_started_at DESC 
LIMIT 1;

-- Exemplo de wallet com ID real
SELECT id, address, source, first_observed_at, last_activity_at 
FROM wallet_addresses 
WHERE source='discovered' 
LIMIT 3;
```

---

## 🚨 SE HOUVER ERROS

### Erro: "Endpoint não encontrado (404)"
- **Solução**: Verificar se o projeto foi deployado após o commit

### Erro: "Unauthorized (401)"
- **Solução**: Verificar LOVABLE_CRON_SECRET em Settings → Environment Variables

### Erro: "Database connection error"
- **Solução**: Verificar SUPABASE_URL e SERVICE_ROLE_KEY em Settings → Environment Variables

---

## ✅ CRITÉRIO DE SUCESSO

Só considerar sucesso quando:

1. [ ] Debug endpoint retorna `{status: "success", env: {all "set"}}`
2. [ ] Sync endpoint retorna trades realmente inseridos
3. [ ] SQL Editor mostra registros em wallet_addresses, wallet_trades, wallet_sync_runs
4. [ ] IDs são UUIDs válidos (não strings)

---

## 📝 NOTAS

- **Não autorizo** cron permanente de 5 segundos
- **Não autorizo** publicação do site
- **Não autorizo** alterações em tabelas históricas
- **Não autorizo** modificações em Elo, settlement
- **Migração 0180** já foi aplicada (9 tabelas novas)

---

## 🔗 LINKS ÚTEIS

- **Branch no GitHub**: `feature/7x-wallet-tracker-v2`
- **Último commit**: `d11d40e` - fix wallet tracking
- **Migration**: `drizzle/migrations/0180_wallet_tracking.sql`
- **Endpoint principal**: `POST /api/cron/wallet-sync`
- **Endpoint debug**: `POST /api/cron/debug-wallet-sync`