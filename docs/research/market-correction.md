# Correção do mercado pelo modelo (market-correction-v1), 2026-11-09

**Veredito: sem vantagem.** Nenhum dos 13 modelos gravados antes do jogo melhora o preço de fechamento da Polymarket. Em todos, o β ajustado é negativo ou a amostra é pequena demais, então a regra pré-registrada força β = 0. A faixa "apostas de valor" deve devolver o próprio mercado (EV 0) até surgir informação nova validada.

## Pergunta e modelo

Um modelo gravado antes do início, usado só como correção do mercado, prevê o resultado melhor que o fechamento?

`p = sigmoid(logit(m) + β·(logit(modelo) − logit(m)))`

- `m` é a probabilidade justa sem margem: os meios do livro dos dois lados, normalizados.
- β = 0 devolve o mercado; β = 1 devolve o modelo.
- O código puro está em `src/lib/engine/market-correction.ts`, com testes em `market-correction.test.ts`.
- Versão: `market-correction-v1/beta-l2-noint`.

## Dados

Fonte: `scripts/research/fixtures/market-correction-2026-11-09.json`. São 105 jogos encerrados, de 05/11 09:10 a 09/11 09:07 UTC. O md5 das linhas é `99a4f4b33dd7136edb05ca32a6b462b9`. A exportação usou só SELECT, pela ferramenta `query_database`; a consulta exata está em `DATASET_SQL`, no script.

- **Fechamento:** o último livro negociável antes do início real e no máximo 6 h antes dele, vindo de `polymarket_odds_ticks` ou de `market_kickoff_snapshots`.
  - O livro precisa ter bid e ask nos dois lados, com spread ≤ 0,10.
  - Origem: 76 ticks, com antecedência mediana de cerca de 12 min, e 29 snapshots, com cerca de 45 min.
- **Previsões:** de cada modelo, vale a mais nova gravada antes do início.
  - Os modelos são Elo, V5, V6, V7, Glicko, ensemble, map-v1 e map-v2.
  - Das 4 famílias de ML, vale a versão mais nova.
  - A probabilidade do palpite oficial vem de `pregame_opinions.inputs.probability1`; a base varia entre os registros.
  - Tudo está orientado pelo `team1_id` do jogo.
- **Resultado:** `matches.winner_team_id`, preenchido pelo trigger.
- **Sem dado pessoal.**

## Protocolo, declarado antes de ler o teste

O pré-registro está em `docs/agents/diario-decisoes.md`, na entrada de 2026-11-09 (noite).

- **Divisão:** cronológica global 60/20/20, com 63/21/21 jogos.
  - Teste: de 08/11 09:11 a 09/11 09:07 UTC.
  - As janelas são as mesmas para todos os modelos. Cada modelo usa só os jogos que tem.
- **Ajuste:**
  - Sem intercepto.
  - Probabilidades limitadas a [0,01; 0,99].
  - Penalidade L2 `(λ/2)·β²`, com λ escolhido na validação, na grade {0,25; 1; 4; 16; 64}.
  - O β final é reajustado em treino + validação.
- **Portão (β = 0, EV 0):** o β só fica se cumprir tudo isto:
  - melhorar o log loss da validação contra o mercado;
  - ter n de ajuste ≥ 30;
  - ser maior que 0;
  - ter z de Wald ≥ 3,03 (Bonferroni para 13 testes).
- **Teste:** lido uma vez.
  - Δ log loss contra o mercado, com IC95 por bootstrap pareado (B = 10.000, semente 20261109).
  - Com n de teste < 30, o resultado é "inconclusivo".

Para reproduzir: `bunx tsx scripts/research/market-correction-study.ts [--json]`.

## Resultados no teste

O log loss do corrigido é igual ao do mercado em todos os modelos, porque o portão zerou todos os β.

