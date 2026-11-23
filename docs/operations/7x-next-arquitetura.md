# Mapa de responsabilidades (7x NEXT, seção 14)

Separação usada no código desde 23/11/2026. Não houve reorganização em massa de pastas: o prompt pede ganho funcional, não milhares de linhas movidas.

| Camada | Onde | Regra |
|---|---|---|
| **Domínio (lógica pura, testada)** | `src/lib/engine/` — `match-integrity.ts` (índice e relatório), `money-flow.ts` (fluxo), `wallet-edge.ts` (acerto contra o preço), `wallet-network.ts` (rede), `monitor-validation.ts` (validação), `latency.ts`, `copytrade.ts` (simulação), `order-ticket.ts` (prévia em micro-unidades), `trading-guards.ts` (guardas de ordem real) | sem rede, sem banco, sem `Date.now()` escondido; cada arquivo tem `.test.ts` |
| **Integrações** | `src/lib/polymarket/` (Data API v2, Gamma, CLOB, WebSocket), `src/lib/trading.server.ts` (SDK oficial de ordens, só no servidor) | timeout, nenhuma chave no navegador, geoblock respeitado |
| **Servidor: leitura e ação** | `*.server.ts` (`integrity-monitor`, `operations`, `alerts`, `ops-control`, `trading`) e `*.functions.ts` (server functions com `requireSupabaseAuth` + `assertTerminalAdmin`) | toda escrita pelo service role no servidor; validação de entrada no `.validator` |
| **Jobs** | `/api/public/jobs/*`: `wallet-sync` (coleta a cada 5 min e copytrade real), `research` (passos `integridade` e `sinais`), `settle`, `cs2-sync` | uma fila pesada (`engine/job-queue.ts`); falha num passo não derruba os outros |
| **Persistência** | `drizzle/migrations/` (0185 monitor, 0186 auditoria, 0187 chaves dos módulos, 0188 ordens reais) | aditivas; tabelas de histórico append-only com gatilho; RLS só leitura para admin |
| **Hooks de UI** | `src/lib/use-*.ts`, `useQuery` com `staleTime` e `meta.persist:false` para dados sensíveis | visões técnicas recolhidas só buscam dados quando abertas (`LazyDetails`) |
| **Componentes visuais** | `src/features/terminal/components/`, `src/features/operations/`, `src/features/home/` | o componente não calcula regra de negócio; usa o domínio |

## Identidade e dinheiro
- **Partida ↔ mercado ↔ lado:** `match_market_links` com `resolveOutcomeSides` pelo nome do time, nunca pela posição.
- **Valores de ordem:** centavos inteiros (`amount_cents`) e micro-unidades na prévia (`order-ticket.ts`); quem assina o valor final é o SDK oficial.
- **Um só indicador de direção do dinheiro:** `directionalFills` (`match-integrity.ts`), usado pelo índice e pelo fluxo.

## Arquivos grandes conhecidos
`painel-dashboard.tsx` (≈ 940 linhas), `wallet-profile-view.tsx` (≈ 890), `market-flow-view.tsx` e `matches-view.tsx` (visões técnicas antigas, agora recolhidas). A divisão fica para quando uma mudança funcional nelas exigir.
