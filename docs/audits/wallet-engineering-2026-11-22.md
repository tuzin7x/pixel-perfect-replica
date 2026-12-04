# Wallet Tracking — engenharia e validação, 22/11/2026

## Resultado implementado

- As seis abas e o redesign integrado em `bd5c41c` foram preservados. Base de trabalho: `72cdda6`, descendente de `bd5c41c`, branch `feature/7x-wallet-tracker-v2`.
- Destaque padrão exige **US$ 1.000 por operação individual**, inclusive exatamente US$ 1.000. Entradas acumuladas de US$ 600 + US$ 600 não qualificam a carteira para o destaque padrão. O armazenamento permanece completo para reconstrução e o fluxo agregado continua mostrando o volume observado total.
- Uma carteira elegível passa a mostrar sua última operação **acima do limite**, não uma operação posterior de US$ 10. O limite configurável existente permanece; a consulta pública tem piso explícito de US$ 1.000 e respeita limites maiores na tela.
- Leitura do catálogo não para mais nas primeiras 100 carteiras: paginação sob o orçamento complete-or-error existente. Isso importa porque existem 1.142 carteiras registradas, das quais só 32 têm uma operação >= US$ 1.000.
- Uma única regra reutiliza a validação de `size * price` e `value_usd` canônico. Shares/cotas e dólares são apresentados separadamente; timestamps inválidos/futuros e valores incompatíveis não são promovidos.
- Cards de movimentos apresentam o ocorrido, motivo da atenção, partida/lado, evidência e limites. Drill-down contém operações ordenadas, valor, quantidade, preço, horários e links aos registros. Inventário completo, encerramento da posição, intenção, insider/fraude e lucro não são afirmados.
- “Mudança de lado” agora exige outcomes **binários 0/1**, além dos controles existentes de mesma carteira/condição, SELL antes de BUY, janela <= 5 min, valor e deduplicação. Outro resultado de um mercado não binário não é chamado de “oposto”. Mesma regra no detector de tela e na reconstrução entre páginas do coletor.
- Consulta pública recusa anexar um resultado Gamma quando o conditionId, token ou outcome não coincide com o fill. Não modifica operações armazenadas.
- Painel mostra inseridos/repetições ignoradas, consultas efetivas, páginas/tarefas de histórico e HTTP 429 recente; não expõe issues brutos ou credenciais. Removida mensagem incorreta que sugeria inexistência de armazenamento/agendamento.
- Correção pontual de marcação inválida do cartão de carteira que causava aviso React (`div` dentro de `p`). Metadados faltantes das páginas foram completados, sem alterar seus componentes nem lógica.

## Diagnóstico real (somente SELECT)

| Medição | Inicial, snapshot anterior | Reconsulta em 17:22Z |
|---|---:|---:|
| wallet_trades | 4.374 | 4.478 |
| match_market_links | 26 | 26 |
| trade_anomalies | 97 | 98 |
| wallet_sync_runs | 38 | 40 |
| wallet_activity_timeline | 627 | 644 |
| Operações >= US$ 1.000 | 65 | 66 |
| Carteiras com operação >= US$ 1.000 | 32 | 32 |

O crescimento é do **coletor já existente**, não de uma sincronização disparada nesta continuação. Último sync consultado: `2026-11-22T17:19:00.767Z`. Schedule gerenciado incremental já ativo a cada 5 min (288/dia), sem alteração. Há HTTP 429 em execuções anteriores: a retomada é adiada, não aumentei frequência ou número de consultas.

Snapshot de 17:09Z: 106 operações inseridas, zero ignoradas/erros, status partial; 22 tarefas de histórico, 106 verificações entre páginas, zero capped/unavailable. Lag da origem p50 ~29 min / p95 ~7,8 h: **não é feed ao vivo integral**. `terminalAvailability=not_observed` não atesta o estado da partida.

No snapshot inicial, `value_usd` é gerado por `size * price`; discrepâncias > US$ 0,01 = 0. Agrupamento de duplicatas na chave examinada = 0. A chave composta e INSERT ON CONFLICT DO NOTHING permanecem. Não foi refeita a classificação de alertas históricos.

## Auditoria dos 26 vínculos

Duas consultas públicas Gamma, em lotes bounded de conditionIds. Os 26 retornaram com correspondência **exata da condição**, evento/mercado CS2 identificável, dois tokens e contexto compatível com a mesma partida canônica, usando o verificador conservador existente. Nenhum foi escrito, corrigido por nome parecido ou removido.

**Limite importante:** não foi estabelecido um ID de fixture compartilhado diretamente entre Gamma e o provedor da agenda. O contexto (equipes/outcomes, formato e kickoff ±15 min, evento único) reforça, mas não substitui esse identificador. Portanto o resultado é **26 contextualmente consistentes**, não “26 atestados por ID de partida comum”. Prova por vínculo: `wallet-links-2026-11-22.json`.

## Segurança, SQL e histórico

