# Progresso por etapa do 7x Intelligence V2

Branch `feature/7x-wallet-tracker-v2`. Ordem do texto integral recebido em 21/11/2026: A, B, C, D, E, F, G, H, I, J, K. A matriz está em [terminal-v2-matriz.md](terminal-v2-matriz.md).

## A — Auditoria e B — Base de navegação

- Auditoria versionada em `38d4709` e `c19078b`, ambos enviados ao GitHub. Requisitos das 29 seções agora mapeados. Imagens na pasta Windows do proprietário continuam fora do workspace. A contagem publicada de partidas e a validação real de acesso privado dependem de sessão com leitura autorizada.
- A navegação existente das oito rotas, avatar e identificação administrativa foi preservada da base `199bdc1`. Recursos da Arena continuam no histórico, com cabeçalho privado simplificado. O proprietário já relatou a navegação publicada funcionando. As áreas novas entram na etapa correspondente.

## C — Radar e evidências de partida

Implementado na branch:

- Ranking de alerta mantém ordenação decrescente e distingue alertas derivados de scores salvos. Adicionado filtro pelo estado da partida. Cards mostram formato, torneio, horário e atualização quando registrados. Alertas individuais exibem volume, contagem e janela da evidência quando a fonte registrou esses dados.
- Em Análise da partida, **Consultar evidências** confirma o mercado atual de vencedor da série e lê apenas ticks que correspondem ao mesmo Gamma `market_id`, ao mesmo jogo e à mesma orientação de equipes. A série mostra midpoint e profundidade de compra em cotas até 1¢ acima da melhor oferta de venda. O recorte usa até 60 ticks pré-jogo existentes. O servidor exige sessão e devolve só os campos de exibição. Usuários não consultam a tabela de ticks diretamente.
- `radar-series-v1` calcula volume das carteiras armazenadas nos 15 min recentes versus média dos oito blocos anteriores, concentração de volume nas três maiores carteiras, fração de trades grandes próximos a eventos datados e maior desvio do midpoint de abertura entre os dois lados. Volume pontua o excesso percentual sobre a base, limitado a 100. O desvio chega a 100 com 10 pp. Pesos 35/25/20/20 e faixas 0/50/70/85. Exibe cobertura separadamente. Se faltar um dos quatro componentes, o score composto fica indisponível. Score experimental não é probabilidade de conduta irregular.

Arquivos principais: `anomaly-radar-view.tsx`, `match-analysis-view.tsx`, `market-evidence-panel.tsx`, `pro-terminal-readers.ts`, `pro-terminal.functions.ts`, `terminal-composite-score.ts` e `terminal-market-evidence.server.ts`. Acrescentados testes de pesos, cortes de tempo, grupos de carteira, falta de evidência, estado da partida, autorização por identidade do vínculo e rejeição de ticks de outro mercado/orientação.

Evidência real isolada: a Gamma retornou um mercado histórico de vencedor da série pelo mesmo `conditionId` já registrado no CSV do repositório, Gamma ID `4964022`. `/v2/trades?limit=5&condition=…` trouxe cinco operações SELL da condição. O parser preservou as cinco, cinco chaves distintas e o timestamp mais recente. A amostra forneceu um componente e produziu score composto indisponível, corretamente. A consulta a `/v2/activity` e `/v2/positions` retornou `data` e `pagination`, que expõe `has_more` e `next_cursor`. A posição inclui custo informado, taxas, P&L reportado e flags de resgate. Esses campos são relatos do provedor, ainda não uma conciliação independente. O teste público não persistiu dados e não prova cobertura operacional, RLS, BUY real, alerta gravado nem interface publicada.

Testes: suíte local com 2.483 testes aprovados; mais três casos de delimitação de leitura e ordenação/filtro passaram na bateria focada de 48 testes. TypeScript e build passaram. ESLint limpo nos arquivos novos e componentes alterados. Nos dois arquivos legados de leitor/fixture, a comparação manteve as 27 e 10 ocorrências preexistentes de `no-explicit-any`. Não houve novas ocorrências.