| Modelo | n treino/val/teste | β̂ (treino+val) | z | β usado | LL modelo | LL mercado | Δ modelo − mercado [IC95] | Δ β̂ cru − mercado [IC95] (diagnóstico) |
|---|---|---|---|---|---|---|---|---|
| elo | 63/21/21 | −0,502 | −1,56 | 0 | 0,602 | 0,539 | +0,063 [−0,045; +0,167] | +0,006 [−0,035; +0,053] |
| v5 | 63/21/21 | −0,141 | −0,66 | 0 | 0,583 | 0,539 | +0,044 [−0,057; +0,141] | +0,001 [−0,012; +0,016] |
| v6 | 63/21/20 | −0,200 | −0,60 | 0 | 0,612 | 0,522 | +0,090 [−0,009; +0,188] | −0,002 [−0,025; +0,025] |
| v7 | 63/21/21 | −0,478 | −1,46 | 0 | 0,607 | 0,539 | +0,068 [−0,040; +0,171] | +0,003 [−0,036; +0,049] |
| glicko | 23/21/21 | −0,368 | −1,02 | 0 | 0,550 | 0,539 | +0,011 [−0,081; +0,095] | +0,013 [−0,023; +0,054] |
| ensemble | 23/21/21 | −0,341 | −0,91 | 0 | 0,565 | 0,539 | +0,026 [−0,055; +0,099] | +0,005 [−0,019; +0,035] |
| map-v1 | 12/10/7 | −0,019 | −0,15 | 0 (n < 30) | 0,683 | 0,531 | +0,152 [−0,009; +0,332] | −0,002 [−0,005; +0,001] |
| map-v2 | 7/10/7 | −0,019 | −0,15 | 0 (n < 30) | 0,656 | 0,531 | +0,125 [−0,028; +0,284] | −0,002 [−0,004; +0,001] |
| logreg | 51/20/21 | −0,485 | −1,36 | 0 | 0,616 | 0,539 | +0,077 [−0,022; +0,194] | −0,006 [−0,043; +0,030] |
| logreg_v2 | 42/20/21 | −0,572 | −1,51 | 0 | 0,610 | 0,539 | +0,071 [−0,031; +0,190] | −0,001 [−0,045; +0,043] |
| lgbm | 51/20/21 | −0,390 | −1,11 | 0 | 0,624 | 0,539 | +0,085 [−0,017; +0,200] | −0,009 [−0,040; +0,022] |
| lgbm_v2 | 42/20/21 | −0,473 | −1,27 | 0 | 0,630 | 0,539 | +0,091 [−0,010; +0,208] | −0,011 [−0,048; +0,025] |
| palpite oficial | 51/21/20 | −0,053 | −0,45 | 0 (sem ganho na validação) | 0,574 | 0,540 | +0,034 [−0,071; +0,150] | +0,001 [−0,004; +0,006] |

- **Brier no teste:** o mercado fica entre 0,177 e 0,186; os modelos, entre 0,188 e 0,244.
- **Pior que o mercado em todos:** o log loss e o Brier de cada modelo puro ficaram acima dos do mercado (13 de 13), mas nenhum IC95 isolado exclui o zero com n = 21.
- **β negativo:** no ajuste em treino + validação, todo β̂ saiu negativo. Isso quer dizer que, nesses 84 jogos, afastar-se do modelo melhorou o fechamento. Nenhum β̂ é significativo (|z| ≤ 1,56). A leitura honesta é que os modelos não têm informação além do preço; não é que o certo seja apostar contra eles.
- **Coluna "β̂ cru":** é o diagnóstico secundário, sem poder de decisão. Aplica o β̂ sem o portão ao teste. Todos os IC95 cruzam o zero.

## Incerteza e poder

- O teste tem 21 jogos (7 nos modelos de mapa). Por isso o veredito por modelo é "sem vantagem", pelo portão, e não uma prova de que nunca haverá vantagem.
- **Estimativa de poder:**
  - Pelo IC do diagnóstico do Elo, o desvio-padrão da diferença por jogo é de cerca de 0,10.
  - Para detectar um ganho de 0,01 de log loss com 80% de poder, seriam necessários cerca de 800 jogos pareados.
  - É uma estimativa por aproximação normal, não uma medição.
- **Testes:** foram 13 (um por modelo), todos registrados aqui. Nenhum passou, nem antes nem depois da correção de Bonferroni.

## O que pode estar errado

- **Amostra e período:** a amostra é pequena e de um só regime, com 5 dias de 05 a 09/11 e quase só BO3.
- **Fechamento:** o fechamento definido aqui (até 6 h antes, 76 ticks e 29 snapshots) não é o último preço exato antes do início em todos os jogos. Os snapshots têm cerca de 45 min de antecedência.
- **Palpite oficial:** a probabilidade do palpite oficial mistura bases diferentes (Elo, ML e ensemble).
- **Famílias de ML:** a versão de ML usada é a mais nova antes do início, e os retreinos diários mudam o modelo dentro da janela.
- **Viés de seleção:** só entram jogos com livro líquido (spread ≤ 0,10) e terminados. Jogos cancelados ou adiados ficam de fora.

## Como verificar

- **Prospectivo:** registrar as entradas de `value_bets_paper` com β = 0 (só o mercado) e medir o CLV. A meta de 150 entradas válidas leva de 3 a 7 semanas.
- **Refazer o estudo com mais dados:** quando houver pelo menos 150 jogos novos com fechamento, rodar uma nova versão com dados posteriores a 09/11, o mesmo protocolo e o teste lido uma vez.
- **Próximo candidato real:** informação nova, não modelos de rating. Por exemplo, o veto Cito, a escalação confirmada e a forma por mapa dos 5 titulares calculada as-of, todos avaliados contra o fechamento por este mesmo módulo.

## Impacto no lucro

Nenhum ganho. A probabilidade da faixa de valor deve ser o próprio mercado: β = 0, EV 0 e nenhuma aposta "com valor" vinda destes modelos. Qualquer aposta com valor positivo derivada deles hoje seria ruído ou margem mal medida.
