# Wallet Tracker V2 - Guia para Teste Live no Lovable Cloud

## CONFIRMAÇÕES INICIAIS

| Verificação | Status |
|-------------|--------|
| Projeto correto | ✅ pixel-perfect-replica (Lovable Cloud) |
| Branch | ✅ feature/7x-wallet-tracker-v2 |
| Migration 0180 | ✅ 9 tabelas criadas (wallet_addresses, wallet_trades, etc.) |
| Tabelas vazias | ✅ 0 registros (confirmado pelo usuário) |

---

## 🎯 TESTE CONTROLADO PASSO A PASSO

### NO Lovable Cloud Dashboard:

#### 1. Verificar Deploy
```
Acesse: Lovable Dashboard → Seu Projeto → Deployments
Confirme: "In sync with GitHub" para branch feature/7x-wallet-tracker-v2
```

#### 2. Executar Teste via Endpoint
```
URL: /api/cron/run-wallet-test
Método: POST
Headers:
  Authorization: Bearer <seu TOKEN>
```

#### 3. Alternativa: Via run-wallet-test.ts direto
Se o endpoint acima não funcionar, use:
```
POST /api/cron/wallet-sync
Authorization: Bearer <seu TOKEN>
```

---

## 📊 O QUE O TESTE RETORNA

### Output Esperado:
```json
{
  "diagnostics": {
    "timestamp": "2026-11-21T...",
    "SUPABASE_URL": "configurado",
    "SERVICE_ROLE_KEY": "configurado", 
    "CRON_SECRET": "configurado"
  },
  "steps": [
    "Iniciando sincronização controlada",
    "Sync concluído",
    "Processed: X markets, Y wallets"
  ],
  "records": {
    "walletsInserted": 18,
    "tradesInserted": 150,
    "tradesSkipped": 30,
    "anomalies": 3
  },
  "errors": [],
  "status": "success"
}
```

---

## 🔍 VERIFICAÇÃO PÓS-TESTE NO SQL EDITOR

### Comandos SQL para executar:

```sql
-- 1. Verificar sync runs
SELECT id, run_started_at, wallets_processed, trades_inserted, trades_skipped, error_count 
FROM wallet_sync_runs 
ORDER BY created_at DESC 
LIMIT 5;

-- 2. Contar carteiras
SELECT COUNT(*) as total FROM wallet_addresses WHERE source='discovered';
SELECT source, COUNT(*) FROM wallet_addresses GROUP BY source;

-- 3. Contar trades
SELECT COUNT(*) as total FROM wallet_trades;

-- 4. Verificar wallets com dados reais
SELECT id, address, source, first_observed_at, last_activity_at, created_at
FROM wallet_addresses 
WHERE source='discovered' 
ORDER BY last_activity_at DESC 
LIMIT 3;

-- 5. Verificar trades com FK real
SELECT wt.id, wt.transaction_hash, wt.condition_id, wt.side, wt.size, wt.price, wt.timestamp, wa.address as wallet_address
FROM wallet_trades wt
JOIN wallet_addresses wa ON wt.wallet_id = wa.id
LIMIT 3;
```

---

## 🚨 SE O TESTE FALHAR

### Erro: "Endpoint não encontrado (404)"
- **Causa**: Deploy não foi feito após o commit
- **Ação**: Lovable Dashboard → Deployments → "Deploy" ou "Resync"

### Erro: "Unauthorized (401)"
- **Causa**: Token inválido ou LOVABLE_CRON_SECRET não configurado
- **Ação**: Lovable Dashboard → Settings → Environment Variables
  - Verificar se `LOVABLE_CRON_SECRET` está configurado
  - Copiar o valor correto

### Erro: "Database connection error"
- **Causa**: Credenciais Supabase não configuradas
- **Ação**: Lovable Dashboard → Settings → Environment Variables
  - Verificar `SUPABASE_URL` format (deve começar com https://)
  - Verificar `SUPABASE_SERVICE_ROLE_KEY` (não mostrar valor)

### Erro: "wallet_addresses source violation"
- **Causa**: Código antigo com source="market"
- **Ação**: Re-deploy com branch correta (commit d11d40e)

### Erro: "value_usd cannot be inserted"
- **Causa**: Código tentando inserir em coluna GENERATED
- **Ação**: Re-deploy com branch correta

---

## ✅ CRITÉRIO DE SUCESSO

Considerar sucesso quando:

1. ✅ Endpoint `/api/cron/wallet-sync` responde a POST com status 200
2. ✅ Output JSON mostra `status: "success"` ou `status: "partial"`
3. ✅ `records.tradesInserted > 0` ou `records.tradesSkipped > 0`
4. ✅ SQL Editor mostra registros em:
   - `wallet_addresses` (source='discovered')
   - `wallet_trades`
   - `wallet_sync_runs`
5. ✅ IDs são UUIDs válidos (formato: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)

---

## 📝 NOTAS FINAIS

- **Não autorizo**: cron permanente de 5 segundos
- **Não autorizo**: publicação do site  
- **Não autorizo**: alterações em tabelas históricas
- **Não autorizo**: migrações adicionais
- **Confirme**: que Elo, palpites, settlement permanecem intactos

---

## 📞 PARA O DONO DO PROJETO

**Se o teste não for possível no Preview**, o bloqueio provavelmente é:

1. **Credenciais não configuradas** - Verificar Settings → Environment Variables
2. **Deploy não concluído** - Verificar Deployments → Re-deploy
3. **RLS bloqueando escrita** - Normal para tabela com service_role ALL

**Ação necessária**: Configurar secrets e fazer deploy antes do teste.

---

## 🔗 LINKS ÚTEIS

- Commit final: `c6fc9c6` - "docs: add debug endpoint for wallet-sync verification"
- Migration: `drizzle/migrations/0180_wallet_tracking.sql`
- Endpoint teste: `/api/cron/run-wallet-test`
- Endpoint principal: `/api/cron/wallet-sync`