Pendências da C: fonte com timestamp e cobertura verificados de notícias/lineup; ranking prospectivo da pontuação composta e histórico de versões; teste com série real e ticks/alertas persistidos; estatística de falsos positivos. A condição histórica pública serve como referência para a etapa F, que ampliará a associação de mercados encerrados. O painel da C usa mercados confirmáveis pelo catálogo atual. Os vínculos ainda ficam em sessão ou vêm de registros existentes. Não há nova escrita de scores ou vínculos.

Operação: nenhum monitor, job ou serviço ativado. Elo, palpites, settlement, migrações e dados antigos permanecem no estado anterior. Próxima etapa: D, completar métricas financeiras quando a evidência permitir, explicitar o denominador e integrar ao perfil. Em E, usar os resultados de auditoria do coletor. Para H, existe rascunho local em `/workspace/terminal-v2-work/etapa-h` de recortes e fluxo por outcome, deixado fora desta entrega para seguir a ordem da seção 23. O rascunho ainda precisa de teste integrado atualizado.

## D — Métricas financeiras conciliadas e perfil

Implementado no motor FIFO existente e no perfil:

- ROI líquido realizado = P&L realizado líquido / custo FIFO das cotas vendidas ou resgatadas, incluindo as taxas de aquisição alocadas. Taxas de saída reduzem o numerador. Em caso de divisor zero, ausência de baixa ou falta de evidência, o ROI fica indisponível.
- Taxa de lucro por condição: agrupa todos os outcomes da condição, exige posição final zerada em todos eles e exclui empates do denominador. Conta resgates verificados separadamente. O cálculo é financeiro, sem usar o vencedor esportivo como proxy.
- Série de P&L realizado em USD por instante, resultado acumulado e queda máxima do acumulado entre pico e vale. Eventos simultâneos são agregados. A queda mede o resultado realizado, sem estimar o saldo diário da carteira. Exibir Sharpe e drawdown patrimonial ainda exige série de capital, valores de mercado e fluxos confirmados.
- Perfil exibe as métricas e os últimos 20 pontos da série quando houver conciliação. A aba de negociações filtra compra/venda, período e nome ou resultado do mercado nas 100 operações carregadas. Vínculo registrado abre a partida e operação sem vínculo mostra a condição. A mesma fila FIFO usa índice do lote ativo e saldo acumulado, evitando reexaminar lotes já consumidos.

Arquivos: `src/lib/wallet-reconciliation.ts`, `src/lib/wallet-reconciliation.test.ts`, `src/components/pro-terminal/wallet-profile-view.tsx` e `src/components/pro-terminal/terminal-views.test.tsx`.

Evidência real isolada: cinco vendas públicas válidas de cinco carteiras entraram no motor. Nenhuma produziu P&L, ROI ou taxa de lucro porque eram amostras incompletas e sem inventário e taxas comprovados. Os valores da seção financeira da API de posições ainda carecem de reconciliação independente. Benchmark local sintético de 10 mil operações no Bun: 174 ms nesta execução, saldo observado reconciliado aritmeticamente em zero. O benchmark não mede banco, rede, renderização ou latência de produção.

Pendente: trazer histórico completo por condição, inventários, taxas de fills e resgates identificados; confrontar com posição final pública em uma carteira de referência; incorporar eventos de transferência, split e merge ao custo quando tais eventos existirem; produzir série patrimonial; estudar comportamento estatisticamente incomum em coorte representativa; validar perfil publicado. A função calcula as métricas de forma verificável com evidência completa em testes. O produto em operação usa o ledger disponível e mostra os valores como indisponíveis até a entrada dos dados exigidos. O histórico real não foi reescrito.

Testes da etapa D: 2.490 testes em 340 arquivos passaram. TypeScript, build e `git diff --check` passaram. ESLint comparado à base manteve os avisos de tipos/estilo preexistentes e reduziu nove ocorrências de formatação, sem novos problemas por regra nos arquivos alterados.
