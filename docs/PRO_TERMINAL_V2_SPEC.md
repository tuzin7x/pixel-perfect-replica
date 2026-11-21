# 7X INTELLIGENCE V2 — ESPECIFICAÇÃO COMPLETA (29 SEÇÕES)

## SEÇÃO 1 — VISÃO GERAL DO PRO TERMINAL V2

O **Pro Terminal V2** é a central privada de inteligência de mercado do 7x para partidas de CS2 e acompanhamento do Polymarket.
Seu objetivo é integrar, em uma interface única e sem custos adicionais, três grandes eixos:

1. **Market Flow Real de CS2**: leitura ao vivo e histórica dos mercados do Polymarket associados às partidas ativas.
2. **Wallet Intelligence Engine**: rastreamento de carteiras públicas, agrupamento por relevância, análise de P&L, taxa de acerto e fluxo de apostas.
3. **Anomaly Radar**: algoritmo de pontuação (0–100) que identifica movimentações atípicas em partidas (volume anormal, compras repetidas por poucas carteiras, movimentação brusca de odds).

**IMPORTANTE**: Todas as funcionalidades respeitam estritamente as regras de `AGENTS.md`. O Polymarket é mantido exclusivamente como **preço de referência** (R24/R46/R53). Nenhuma probabilidade do modelo bot oficial é alterada ou influenciada por carteiras ou odds de mercado.

---

## SEÇÃO 2 — ARQUITETURA DE DADOS E TABELAS (MIGRAÇÃO 0180)

Todas as tabelas foram desenhadas como **append-only** (R20–R22) com triggers de imutabilidade e RLS de leitura para usuários autenticados.

### Estrutura das Tabelas:
- `public.wallet_addresses`: cadastro e estado de monitoramento das carteiras.
- `public.wallet_trades`: histórico imutável de negociações (BUY/SELL) via Polymarket Data API v2.
- `public.wallet_positions`: reconstituição de posições abertas/fechadas.
- `public.wallet_analytics`: consolidação diária/por mercado de métricas (P&L, win rate, Sharpe).
- `public.match_market_links`: mapeamento entre `matches.id` do 7x e `condition_id` do Polymarket.
- `public.trade_anomalies`: registros individuais de anomalias detectadas.
- `public.match_anomaly_scores`: pontuação consolidada por partida (0–100).
- `public.wallet_activity_timeline`: linha do tempo de eventos de carteira.

---

## SEÇÃO 3 — MÓDULO WALLET TRACKER & API POLYMARKET

A integração utiliza exclusivamente a **Polymarket Data API v2** pública (`https://data-api.polymarket.com/v2`):

Endpoints Utilizados:
- `GET /v2/trades?user=<addr>&condition=<id>&limit=100&cursor=<cursor>`
- `GET /v2/activity?user=<addr>&limit=100&cursor=<cursor>`
- `GET /v2/positions?user=<addr>&limit=100&cursor=<cursor>`
- `GET /v2/status`

Regras de Validação:
- Endereços Ethereum: `/^0x[0-9a-fA-F]{40}$/`
- Condition IDs: `/^0x[0-9a-fA-F]{64}$/`
- Latência calculada via `Date.parse(received_at) - Date.parse(timestamp)`

---

## SEÇÃO 4 — ALGORITMO DO ANOMALY RADAR (SCORE 0–100)

O **Anomaly Radar** calcula uma pontuação composta para cada partida com mercado Polymarket ativo.

### Fórmula do Score:
`Score = (SubScore_Volume * 0.35) + (SubScore_Concentracao * 0.25) + (SubScore_Timing * 0.20) + (SubScore_DesvioOdds * 0.20)`

1. **SubScore_Volume (0–100)**: avalia volume negociado nos últimos 15 min comparado à média móvel de 2h.
2. **SubScore_Concentração (0–100)**: proporção de volume vinda das TOP 3 carteiras ativas na partida.
3. **SubScore_Timing (0–100)**: concentração de compras/vendas grandes em um raio de 5 min antes de mudanças de lineup/notícias.
4. **SubScore_DesvioOdds (0–100)**: variação da odd em relação à odd de abertura (> 10pp = alta anomalia).

Categorias de Alerta:
- **0 – 49**: Normal (Verde)
- **50 – 69**: Atenção (Amarelo)
- **70 – 84**: Anomalia Relevante (Laranja)
- **85 – 100**: Anomalia Crítica / Suspeita de Insider (Vermelho)

---

## SEÇÃO 5 — MARKET FLOW INTEGRATION

O módulo **Market Flow** apresenta a pressão compradora vs. vendedora por resultado de partida:

- Leitura de fluxo acumulado em USD por janela temporal (15m, 1h, 24h, total).
- Indicador visual de saldo de fluxo (`Net Flow = Buy Volume - Sell Volume`).
- Histórico de profundidade e movimentação de linha integrado aos ticks armazenados (`polymarket_odds_ticks`).

---

## SEÇÃO 6 A 29 — DETALHAMENTO DE ROTAS, COMPONENTES E TESTES

### Rotas do Pro Terminal:
1. `/_authenticated/pro-terminal/` (Dashboard geral)
2. `/_authenticated/pro-terminal/wallets/` (Lista de carteiras)
3. `/_authenticated/pro-terminal/wallets/$address` (Perfil detalhado)
4. `/_authenticated/pro-terminal/matches/` (Partidas CS2 monitoradas)
5. `/_authenticated/pro-terminal/matches/$matchId` (Análise detalhada)
6. `/_authenticated/pro-terminal/anomaly/` (Ranking de anomalias)
7. `/_authenticated/pro-terminal/market-flow/` (Fluxo de mercado)
8. `/_authenticated/pro-terminal/settings/` (Configurações)

---
*Especificação mantida para continuidade entre sessões de desenvolvimento.*
