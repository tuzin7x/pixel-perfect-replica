# 7X Intelligence - Auditoria Técnica do Terminal Pro

**Data:** 2026-11-21
**Branch:** feature/7x-wallet-tracker-v2
**SHA atual:** a907999

## Visão Geral

Auditoria do Terminal Pro para identificar e corrigir defeitos críticos antes da validação final.

---

## FASE 1: AUDITORIA DO ESTADO REAL

### Estado da Branch Atual

```
a907999 feat: implementar submenus expansíveis de navegação
17193af fix: corrigir import Radio e preparar para submenus
6755b93 fix: corrigir erro tradesData.reduce e readAnomalyRanking
89850c4 chore: remover banner Arena de Palpites e ocultar Coins/XP
56e1f1a refactor: reorganizar navegação do Terminal Pro para uso privado
0d3336c feat: wallet tracker v2 - corrigir nomes de equipes e anomalies
7b1c210 fix: Dashboard view - volume real 24h, anomalias reais, status dinâmico
96ae17a fix: Wallet List View - readWatchedWallets, anomaly count, volume
fc9137a fix: Pro Terminal readers corrections for Etapa 2
60bcbd3 Terminal Pro: lucro, taxa de acerto, queda máxima e operações sem dado medido aparecem como — em vez de 0
```

### Dados de Sincronização Real (do dono)
- 36 carteiras armazenadas
- 400 trades públicos reais
- 36 resumos de carteira
- 17 anomalias registradas
- Última execução: 27.1 segundos

---

## FASE 2: CORREÇÕES CRÍTICAS DE DADOS

### A. Rastreador de Carteiras

**Arquivos:**
- `src/lib/pro-terminal-readers.ts`
- `src/components/pro-terminal/wallet-list-view.tsx`

**Problemas Identificados:**

1. **Filtragem incorreta em readWatchedWallets**
   - Atualmente filtra por `source = 'discovered'`
   - Isso exclui carteiras manuais ou automáticas
   - **Causa:** Linha 174 em pro-terminal-readers.ts

2. **Relacionamento analytics**
   - wallet_analytics pode não ter join adequado
   - pode retornar array quando objeto era esperado
   - **Causa:** Estrutura de JOIN em wallet-list-view.tsx

3. **Fallback "1 trade"**
   - Usado quando analytics não está disponível
   - Representação enganosa
   - **Causa:** Linha 145 em wallet-profile-view.tsx

**Testes Necessários:**
- [ ] Verificar dados de analytics para carteira com trades reais
- [ ] Verificar volume total calculado corretamente
- [ ] Verificar se anomalias são mostradas corretamente

### B. Radar de Anomalias

**Arquivos:**
- `src/components/pro-terminal/anomaly-radar-view.tsx`
- `src/lib/pro-terminal-readers.ts`

**Problemas Identificados:**

1. **Leitura de trade_anomalies vs match_anomaly_scores**
   - readAnomalyRanking consulta match_anomaly_scores
   - Anomalies individuais em trade_anomalies
   - **Causa:** Arquitetura de dados não está alinhada

2. **String de select aninhada em readMatchAnomalies**
   - Parênteses podem estar incorretos
   - **Causa:** Linha 241-244 em pro-terminal-readers.ts

3. **Nomes de equipes gerados a partir de IDs**
   - Não representam nomes verdadeiros
   - **Causa:** readAnomalyRanking não faz join adequado com teams/tournaments

**Testes Necessários:**
- [ ] Verificar se 17 anomalias reais aparecem
- [ ] Verificar associação com matches
- [ ] Verificar scores e tipos de anomalia

### C. Fluxo de Mercado

**Arquivos:**
- `src/components/pro-terminal/market-flow-view.tsx`
- `src/lib/pro-terminal-readers.ts`
- `src/components/pro-terminal/matches-view.tsx`

**Problemas Identificados:**

1. **Team names hardcoded como "Team 1" e "Team 2"**
   - readMarketFlow não resolve nomes reais
   - **Causa:** Falta de join com teams/tournaments

2. **Contador de partidas**
   - Não reflete mercados com odds verificáveis

**Testes Necessários:**
- [ ] Verificar dados reais de volume de compras/vendas
- [ ] Verificar nomes de equipes
- [ ] Verificar condition_id e links Polymarket

### D. Dashboard do Terminal Pro

**Arquivos:**
- `src/components/pro-terminal/dashboard-view.tsx`

**Problemas Identificados:**

