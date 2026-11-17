# Cansaço e escala do preço contra o fechamento: repetição em dado novo (2026-11-16)

Item 10 da fila ("Apostas de valor"), a parte que tem dado no banco.

É a repetição pré-registrada do estudo de 09/11 (`docs/research/fatigue-market.md`). O registro está no diário em 2026-11-16, por volta de 12h45 UTC. Usa o mesmo script, a mesma versão e os mesmos parâmetros, mas só com jogos novos.

## Conclusão

- **Sem vantagem.** Nenhuma das três variáveis passou o portão. O β ficou em 0 nas três, e a previsão corrigida é o próprio fechamento (EV 0).
- **A pista de 09/11 não se repetiu.** O `mscale` tinha z = 1,64 em 09/11; agora tem z = 0,50.

## Método, sem nenhuma mudança

- **Modelo:** `p = sigmoid(logit(m) + β·x / sd_treino(x))`.
  - Um β por variável, sem intercepto, com penalidade L2.
  - Versão `fatigue-market-v1/offset-l2-noint`, com `FATIGUE_MARKET_PARAMS` iguais aos de 09/11.
- **Variáveis:** `rest`, `load48` e `mscale`, na mesma ordem e com as mesmas definições.
- **Ajuste:**
  - divisão cronológica 60/20/20;
  - λ escolhido na validação, na grade {0,25; 1; 4; 16; 64}, com empate indo para o λ maior;
  - β final reajustado em treino + validação.
- **Portão:** o β só fica se tiver n ≥ 30, convergência, ganho na validação e |z| ≥ 2,394 (Bonferroni 0,05/3, bicaudal).
- **Teste, lido uma vez:** Δ log loss (corrigido − fechamento), com IC95 por bootstrap pareado (B = 10.000, semente 20261109).
- **Única diferença: o conjunto de jogos.**
  - Entram só jogos com início depois de 2026-11-09T09:06:59Z, o último jogo do conjunto de 09/11.
  - Nenhum id em comum com o conjunto antigo (conferido: 0 de 230).

## Dados

- **Fonte:** `scripts/research/fixtures/fatigue-market-2026-11-16.json`.
  - Exportado em 16/11 às 12h44 UTC, só com SELECT, pela ferramenta `query_database`.
  - A consulta exata está em `scripts/research/fatigue-market-2026-11-16.sql`. É o `DATASET_SQL` do script com uma linha a mais: o filtro de data.
- **Jogos:** 230 encerrados com fechamento, de 09/11 12:01 a 16/11 09:11 UTC.
  - md5 das linhas: `8ee2eb2897cfe3a85f0eff0199dfaa19`. É o mesmo valor devolvido pelo banco e conferido pelo script.
  - Formatos: 181 BO3, 47 BO1 e 2 BO5.
  - Fechamento vindo de tick em 223 jogos e de snapshot em 7. A mediana é de 12 min antes do início, com máximo de 305 min.
  - `rest` ≠ 0 em 221 jogos; `load48` ≠ 0 em 116.
- **Fora do estudo:** dos 291 jogos encerrados no período, 61 ficaram de fora por falta de livro negociável nas 6 h antes do início.
- **Divisão:**
  - treino: 138 jogos (09/11 12:01 a 13/11 14:02);
  - validação: 46 (13/11 14:05 a 14/11 19:06);
  - teste: 46 (14/11 21:04 a 16/11 09:11).
- **Sem dado pessoal.**

## Resultados

Para reproduzir:

```bash
bun scripts/research/fatigue-market-study.ts scripts/research/fixtures/fatigue-market-2026-11-16.json
```

| Variável | λ | β treino | Validação: mercado → corrigido | β̂ (treino+val) | z | β usado | Teste: mercado | Δ corrigido − mercado | Δ β̂ cru − mercado [IC95] (diagnóstico) |
|---|---|---|---|---|---|---|---|---|---|
| rest | 64 | +0,102 | 0,6218 → 0,6235 | +0,090 | 0,93 | 0 | 0,6061 | 0 | +0,0015 [−0,0080; +0,0105] |
| load48 | 64 | −0,059 | 0,6218 → 0,6229 | −0,048 | −0,51 | 0 | 0,6061 | 0 | +0,0020 [−0,0045; +0,0088] |
| mscale | 64 | +0,052 | 0,6218 → 0,6216 | +0,052 | 0,50 | 0 | 0,6061 | 0 | +0,0001 [−0,0055; +0,0066] |

