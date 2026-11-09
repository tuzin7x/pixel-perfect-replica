# Cansaço e escala do preço contra o fechamento (fatigue-market-v1), 2026-11-09

**Veredito: sem vantagem.** Nenhuma das três variáveis pré-registradas (descanso, carga de 48 h e escala do próprio preço) passa o portão. Com isso β = 0 e a probabilidade volta a ser o próprio fechamento da Polymarket (EV 0).

Este estudo cobre só a parte do item 10 da fila que tem dado no banco. Veto real, forma por mapa dos titulares (Cito) e LAN/online continuam **bloqueados por falta de dado**, como mostra a seção "O que ficou de fora".

## Pergunta e modelo

Uma assimetria de cansaço conhecida antes do jogo, ou a escala do próprio preço (viés favorito/azarão), corrige o preço de fechamento?

`p = sigmoid(logit(m) + β·x / sd_treino(x))`

- `m` é o preço justo sem margem do fechamento: os meios do livro dos dois lados, normalizados (`fairFromBook`).
- Cada variável tem o seu β. Não há intercepto (o lado 1 é arbitrário) e `x` não é centrado.
- Versão: `fatigue-market-v1/offset-l2-noint`, no script `scripts/research/fatigue-market-study.ts`.

**Variáveis (K = 3, ordem fixa, todas orientadas pelo `team1_id`):**

| Variável | Definição | Leitura de β |
|---|---|---|
| `rest` | `ln(1 + min(h1, 336)) − ln(1 + min(h2, 336))`; `h` = horas desde o início da série anterior do time (status `finished`, início antes do kickoff; sem série em 14 dias → 336) | β > 0: mais descanso ajuda |
| `load48` | nº de séries `finished` do time 1 iniciadas em [kickoff − 48 h, kickoff) menos as do time 2 | β < 0: carga atrapalha |
| `mscale` | `logit(m)` | β > 0: favorito subprecificado; β < 0: favorito sobreprecificado |

As três usam só o calendário de jogos já iniciados antes do kickoff e o preço, que também é anterior ao início. Não há vazamento de resultado.

## Protocolo, declarado antes de exportar os dados

O pré-registro está em `docs/agents/diario-decisoes.md`, na entrada "2026-11-09 (~12h45 UTC): Pesquisador semanal".

- **Divisão:** cronológica global 60/20/20, com 63/21/21 jogos.
  - Treino: 05/11 09:10 a 07/11 14:10.
  - Validação: 07/11 14:23 a 08/11 09:08.
  - Teste: 08/11 09:11 a 09/11 09:06 UTC.
- **Ajuste:**
  - Probabilidades limitadas a [0,01; 0,99].
  - Penalidade L2 `(λ/2)·β²`, com λ escolhido na validação na grade {0,25; 1; 4; 16; 64}; empate → λ maior.
  - O β final é reajustado em treino + validação.
- **Portão (β = 0, EV 0):** o β só fica se cumprir tudo isto:
  - n de ajuste ≥ 30 e convergência;
  - o ajuste do treino melhora a validação contra o mercado;
  - |z| de Wald ≥ 2,394 (Bonferroni bilateral, 0,05/3).
- **Teste:** lido uma vez.
  - Δ log loss (corrigido − mercado), com IC95 por bootstrap pareado (B = 10.000, semente 20261109).
  - Com n de teste < 30, o resultado é "inconclusivo".
- **Secundário, sem poder de decisão:**
  - o β cru aplicado ao teste;
  - ROI de 1 unidade comprando no ask quando `p/ask − 1 ≥ 3%` e spread ≤ 0,05 (as regras do `would_bet`).

## Dados

- **Fonte:** `scripts/research/fixtures/fatigue-market-2026-11-09.json`. São 105 jogos encerrados, de 05/11 09:10 a 09/11 09:06 UTC.
  - md5 das linhas: `9a60bddff08e7061c1308d63699379b3`. O mesmo md5 foi devolvido pelo banco na exportação e conferido no arquivo.
  - A exportação foi feita às 12h50 UTC, só com SELECT, pela ferramenta `query_database`. A consulta exata é `DATASET_SQL`, no script.
- **Fechamento:** mesma definição de `market-correction-study.ts`: o último livro negociável, até 6 h antes e antes do início real, com bid e ask nos dois lados e spread ≤ 0,10. Como a regra é a mesma, os 105 jogos são os mesmos daquele estudo.
- **Calendário:** as variáveis de cansaço vêm de `matches`, com o início real em `scheduled_at` e o status atual.
  - `rest` ≠ 0 em 101 jogos; `load48` ≠ 0 em 57.
- **Sem dado pessoal.**

## Resultados

Para reproduzir: `bun scripts/research/fatigue-market-study.ts [--json]` (ou `bunx tsx`).

| Variável | λ | β treino | Validação: mercado → corrigido | β̂ (treino+val) | z | β usado | Teste: mercado | Δ corrigido − mercado | Δ β̂ cru − mercado [IC95] (diagnóstico) |
|---|---|---|---|---|---|---|---|---|---|
| rest | 0,25 | +0,075 | 0,541 → 0,530 | +0,261 | 1,01 | 0 | 0,539 | 0 | +0,036 [−0,009; +0,088] |
| load48 | 0,25 | −0,191 | 0,541 → 0,520 | −0,315 | −1,20 | 0 | 0,539 | 0 | +0,031 [−0,013; +0,079] |
| mscale | 4 | +0,467 | 0,541 → 0,527 | +0,477 | 1,64 | 0 | 0,539 | 0 | −0,005 [−0,053; +0,052] |