- POST sem autorização no publicado: `/api/cron/wallet-sync` HTTP **401** e `/api/public/jobs/wallet-sync` HTTP **401**. Não foi enviado segredo nem executada coleta manual.
- Policies reais consultadas confirmam leitura administrativa nas tabelas Wallet e escrita do serviço; `wallet_sync_runs` não é lida diretamente pelo navegador. Função administrativa verifica o papel no servidor.
- Conta atual autenticada: apenas papel `user`; visita ao Terminal redirecionou ao Painel, como definido. **Leitura visual dos dados reais no Terminal com admin NÃO foi validada.** Não concedi papel, não falsifiquei resposta e não usei mocks no lugar de produção.
- Nesta continuação: **zero DDL/DML, zero migrações, zero writes manuais e zero alteração de schedules**.
- Transparência sobre trabalho anterior na mesma execução: 0181 foi aplicada em `0022_0181_wallet_terminal_private_reads.sql` (leitura administrativa em oito tabelas Wallet) e 0183 em `0023_0183_wallet_incremental_checkpoint.sql` (checkpoint/lease, RPC incremental e grants). Não reapliquei nem reverti. 0182 já estava aplicada. Não há prova de backup restaurável pelas ferramentas atuais; nenhum backup é presumido.
- Elo, previsões, palpites oficiais, odds históricas, settlement, Arena e resultados não receberam mudanças de código/lógica nesta continuação. Há apenas complemento de metadados em algumas rotas, incluindo Painel/ficha.
- Sem publicação automática, merge, force push ou alteração de main.

## Validação

- Suíte completa antes da última proteção adicional de outcome binário no wrapper entre páginas: **373 arquivos, 2.847/2.847 testes, exit 0**. Duração 175,91 s; testes usam fixtures isoladas, não substituem dados de produção.
- O harness registrou **build OK** após as alterações. Não executei build/typecheck manual adicional: o ambiente os executa automaticamente; isso não é prova de uma execução independente de `bun run build` de produção.
- Verificação final direcionada: **9 arquivos, 126/126 testes, exit 0**.
- Suíte completa final: **2.846 aprovados / 2.848, 373 arquivos**, exit 1: timeouts de 5s em `recorded-insights-z2.test.ts` (equipe substituída no card) e `first-paint/route-slot.test.ts` (stand-in do layout). Nenhuma asserção falhou; ambos passaram na repetição isolada (**15/15**, exit 0, 3,58s). Não alterei timeout, teste ou cobertura e não apresento essa execução completa como verde.
- Último registro do harness: **build OK em 2026-11-22T17:31:45Z**.
- Navegador autenticado comprovou que usuário comum não acessa o Terminal; nenhum erro de página na reprodução diagnóstica. Testes das abas passaram; inspeção visual admin e screenshots desktop/mobile dessas novas telas permanecem pendentes por autorização.

## Pendências e limites

1. Conta administrativa para comprovar a experiência visual com dados reais; a conta disponível não tem esse papel. Não ampliar permissões automaticamente.
2. ID comum entre provedores para atestar fixture por identidade direta; Gamma consultada não o fornece. Não confundir conditionId exato do mercado com ID de partida.
3. Cobertura histórica parcial e throttling externo (429) persistem. Backlog não significa captura integral ou resultado esportivo confiável.
4. Alertas antigos podem conter heurísticas legadas: permaneceram intactos. Não são renomeados como prova de mudança de lado sem reconstituir operações.

## Arquivos alterados

- `docs/audits/wallet-engineering-2026-11-22.md`
- `docs/audits/wallet-links-2026-11-22.json`
- `docs/roadmap.md`
- `src/components/pro-terminal/anomaly-radar-view.tsx`
- `src/components/pro-terminal/dashboard-view.tsx`
- `src/components/pro-terminal/large-movement-list.tsx`
- `src/components/pro-terminal/live-polymarket-source.tsx`
- `src/components/pro-terminal/wallet-list-view.tsx`
- `src/components/pro-terminal/wallet-trade-intelligence.tsx`
- `src/lib/pro-terminal-admin.server.ts`
- `src/lib/pro-terminal-admin.test.ts`
- `src/lib/pro-terminal-readers.test.ts`
- `src/lib/pro-terminal-readers.ts`
- `src/lib/terminal-large-movements.ts`
- `src/lib/terminal-live-source.server.test.ts`
- `src/lib/terminal-live-source.server.ts`
- `src/lib/terminal-transaction-evidence.test.ts`
- `src/lib/terminal-transaction-evidence.ts`
- `src/lib/use-terminal-large-movements.ts`
- `src/lib/wallet-cross-page-switches.test.ts`
- `src/lib/wallet-cross-page-switches.ts`
- `src/routes/_authenticated/admin.tsx`
- `src/routes/_authenticated/comunidade.tsx`
- `src/routes/_authenticated/configuracoes.tsx`
- `src/routes/_authenticated/historico.tsx`
- `src/routes/_authenticated/modelos.tsx`
- `src/routes/_authenticated/notificacoes.tsx`
- `src/routes/_authenticated/painel.tsx`
- `src/routes/_authenticated/partidas-anteriores.tsx`
- `src/routes/_authenticated/partidas.$matchId.tsx`
- `src/routes/_authenticated/pro-terminal/anomaly/index.tsx`
- `src/routes/_authenticated/pro-terminal/market-flow/index.tsx`
- `src/routes/_authenticated/pro-terminal/matches/$matchId.tsx`
- `src/routes/_authenticated/pro-terminal/matches/index.tsx`
- `src/routes/_authenticated/pro-terminal/settings/index.tsx`
- `src/routes/_authenticated/pro-terminal/signals/index.tsx`
- `src/routes/_authenticated/pro-terminal/signals/validation.tsx`
- `src/routes/_authenticated/pro-terminal/wallets/$address.tsx`
- `src/routes/_authenticated/ranking.tsx`
- `src/routes/auditoria.tsx`