- **Portão:**
  - `rest` e `load48` pioraram a validação.
  - `mscale` melhorou a validação em 0,0002, mas com z = 0,50, contra 2,394 exigido.
  - Resultado: β = 0 nas três.
- **λ = 64 nas três:** é o maior valor da grade. A validação prefere encolher o β até perto de zero.
- **Sinais:** apontam na mesma direção de 09/11 (mais descanso ajuda, mais carga atrapalha, favorito levemente subprecificado). Mas são bem menores e não têm significância.
- **Valor (secundário, sem poder de decisão):**
  - Com o portão, não houve nenhuma aposta.
  - Com o β cru:
    - `rest`: 7 apostas, ROI +17% [−80%; +153%];
    - `load48`: 4 apostas, todas perdidas;
    - `mscale`: nenhuma aposta.
  - São amostras minúsculas, ou seja, ruído.
- **Leitura secundária (a), declarada antes:** só os jogos com fechamento até 30 min antes do início, que aproxima o fechamento R47.
  - São 216 jogos, com 44 no teste.
  - O resultado é o mesmo: β = 0 nas três (z = 0,86, −0,45 e 0,35).
  - O Δ cru do `mscale` foi −0,0006 [−0,0046; +0,0042].
  - Para reproduzir: filtrar as linhas com `closing_lead_min` ≤ 30 e rodar o mesmo script.

### Comparação com 09/11 (informativa, não é um teste novo)

| z de β̂ | 09/11 (n = 105) | 16/11 (n = 230) |
|---|---|---|
| rest | 1,01 | 0,93 |
| load48 | −1,20 | −0,51 |
| mscale | 1,64 | 0,50 |

Com mais que o dobro de jogos, a pista do `mscale` encolheu. É o padrão de quem ajustou ruído.

## Incerteza e poder

- **Teste:** 46 jogos.
  - O IC95 do Δ cru exclui ganhos maiores que cerca de 0,005 a 0,008 de log loss, conforme a variável.
  - Ganhos menores que isso não ficam excluídos.
- **n para detectar 0,01 de log loss** (80% de poder, com o desvio observado do Δ): cerca de 36 jogos de teste (`mscale`), 43 (`load48`) e 82 (`rest`).
  - Conclusão: um ganho do tamanho de uma vantagem útil apareceria em `mscale` e `load48`. Ele não apareceu.
- **Número de testes:**
  - 3 nesta rodada, com correção de Bonferroni;
  - mais 3 na leitura (a), sem poder de decisão;
  - mais os 3 da rodada de 09/11, já lidos em dados independentes.
  - Nenhum passou.

## O que pode estar errado

- **Fechamento de 6 h** (o do protocolo) é diferente do fechamento R47 (30 min). A leitura (a) cobre isso e dá o mesmo resultado.
- **Seleção:** só entram jogos com livro negociável (230 de 291). Jogos sem mercado ou com spread largo ficam de fora, e é justamente neles que o preço poderia errar mais. Por isso a conclusão vale só para mercados líquidos.
- **Calendário incompleto:** o cansaço conta só séries encerradas que estão no banco. Séries menores que o PandaScore não traz não entram, e o `rest` pode estar inflado para times que jogam muitas qualificatórias.
- **Regime:** é uma semana de dados (09/11 a 16/11). Um campeonato grande, com outra densidade de jogos, pode mudar o padrão.
- **λ na borda da grade:** a grade não mostra se um λ ainda maior seria melhor. Se fosse, isso só reforça que β ≈ 0.

## Como verificar

- **Sem nova repetição para estas três variáveis.** Duas leituras em dados independentes deram β = 0.
  - Reabrir só com uma hipótese nova, pré-registrada e testada em dado novo. Exemplo: cansaço medido por mapas jogados, e não por séries.
- **O resto do item 10 continua bloqueado por falta de dado no banco:**
  - veto e stats por mapa com data (item 11, Cito Pro, sem plano);
  - `is_lan` vazio.

## Impacto no lucro

- **Nenhum.** Nada muda em produção.
- O estudo confirma que cansaço e escala do preço não dão vantagem sobre o fechamento.
- Ele também evita gastar com uma versão sombra nova, que sob a p12 nem seria ligada.
