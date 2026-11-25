# Histórico de CS2 para o motor de palpites

A PandaScore `GET /csgo/matches/past` alimenta o banco de partidas concluídas de modo independente de odds. A série só entra no Elo quando tiver:
- `status=finished`, duas equipes identificadas e diferentes;
- vencedor determinado por placar de séries válido, sem empate;
- hora de início verificável, prioritariamente `begin_at` real e, caso ausente, `scheduled_at` oficial.

## Arquivo integral de 2026 (todas as equipes disponíveis)

- Rota da interface: `/partidas-anteriores`. Lista todos os resultados finalizados com horário de 2026 no banco, com paginação de 50 por página e filtro opcional por equipe. A tela não faz download do ano inteiro no navegador.
- Job: `POST /api/cron/pandascore?mode=history_2026` autenticado via GitHub Actions OIDC. O cron `9,24,39,54 * * * *` pede até duas páginas de 100 resultados por execução, ou seja, até 800 partidas brutas/hora quando o cron funcionar sem interrupções. A operação é progressiva, **não significa que todos os jogos foram importados ao ativá-la**.
- Consulta `GET /csgo/matches/past?sort=-begin_at&filter[status]=finished&per_page=100&page=N`, sem restrição por time, liga, tier ou campeonato. Cada resultado é conferido por data de início em UTC: `2026-01-01T00:00:00Z` <= início < `2027-01-01T00:00:00Z`. Itens de 2025/2027 e sem data verificável não são inseridos nessa importação.
- Cursor independente no job `scheduled_history_2026` em `data_sync_logs.details.historyPage`. Uma execução só avança quando o lote inteiro foi persistido. Ao alcançar a fronteira com 2025 (em ordenação decrescente) ou última página da API, grava `historyExhausted=true` e deixa de consultar páginas desnecessariamente.
- O painel **Administração → Importar resultados históricos** mostra quantos jogos finalizados de 2026 estão no banco, página mais recente, amostra válida e andamento. `historyExhausted` prova que as páginas da API foram percorridas até a fronteira, **não que a PandaScore contenha todos os jogos de CS2 existentes**.
- Não presumir que todas as partidas retornadas são adequadas ao modelo: partidas sem dois participantes, vencedor claro ou data real só podem ser exibidas quando possuírem dados suficientes. A autorização de uso e os limites da PandaScore devem ser respeitados.
- A sincronização genérica mais antiga continua em cron diário separado. A página atual de placares só consulta jogos ativos, evitando que milhares de resultados históricos sobrecarreguem o painel.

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
