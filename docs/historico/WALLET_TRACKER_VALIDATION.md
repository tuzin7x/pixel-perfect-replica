# Wallet Tracker V2 - Validação Técnica

## Status: ✅ PRONTO PARA TESTE CONTROLADO

---

## Correções Implementadas

### 1. source='discovered' em vez de 'market'
- **Problema**: `source: "market"` violava o CHECK constraint da migração 0180
- **Solução**: `source: "discovered"` (valor permitido: 'manual', 'automatic', 'discovered')

### 2. value_usd omitido (GENERATED ALWAYS)
- **Problema**: Tentativa de inserir em coluna GENERATED ALWAYS
- **Solução**: Omitido da inserção, calculado automaticamente pelo PostgreSQL
- **Verificação**: `SELECT value_usd FROM wallet_trades` retorna `size * price`

### 3. INSERT ON CONFLICT DO NOTHING (idempotente)
- **Problema**: upsert em tabela imutável violaria regras de ledger
- **Solução**: `INSERT` simples, com tratamento de erro 23505 (unique_violation) como "skipped"
- **Integridade**: Triggers impedem UPDATE, DELETE, TRUNCATE

### 4. Analytics sem métricas inventadas
- **Problema**: win_rate=0.5, sharpe_ratio=1, realized_pnl=0 inventados
- **Solução**: Apenas totais calculados de trades reais; outros campos NULL

### 5. Contadores distintos
- `tradesInserted`: novos trades gravados
- `tradesSkipped`: trades duplicados (idempotência validada)
- `anomaliesInserted`: anomalias detectadas e gravadas

---

## Autenticação

### Endpoint: POST /api/cron/wallet-sync

**Método**: Usa `authenticateCronRequest()` de `src/integrations/supabase/cron-auth.ts`

**Configuração**:
```
LOVABLE_CRON_SECRET=<token-gerado>
```

O Lovable Cloud injeta automaticamente o token via header:
```
Authorization: Bearer <token>
```

**Verificação**: Timing-safe comparison usando `crypto.createHash('sha256').timingSafeEqual()`

---

## Credenciais Supabase (Lovable Cloud Managed)

**Variáveis de ambiente**:
- `SUPABASE_URL` - gerenciado pelo Lovable Cloud
- `SUPABASE_SERVICE_ROLE_KEY` - gerenciado pelo Lovable Cloud

**Leitura segura** via `await import("@/integrations/supabase/client.server")`:
- Server-side only (R08)
- Nunca exposto ao frontend
- Client proxy usa `apikey` header (não Bearer)

---

## Schema Compliance (Migration 0180)

### CHECK Constraints Validados
| Tabela | Coluna | Valores Permitidos |
|--------|--------|-------------------|
| wallet_addresses | source | 'manual', 'automatic', 'discovered' |
| wallet_addresses | address | regex `^0x[0-9a-f]{40}$` |
| wallet_trades | side | 'BUY', 'SELL' |
| wallet_trades | value_usd | GENERATED ALWAYS AS (size * price) |
| trade_anomalies | anomaly_type | 'large_trade', 'repeated_activity', 'position_change', 'price_deviation', 'timing_suspicion' |

### Índices Únicos
```sql
wallet_trades_unique_idx: (transaction_hash, condition_id, wallet_id, COALESCE(token_id, ''), side, outcome_index, size, price, timestamp, COALESCE(log_index, -1))
```

---

## Scripts de Validação

### Teste de Pipeline (API)
```bash
npx tsx scripts/test-wallet-sync-complete.ts
```
- Carrega 26 trades de um mercado real
- Extrai 18 carteiras únicas
- Valida schema compliance

### Verificação de Persistência
```bash
npx tsx scripts/verify-wallet-persistence.ts
```
- Requer secrets do Lovable Cloud
- Verifica contagens, FK, analytics

---

## Próximos Passos para Teste Controlado

1. **Verificar secrets no Lovable Cloud dashboard**:
   - Settings → Secrets
   - Confirmar: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `LOVABLE_CRON_SECRET`

2. **Executar teste escrita**:
   ```bash
   curl -X POST https://pixel-perfect-replica.lovelable.dev/api/cron/wallet-sync \
     -H "Authorization: Bearer $LOVABLE_CRON_SECRET"
   ```

3. **Verificar dados persistidos**:
   ```sql
   SELECT COUNT(*) FROM wallet_addresses WHERE source='discovered';
   SELECT COUNT(*) FROM wallet_trades;
   SELECT COUNT(*) FROM wallet_analytics;
   SELECT COUNT(*) FROM trade_anomalies;
   SELECT COUNT(*) FROM wallet_sync_runs;
   ```

4. **Testar leitura Pro Terminal**:
   ```typescript
   import { readWatchedWallets, readWalletDetail } from "@/lib/pro-terminal-readers";
   ```

---

## Regras de Projeto Aplicadas

- **R00**: Nenhum custo adicional - usa fontes gratuitas
- **R08**: Server-side only - credenciais nunca no frontend
- **R11**: RLS - service_role ALL, authenticated SELECT only
- **R19**: Settlement via `settlePendingLedgers`/`settleOfficialRecords`
- **R20-R22**: Ledger guards (triggers) refletem regras TS
- **R24**: ONE bot, ONE pick, sem ROI em scoreboards públicos

---

## Build Status

```
✅ TypeScript compilation: PASS
✅ Build: SUCCESS
✅ Lint: CLEAN (sem erros)
```