# CS2 Intelligence | seleção de palpites v0.17

## Regra de publicação
Os resultados históricos PandaScore continuam no banco para treino e backtest, inclusive de torneios menores. Nenhuma partida é excluída do treinamento apenas por não estar em casa de apostas. **A publicação de novas previsões e dos três bots requer mercado verificado da Polymarket**, especificamente vencedor da série CS2 (não mapa).

O filtro é aplicado:
- no gerador de previsões pré-jogo `prediction-jobs.server.ts`;
- novamente na gravação dos três modos do Bot WinRate em `bot-winrate.server.ts`;
- por padrão no Painel, que oferece a opção **Todas as partidas** somente para consulta.

Os guardas exigem confronto/IDs e equipes correspondentes, BO1/BO3/BO5, horário comparável, token público de cada lado, mercado ativo, dois lados com asks reais e tamanho mínimo, cotação não obsoleta (até cinco minutos) e kickoff ainda futuro. Sem mercado, suspensão, ambiguidades, erro de API ou baixa liquidez: **não registrar um novo palpite**. Nada de odds fictícias.

### Independência e limitações
A presença do mercado é apenas um filtro editorial para publicar recomendações. **Preço e probabilidade de mercado NÃO entram nas variáveis do modelo**, que continuam sendo Elo, forma histórica validada e dados de resultados. A odds da Polymarket só entra na camada separada de avaliação de stake/EV se o operador confirmar os direitos de uso por configuração explícita. Sem autorização, os bots podem ter palpites verificados com 0u, sem afirmar ROI. Não usar odds de mercado como rótulos retrospectivos para inventar previsões passadas.

A fonte só informa até 24 mercados líquidos por consulta e descobre até quatro dias à frente. Jogos fora dessa cobertura não são tratados como sem mercado definitivo, apenas como não verificados naquele instante. Mesmo partidas com mercado podem não gerar previsão se o histórico for insuficiente. A coleta CLOB em tempo real não transforma o PandaScore Free em um provedor de placares a cada segundo.

## Auditoria do banco em 2026-11-02
Consulta direta (ponto no tempo, não medição contínua):
- 1044 partidas cadastradas; 100 concluídas, das quais 99 com placar/equipes utilizáveis.
- 30 concluídas com placar válido em 2026.
- 43 futuros em quatro dias com ambas equipes cadastradas, mas **zero** com cinco jogos anteriores confirmados por equipe.
- 0 previsões e 0 palpites Bot WinRate existentes.
- 1 versão de modelo; regressão logística exige no mínimo 150 exemplos de treino + 40 de holdout cronológico e validação contra Elo.

Portanto não existe base suficiente para afirmar que o modelo treinado está operacional ou para calcular win rate real. **Não reduzir os limiares para preencher a tela.** O cron de arquivamento 2026 deve ganhar amostra via importação oficial idempotente; novos jogos confirmados geram dados que serão usados somente após embargo cronológico de 24h.

## Validação da implantação
1. GitHub CI: build, TypeScript e testes de filtro, incluindo preço vencido/mercado suspenso.
2. Cron OIDC com `history_2026`: confira `data_sync_logs.details.historyPage`, `historyEligible` e erros.
3. Cron completo: confira `modelHistoricFixtures`, `modelPredictionsInserted`, `modelSkippedReason`, `botLedgerReady`, `botPicksAdded`.
4. Em partida elegível de verdade, confirme palpite gravado ANTES do kickoff, com fonte verificada e snapshot independente; resultado só pode alterar a liquidação.
5. Confirme o filtro default no Painel e a visualização opcional do calendário completo. Nenhuma previsão retroativa.

Não declarar bots treinados ou lucro efetivo antes de dados reais e backtest fora da amostra.