1. **Volume 24h = $0**
   - tradesData pode estar vazio ou undefined
   - **Causa:** Query pode estar errada ou dados podem não estar sincronizados

2. **Anomalias = 0**
   - Usa readAnomalyRanking corretamente?
   - **Causa:** Precisa verificar dados reais

3. **"1 trade" fallback**
   - Enganoso quando analytics faltam
   - **Causa:** wallet-profile-view.tsx linha 145

4. **Status do monitor**
   - Consulta wallet_sync_runs via cliente
   - Pode violar RLS
   - **Causa:** Query direta no cliente

**Testes Necessários:**
- [ ] Verificar volume real de trades
- [ ] Verificar anomalias detectadas
- [ ] Verificar status de sincronização
- [ ] Verificar cards responsivos

---

## FASE 3: NAVEGAÇÃO E SIDEBAR

**Arquivos:**
- `src/components/app-sidebar-nav.tsx` (NOVO)
- `src/components/app-shell.tsx`

**Problemas Identificados:**

1. **Categorias com um item podem estar ocultas**
   - Painel, Partidas, Administração sem botão de toggle
   - **Causa:** Lógica de expansão depende de isExpanded sem botão

2. **Uso de require() para ícones**
   - `require("lucide-react").Trophy` em HIDDEN_NAV_ITEMS
   - Pode causar erros em runtime ESM
   - **Causa:** App-shell.tsx linha 189

3. **Duplicação de definições de navegação**
   - SIDE_NAV em app-shell.tsx
   - NAV_CATEGORIES em app-sidebar-nav.tsx
   - **Causa:** Manutenção difícil

---

## FASE 4: INTERFACE RESPONSIVA

**Problemas Identificados:**

1. **Cards comprimidos em 1024px**
   - Grid de 4 colunas pode estar muito apertado
   - **Causa:** CSS do dashboard-view.tsx

2. **Rolagem horizontal**
   - Cards ultrapassando espaço
   - **Causa:** min-width e overflow não configurados corretamente

3. **Links de Ações Rápidas**
   - Precisam renderizar visivelmente
   - **Causa:** Verificar se botões estão visíveis

---

## FASE 5: FUNCIONALIDADES INCOMPLETAS

**Problemas Identificados:**

1. **Busca sem lógica**
   - Input de busca sem handlers

2. **Filtros sem ação**
   - Select de classificação sem onChange

3. **Botões "Ver mais" sem paginação real**

---

## FASE 6: LIMPEZA DO MODO PRIVADO

**Arquivos:**
- `src/components/user-avatar.tsx`
- `src/components/app-shell.tsx`

**Problemas:**

1. **ProfileMenu ainda mostra gamificação**
   - Nível, XP, Rank, Coins
   - Preciso ocultar no modo privado

---

## FASE 7: SEGURANÇA

**Arquivos:**
- `src/routes/api/cron/run-wallet-test.ts`

**Problemas:**

1. **Rota temporária não removida**
   - API de teste pode expor dados sensíveis
   - **Causa:** Precisa ser removida ou desativada

---

## CHECKLIST DE VALIDAÇÃO

### Testes a Executar:

1. [ ] TypeScript e build (`npm run build`)
2. [ ] Dashboard carrega com dados reais
3. [ ] Carteiras mostram trades reais
4. [ ] Anomalias aparecem (17 registradas)
5. [ ] Volume de trades > $0
6. [ ] Status do monitor funcional
7. [ ] Sidebar expande/colapsa corretamente
8. [ ] Submenus Polymarket Fixers e Validação funcionais
9. [ ] Ações Rápidas visíveis e clicáveis
10. [ ] Mobile responsiveness
11. [ ] Acessibilidade (tab navigation)
12. [ ] RLS respeitado (dados protegidos)
13. [ ] Nenhum dado fictício na interface

---

## PRIORIDADES DE CORREÇÃO

### CRÍTICAS (devem ser corrigidas antes da validação):
1. Dashboard Volume 24h deveria mostrar valor real
2. Anomalias do Radar deveria mostrar 17 registradas
3. Sidebar submenus funcionais
4. Ações Rápidas visíveis

### ALTAS:
1. Carteiras mostram trades reais
2. Fluxo de Mercado com nomes reais
3. ProfileMenu sem gamificação

### MÉDIAS:
1. Responsividade corrigida
2. Filtros funcionais
3. Paginação implementada

### BAIXAS:
1. Limpeza de código
2. Comentários atualizados