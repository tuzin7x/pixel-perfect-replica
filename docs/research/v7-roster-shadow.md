# V7 — trocas de elenco, somente pesquisa

O V7 mantém o campeão `walkV4(V4_BASELINE)`: Elo de séries, K24, rating inicial 1500 e embargo de resultados de 24 horas. Na primeira disponibilidade de cada comparação de elenco com pelo menos duas saídas, aplica uma vez `1500 + (rating - 1500) × (1 - shrink)`. Com `shrink = 0` ou sem evidência utilizável, as probabilidades são idênticas às do campeão.

## Evidência temporal

- Cada edição Valve confirmada fica disponível após o dia inteiro de publicação, como em `VrsArchive.editionBefore`. A comparação usa `rosterChangesAt`, sempre contra a edição global imediatamente anterior. O catálogo confirmado preserva lacunas mesmo quando uma edição inteira não foi importada; edições posteriores ao catálogo só entram quando presentes no arquivo, sem adivinhar datas futuras.
- Exigem-se cinco nomes únicos por elenco. Nomes normalizados ambíguos entre equipes locais ou várias entradas da mesma organização na edição tornam a comparação Valve indisponível.
- Sem comparação Valve utilizável, o fallback compara dois snapshots imutáveis de `pandascore_roster_observations`, um disponível em cada limite de edição. Exigem-se cinco UUIDs distintos, `known_before`, sem conflito recente e com idade máxima de 30 dias (`lineupAsOf`). Elencos declarados não são escalações confirmadas.
- Nunca se compara apelido Valve a UUID PandaScore. Observações entre edições só podem contribuir na próxima edição; não antecipam nem reescrevem eventos anteriores. Zero mudanças difere de evidência ausente.
- Eventos e resultados são consumidos na ordem em que ficam disponíveis; no empate, aplica-se o resultado antes do shrink. Uma comparação é consumida apenas uma vez, mesmo com vários jogos futuros.
- Prognósticos futuros usam o instante de registro menos a margem de relógio, e não o início futuro do jogo, como limite. Os placeholders de jogos futuros nunca atualizam o rating.

## Estudo reproduzível

```sh
bun scripts/research/v7-study.ts dataset.json report.json 2026-09-01T00:00:00Z
```

O arquivo é um objeto JSON com quatro arrays:

| Campo | Exportação administrativa |
| --- | --- |
| `matches` | `matches`: id, scheduled_at, status, format, team1_id, team2_id, team1_score, team2_score |
| `archive` | `valve_ranking_entries`: published_on, position, team_key, roster |
| `teams` | `teams`: id, name (identificação exata e sem ambiguidade) |
| `observations` | `pandascore_roster_observations`: renomear team_id→teamId, observed_at→observedAt, player_ids→playerIds, source_url→sourceUrl |

O arquivo oficial histórico reconstrói disponibilidade pela publicação +24h; `fetched_at` da importação retrospectiva não é data histórica do elenco. Já o PandaScore só existe a partir de `observed_at`. O recorder prospectivo também exige que o arquivo Valve já tenha sido importado até seu corte temporal.

Essa reconstrução usa os arquivos oficiais no GitHub, que podem ser revisados em `main`; não prova por commit histórico o conteúdo exato disponível naquele dia. O estudo é retrospectivo com essa limitação explícita. Os registros prospectivos congelam o hash da evidência efetivamente lida.

Dados anteriores ao início pontuável aquecem o Elo. O restante é dividido por tempo em 60% treino, 20% validação e 20% teste; empates de horário ficam juntos. O grid `[0, 0.25, 0.5, 0.75, 1]` só percorre treino/validação na seleção. Empate prefere o menor shrink. Após congelar a seleção, percorrem-se os finalistas e avalia-se o teste, incluindo delta pareado de log loss contra o campeão com bootstrap por dia e IC95, por formato e total. Nenhuma ablação ou escolha posterior consulta o teste.

Todos os jogos permanecem na comparação pareada, inclusive os sem elenco conhecido. O relatório separa cobertura de elenco e presença de shrink; inclui hash do dataset e limites das janelas. Holdouts retrospectivos podem já ter sido usados em estudos anteriores e não são anunciados como virgens. O script lê arquivos locais e só escreve o relatório solicitado.

## Shadow prospectivo

Versão inicial `v7-roster-2026-11-05/k24-shrink0.5`: shrink 0,5 definido antes de qualquer estudo. Não recebe automaticamente o vencedor da validação. Nova configuração exige outra versão.

O recorder roda isoladamente no reconciliador, de T-24h até o início, gravando somente V7 na tabela `shadow_forecasts` existente. Mantém a unicidade `(match_id, model_version)`, ignorando duplicados. Erros de fonte aparecem nas issues da execução; não impedem os outros registros. As leituras de elenco são paginadas, limitadas e administrativas; não há chamadas ao provedor, alteração de segredos ou migração.

O orçamento próprio de leitura V7 é de 20 segundos, conferido entre consultas e após cada resposta. Quando acaba, adia-se o challenger sem gravar uma previsão parcial. Isso não cancela uma consulta que já esteja em trânsito; a latência real do banco ainda precisa ser observada após publicação.

O registro inclui parâmetros, versões/horários das comparações, contagem de mudanças, fontes, contagem de shrinks e hash criptográfico do snapshot de eventos. A liquidação oficial existente atende o V7. O placar próprio usa apenas pares compatíveis de campeão/V7, com pendentes, anulados e sem par explícitos. Odds só participam da avaliação posterior já existente.

Não há promoção automática. O modelo ativo, os palpites e os históricos imutáveis não são alterados. Publicação, cobertura real e desempenho em produção precisam de verificação posterior; nenhum resultado de melhoria é alegado aqui.
