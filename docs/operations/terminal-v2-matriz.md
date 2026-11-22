# Matriz de completude do Terminal V2

Auditoria de 21/11/2026. Base `199bdc18ef78e233a0aa5c105486496d6285ab53`, confirmada na branch `feature/7x-wallet-tracker-v2`. O arquivo `docs/PRO_TERMINAL_V2_SPEC.md` tem cinco seções com requisitos e um bloco conjunto de 6 a 29. A única revisão do arquivo no histórico disponível é `70492ab`. Os requisitos do bloco são auditados por rota. A numeração individual de 6 a 29 não tem texto próprio no Git e sua cobertura não pode ser atestada por seção. Também entram na matriz as prioridades adicionais informadas pelo proprietário.

| Referência | Requisito | Evidência de partida e lacuna |
| --- | --- | --- |
| 1.1 | Fluxo vivo e histórico CS2 associado a partidas | `MarketFlowView` usa operações registradas de 24h e vínculo verificado na sessão. Histórico por período, lado e profundidade faltam. O vínculo histórico e a cobertura publicada ainda precisam ser aferidos. |
| 1.2 | Rastreamento, relevância e desempenho de carteiras | Lista, perfil, watchlist admin e coletor limitado existem. O perfil observa saldo e tem FIFO isolado com provas opcionais. P&L, ROI, win rate e risco dependem de cobertura de operações e inventário verificável. |
| 1.3 | Radar com volume, concentração e preço | `trade_anomalies` já aparece separadamente. O ranking derivado usa maior alerta com vínculo; isso não é a fórmula composta. |
| 1.4 | Isolamento do modelo e preço de referência | Terminal usa tabelas e funções separadas, com acesso autenticado. Preservar Elo, apostas oficiais, settlement e ledger. |
| 2.1 | `wallet_addresses` | Identidade imutável com estado de acompanhamento editável pelo serviço. Coletor preserva origem e watchlist. |
| 2.2 | `wallet_trades` | Trades imutáveis com dedup no coletor e índice na 0180. A API tem evidência pública de trades. Completude de cada carteira requer validação. |
| 2.3 | `wallet_positions` | Schema e leitura de registros salvos. A reconstrução atual observa operações e pode conciliar com inventário e resgates fornecidos. Falta entrada operacional comprovada desses dados. |
| 2.4 | `wallet_analytics` | Coletor consolida compras, vendas e volumes no escopo global. Consolidação diária e por mercado de métricas conciliadas continua pendente. |
| 2.5 | `match_market_links` | Leitura com rejeição de conflitos. Não existe escritor ativo. Verificação manual associa em memória. Persistência requer validação da unicidade global de `condition_id` e da forma autorizada de gravação. |
| 2.6 | `trade_anomalies` | Coletor grava alertas com ID idempotente e sem `match_id`. Radar resolve por condição confirmada. Validar a taxa de associação com dados publicados. |
| 2.7 | `match_anomaly_scores` | Schema e leitura, sem consolidador ativo. Cálculo composto pode ser exibido em leitura. Persistência requer autorização. |
| 2.8 | `wallet_activity_timeline` | A 0180 registra alterações nas tabelas mutáveis. Falta interface de inspeção e prova publicada dos registros. |
| 2.9 | Imutabilidade e RLS | `wallet_trades`, `trade_anomalies` e timeline não aceitam UPDATE. Os demais guardam identidade e aceitam atualizar estado. `wallet_sync_runs` é interno. A frase “todas append-only” da spec é mais ampla que o SQL atual. A 0180 será inspecionada como código, sem execução. |
| 3.1 | `/v2/trades`, cursor e limites | GET público com `limit=1` respondeu HTTP 200, campos `data` e `pagination`. O coletor ativo usa uma página por item. Devem ser auditados avanço, repetição de cursor e recuperação após falha. |
| 3.2 | `/v2/activity` | Helper existe. Confirmar payload e completude antes de usar resgates, splits, merges e transferências na contabilidade. |
| 3.3 | `/v2/positions` | Helper existe. A posição retornada não comprova por si só o saldo de abertura, histórico nem taxas. |
| 3.4 | `/v2/status` | GET público respondeu HTTP 200 com `data`. Valida a rota, sem certificar disponibilidade contínua. |
| 3.5 | Endereço e condição canônicos, latência | `wallet-tracker.ts` e testes cobrem formatos. Latência é diferença até o recebimento local e não latência ponta a ponta da exchange. Validar timestamp e atraso real no executor. |
| 4.1 | Volume 15 min vs 2h | A heurística existente de alertas não compara janelas. Necessário definir amostra observada e recusar baseline insuficiente. |
| 4.2 | Concentração nas três maiores carteiras | Código existente usa frequência por carteira. Falta proporção de volume top 3 com identidade verificada. |
| 4.3 | Timing de lineup/notícia em cinco minutos | As observações de roster e fontes noticiosas existentes não atestam minutagem e cobertura completas desse evento para todos os jogos. Exigir entrada datada e explícita. |
| 4.4 | Desvio da abertura em pp | `polymarket_odds_ticks` tem ID de mercado, times, cotação executável e profundidade. Falta recorte do mesmo mercado e orientação com abertura e valor recente. Ticks pré-jogo não representam preço ao vivo. |
| 4.5 | Pesos 35/25/20/20 e quatro faixas | Falta cálculo composto com resultado indisponível diante de evidência incompleta. Usar faixas numéricas sem inferir manipulação ou identidade de insider. |
| 5.1 | Compras/vendas por resultado em 15 min, 1h, 24h e total | Tela atual agrupa por partida nas 24h. Falta janela selecionável, agregação por resultado e uma leitura total paginada e limitada. |
| 5.2 | Fluxo líquido | Implementado para 24h nas carteiras coletadas. Precisa preservar o mesmo recorte nas demais janelas. |
| 5.3 | Histórico de linha e profundidade | Ticks existentes são internos, pré-jogo e guardam profundidade em cotas. Falta leitor autenticado com DTO mínimo e apresentação do mesmo mercado. |
| 6–29.1 | Dashboard | Rota existente. Usuário confirmou volume, status e 36 carteiras no publicado. Métricas novas exigem validação separada. |
| 6–29.2 | Lista de carteiras | Rota existente. Busca, filtro e valores de 24h no código. Limite de 100 sem paginação da lista completa. |
| 6–29.3 | Perfil de carteira | Rota existente. Histórico, posições observadas e ausência explícita de P&L. Faltam prova de completude, conciliação operacional e métricas de risco. |
| 6–29.4 | Partidas monitoradas | Rota existente com nomes reais confirmados pelo usuário. Vínculos verificados precisam chegar a mais partidas no ambiente real. |
| 6–29.5 | Análise da partida | Rota existente. Consulta operações e alertas vinculados. Falta histórico de ticks e score composto. |
| 6–29.6 | Radar | Rota existente com alertas individuais e ranking derivado. Falta score da especificação com prova dos quatro componentes. |
| 6–29.7 | Fluxo de Mercado | Rota existente. Verificação manual em sessão, fluxo de 24h e condições sem associação. Faltam recorte total, resultados e histórico de linha. |
| 6–29.8 | Configurações | Rota existente, preferências do navegador, status admin e watchlist. Operação permanente depende de infraestrutura e autorização. |
| Prioridade 4 | Descoberta escalável, checkpoint e falha | Coletor ativo limita a 5 condições e 20 carteiras. `LiveMonitor` e orquestrador alternativo não têm consumidor ativo. Retomada precisa confirmar a escrita antes de avançar cursor e selecionar itens com equidade. |
| Prioridade 5 | Monitor incremental com alvo 5 s | Monitor experimental usa 30 s e mínimo 10 s, guarda cursor histórico como cursor de polling e tem checkpoint parcial. A cadência dependerá de orçamento, quota e latência. Preparação e medição controlada são etapas separadas da ativação permanente. |
| Prioridade 7 | Regressão, desempenho, segurança, interface | Baseline anterior: 2.480 testes, typecheck e build. Smoke test de API pública não valida RLS, banco, coleta nem reconciliação em produção. |

