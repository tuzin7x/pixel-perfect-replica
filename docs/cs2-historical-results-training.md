# Histórico de CS2 para o motor de palpites

A PandaScore `GET /csgo/matches/past` alimenta o banco de partidas concluídas de modo independente de odds. A série só entra no Elo quando tiver:
- `status=finished`, duas equipes identificadas e diferentes;
- vencedor determinado por placar de séries válido, sem empate;
- hora de início verificável, prioritariamente `begin_at` real e, caso ausente, `scheduled_at` oficial.

## Importação gradual

A sincronização `history_daily` lê uma página de até 100 partidas por execução. Seu cursor é salvo em `data_sync_logs.details.historyPage`; quando termina a paginação, retorna ao começo para incorporar correções posteriores. O GitHub Actions agenda seis execuções por dia, a cada quatro horas, sem interferir nas sincronizações normais do placar e da agenda.

O registro de cada lote contém `historyEligible`, `historyMissingDate`, `historyMissingScore` e `historyMissingTeams`, além de quantos jogos o modelo efetivamente considerou. `items_upserted` sozinho NÃO significa partidas prontas para treinamento.

Jogos históricos com IDs de equipe já existentes podem atualizar o vínculo dos jogos, mas não devem substituir nome, sigla ou escudo atuais por versões antigas.

## Risco de vazamento temporal

O Elo existente usa embargo de 24 horas e avaliação cronológica. Para partidas realizadas em T, apenas informações conhecidas antes de T devem ser utilizadas. A data `begin_at` de partidas finalizadas é a referência para sua posição temporal. Rankings atuais e informações de elencos atuais não devem ser injetados em backtests do passado.

Próximo passo: ponderar recência dos resultados, identificar mudanças de elenco, validar por categoria BO1/BO3/BO5 e mostrar probabilidades apenas quando testes fora da amostra confirmarem qualidade suficiente. Não usar odds para decidir o lado do palpite.

Referências:
- https://developers.pandascore.co/docs/matches-lifecycle
- https://developers.pandascore.co/reference/get_csgo_matches_past-1