- **Portão:** as três melhoraram a validação, mas nenhuma chegou perto do z exigido (|z| ≤ 1,64 contra 2,394). Por isso β = 0, e o corrigido é igual ao mercado no teste.
- **Sinais:** os de cansaço apontam na direção esperada (mais descanso ajuda, mais carga atrapalha). Mesmo assim, aplicados crus ao teste, **pioraram** o fechamento em +0,031 e +0,036 de log loss (IC95 cruzam o zero). É o padrão de ajuste a ruído.
- **`mscale` (favorito subprecificado):** é o único com diagnóstico do lado certo (−0,005), mas o IC95 é de ±0,05, o que equivale a nada com n = 21.
- **Valor simulado (diagnóstico):**
  - Com o portão, não há nenhuma aposta. O mercado contra o seu próprio ask nunca tem EV ≥ 3%.
  - Com o β cru, `rest` teria feito 9 apostas com ROI −40% [−100%; +21%], `load48` 9 apostas com −29% [−100%; +48%] e `mscale` 16 apostas com +0,7% [−31%; +28%].
  - Nada disso é distinguível de zero, e não tem poder de decisão.

## Incerteza e poder

- O teste tem 21 jogos. O desvio-padrão da diferença de log loss por jogo (β cru) ficou entre 0,11 e 0,13.
- Para detectar um ganho de 0,01 de log loss com 80% de poder e α = 0,05, seriam necessários de **cerca de 970 a 1.250 jogos pareados** (aproximação normal; é estimativa, não medição).
- No ritmo atual, de cerca de 25 jogos com fechamento por dia, isso dá de 6 a 7 semanas por variável.
- **Testes feitos:** 3, todos registrados aqui. Nenhum passou, nem antes nem depois de Bonferroni. Nada mais foi testado neste estudo.

## O que pode estar errado

- **Sobreposição da janela de teste:** a janela de teste (08–09/11) é a mesma do `market-correction`, que já tinha sido lida para os modelos de rating. As três variáveis daqui nunca foram olhadas nela, mas o pesquisador já sabia que "o mercado foi difícil de bater nesses dias".
- **Amostra e regime:** a amostra é pequena e de um só regime: 5 dias, 88 BO3 / 16 BO1 / 1 BO5, e cerca de 95% de tier C/D entre os jogos com preço no período (109 de 115). Cansaço pode importar mais em LAN de vários dias, que quase não está na amostra.
- **Calendário incompleto:** `matches` só tem o que o PandaScore entrega. Um jogo que falta (qualificatória, showmatch) subestima a carga, e times sem série em 14 dias recebem 336 h, o que pode ser só falta de cobertura.
- **Granularidade:** `load48` conta séries, não mapas. Um BO3 de 3 mapas e um 2–0 valem o mesmo.
- **Escala do preço:** `mscale` usa o fechamento até 6 h antes, e 29 dos 105 jogos têm snapshot de cerca de 45 min. Um viés favorito/azarão mais perto do início pode ser diferente.
- **Viés de seleção:** só entram jogos com livro líquido (spread ≤ 0,10) e terminados.

## O que ficou de fora do item 10 (sem dado no banco, medido nesta sessão)

- **Veto real:** `liquipedia_map_vetoes` tem 0 linhas.
- **Forma por mapa dos 5 titulares (Cito):** não há tabela Cito no banco. Os agregados `lineup-stats` são calculados na data da requisição e não podem entrar (regra do AGENTS.md); seria preciso guardar as stats por mapa com data.
- **LAN/online:** `tournaments.is_lan` é nulo em todos os torneios com preço; `matches.is_lan` é falso ou nulo em todos.
- **Trocas de elenco:** já estão em V7 e nas famílias ML v2 (via VRS), que não bateram o fechamento (`market-correction.md`). `pandascore_roster_observations` só começa em 03/11, o que não basta para um histórico as-of.

## Como verificar

- **Prospectivo, sem mexer em nada:** refazer este mesmo script, com os mesmos parâmetros e a mesma versão, sobre jogos com início **depois de 09/11 09:06 UTC**, quando houver pelo menos 150 com fechamento, o que leva cerca de 6 dias.
  - A única variável que vale acompanhar é `mscale` (z = 1,64). Se ela passar o portão em dado novo, vira uma versão sombra nova, por decisão do dono.
- **Para destravar o resto do item 10:**
  - guardar as stats por mapa e o veto da Cito com data (item 11 da fila);
  - preencher `is_lan`;
  - depois, testar cada variável contra o fechamento com este mesmo protocolo.

## Impacto no lucro

Nenhum. Cansaço (descanso e carga de 48 h) e a escala do preço não corrigem o fechamento com a amostra atual. A faixa de valor continua com β = 0, e nenhuma aposta "com valor" deve sair dessas variáveis. Os sinais crus de cansaço, aplicados ao teste, teriam perdido dinheiro (ROI −29% a −40% em 9 apostas cada, sem significância).