## Fases

1. Vínculos verificáveis, fluxo por janela e resultado, profundidade e Radar com cobertura por componente.
2. Finanças com métrica e denominador verificáveis, inspeção de timeline e integração nas páginas.
3. Coleta incremental com checkpoints, orçamento e recuperação em execução manual isolada.
4. Validação real de leitura e, mediante autorização, conciliação, escrita controlada e teste operacional de cadência. Sessão publicada e credenciais dessa execução ainda indisponíveis neste ambiente. Sem os detalhes individuais das seções 6 a 29, a validação cobre os requisitos publicados e os adicionais explicitados.

## Complemento da auditoria após recebimento da especificação de 29 seções

O proprietário forneceu o texto integral na conversa. A tabela abaixo usa essa numeração. A matriz anterior segue como inventário dos contratos concretos do arquivo versionado. As etapas A a K seguem a ordem da seção 23 do texto recebido. “Base existente” significa implementação anterior, com validação local ou relato do proprietário quando indicado.

| Seção | Estado inicial e próximo critério verificável |
| --- | --- |
| 1. Referências HeroFiX | Bloqueada nesta sessão. O caminho `C:\Users\tuzin\Pictures\HeroFix` é local do proprietário, ausente no workspace Linux. Os arquivos vistos na sessão são textos. Validar as interações quando as imagens estiverem acessíveis, com interface própria do 7x. |
| 2. Auditoria | Inventário de rotas, módulos, RLS e lacunas registrado. O total de aproximadamente 47 mil partidas é um relato anterior, sem contagem autenticada atual. Confirmar a cobertura e integridade com consulta somente leitura quando a sessão estiver disponível. |
| 3. Terminal privado | Base existente: navegação agrupada, seção de validação preservada e gamificação retirada do cabeçalho. Legados preservados. Falta verificar comportamento publicado, acesso privado e mecanismos de reativação desejados. |
| 4. Estrutura | Oito rotas privadas integradas. Radar, partidas, carteiras, fluxo, administração e validação existentes em diferentes níveis. Signal Center, Wallet Network e Anomaly Lab permanecem pendentes. |
| 5. Radar | Ranking por maior alerta observado e alertas individuais existentes. Faltam ranking de scores compostos, cobertura, análise de exposição, fills, preço contextual e correlação temporal. Usar fonte canônica por operação. |
| 6. Score | Heurística original distingue sinais, sem baselines e pesos documentados conforme o novo escopo. Score experimental separado de confiança e cobertura. Exigir versões, timestamps e histórico prospectivo para avaliação. |
| 7. Wallet Intelligence | `wallet-reconciliation.ts` reconstrói posições FIFO e resolve P&L apenas com evidências fornecidas. Perfil lê operações armazenadas. Faltam ROI com denominador, desempenho por mercado, risco, baseline de anomalia de desempenho, intervalos, gráficos e fonte de conciliação. |
| 8. Descoberta | Coletor limitado e deduplicado em execução existente. Fila, rotação, cursor persistente, critérios de relevância e recuperação precisam de implementação e teste real. |
| 9. Monitor rápido | `live-monitor.ts` é experimental. Auditoria reproduziu cursor preso, dedup que perde fills, dupla contagem, checkpoint só no encerramento e timeout só até cabeçalhos. Planejar alvo 5 s por mercado sob orçamento e backoff, com execução aprovada separadamente. |
| 10. Exposição | Perfil distingue variação observada de posição conciliada. Faltam linha do tempo com compras, reduções, saídas e confirmação independente de troca de lado. |
| 11. Radar + carteiras | Análise da partida abre carteiras pelas negociações. Faltam indicadores comportamentais auditáveis com cobertura, confiança e contribuição ao score. Desempenho histórico deve ficar separado. |
| 12. Perfil | Endereço, alias, atividade, volume, negociações e reconstrução presentes. Faltam filtros completos, gráficos, históricos de resultado e exposição, cobertura e navegação bidirecional em todo o recorte. |
| 13. Partidas ao vivo | Agenda e busca existentes, dados esportivos em outras áreas do site. Faltam filtros por atividade/mercado/alerta, catálogo verificado mais abrangente e estado de preço/liquidez com idade. |
| 14. Signal Center | Pendente. Exige evento prospectivo imutável, critérios versionados e retenção. Sem preencher o passado a partir de dados atuais. Escrita e schema exigem aprovação. |
| 15. Match Analysis | Partida, alertas e negociações vinculadas no código. Faltam gráficos e timeline integrados, histórico do score, exposição e qualidade/alternativas. |
| 16. Market Flow | Compras, vendas e saldo de 24h existentes. Pendente ampliar para quatro janelas, outcomes, spread, profundidade, evolução, reversão e marcação de operações. |
| 17. Wallet Network | Pendente. Relações só por atividade pública observável com fonte e hora. Grafo não pode identificar pessoas ou sugerir propriedade comum/coordenação. |
| 18. Anomaly Lab | Alertas individuais já aparecem no Radar. Falta investigação dedicada com evidência, cobertura, hipóteses alternativas e revisão. |
| 19. Performance/validação | Área existente para o bot oficial permanece. A coorte do terminal ainda exige sinal congelado, resultado, baseline, avaliação temporal, slippage, simulação e incerteza. |
| 20. Automação | Há jobs de coleta e liquidação do sistema existente. Coleta incremental do terminal, checkpoint durável, atualização derivada e freios de custo precisam de projeto e validação. Ativação separada. |
| 21. Interface | Navegação e estados de carregamento/erro verificados localmente no baseline. Faltam filtros, páginas, gráficos e indicadores de atraso dos módulos novos. |
| 22. Engenharia | Regras de preservação aplicadas. Não há migração ou escrita solicitada nesta fase. Validar RLS real, orçamento de consultas e contratos antes da operação. |
| 23. Ordem | A e B inventariadas. A depende de referências e leitura publicada. Avançar código da C, depois D, E, F, G, H, I, J e K, registrando bloqueios por etapa. |
| 24. Acesso técnico | Código, recursos gratuitos, APIs públicas e pushes na feature autorizados. Escrita de produção, monitor ativo e custos requerem decisão separada. |
| 25. GitHub | Branch confirmada. Pushes por etapa reviewados e fast-forward. Histórico e main preservados. |
| 26. Lovable | Preview e publicação ainda não verificados nesta execução. Sem conector Lovable disponível. O deploy final depende das verificações críticas, RLS, fluxo real e compatibilidade de branch. |
| 27. Testes | Baseline local de 2.480 testes. Manter regressões por etapa, TypeScript, lint e build. Integração real, identidade das carteiras e RLS exigem evidência adicional. |
| 28. Progresso | Usar este inventário e os registros de etapa em `docs/operations`. O SHA é rastreável pelo log da branch e pelo resultado do push. |
| 29.A–I. Operação real | Verificar 24/7, compra/venda real ponta a ponta, contabilidade independente, alerta, confiabilidade do Radar, orçamento, degradados e rollback. API pública pode ser sondada isoladamente. Persistência/RLS/preview/implantação e carga real precisam de sessão, infraestrutura e autorização aplicáveis. |

### Achados reaproveitáveis na etapa E

Com os fontes atuais executados em VM e I/O em memória, a auditoria reproduziu quatro problemas: `fetchTradesByWallet` ignora `startCursor`; activity/positions podem sinalizar `hasMore:false` com cursor pendente; a leitura do corpo JSON pode ultrapassar o timeout; `LiveMonitor` repete o cursor de fim em vez de voltar ao head. O monitor também perde fills diferentes com chave curta, incrementa duas vezes o contador individual, ignora o limite de mercados concorrentes e só grava o checkpoint completo em `stop`. A etapa E foi pausada antes de qualquer edição. Separar head de backfill e promover o cursor somente após confirmação idempotente de persistência.
