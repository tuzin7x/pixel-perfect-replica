# CS2 Intelligence AI V3 — Plano para buscar +15% de melhoria preditiva real

## Resumo honesto
Com os dados de hoje (só resultados de séries do PandaScore, ranking Valve, sem mapas, sem jogadores e sem elencos datados), um ganho de +15% relativo é **improvável**. As referências públicas para CS2 ficam em 62–66% de acerto quando há dados de mapa e de jogador. O plano abaixo busca o maior ganho possível de forma verificável. Ele separa o que dá para fazer já, o que depende de você (chaves, licenças, aprovações) e o que só se comprova com jogos futuros. Nenhuma meta aparece como atingida sem um teste fechado.

## Métrica primária (fixada antes de qualquer teste)
- **Primária: log loss** no conjunto de teste bloqueado. Ela premia probabilidades corretas e pune excesso de confiança, que é o que o bot publica.
- **Co-primária: Brier.** Acurácia, calibração por faixa, intervalo de confiança de 95%, V/D, cobertura e abstenções aparecem sempre ao lado.
- **Meta +15% relativa:** Brier 0,2403 → ≤0,2043, ou acerto 58,3% → ≥67,0%, sempre na **mesma população inteira**. Quando houver filtro (só picks de alta evidência), mostrar a curva cobertura × acerto e o número da população total. Acerto de um subconjunto nunca será chamado de +15%.

## Diagnóstico da v2 (o que já foi verificado)
- 1.815 séries de 2026 utilizáveis, 0 placares por mapa, 0 estatísticas de jogador, 0 observações de elenco datadas e torneios sem nível informado.
- O Elo é subconfiante na faixa 55–60% (prevê 57%, observa 66%, n=154). Há sinal, mas a calibração ajustada só no treino não capturou.
- O Elo v2 piorou: mais parâmetros, mesma informação. Os fatores da matriz de cobertura (forma, força dos adversários, ranking) derivam todos dos mesmos resultados, então se sobrepõem.

Hipóteses testáveis:
1. A mistura de equipes academy e tier 1 numa só escala distorce os ratings.
2. BO1 é mais ruidoso e precisa de margem própria.
3. Mudança de elenco zera parte do rating, e hoje isso é invisível.
4. O ranking Valve atual é usado no passado, o que pode ter vazado informação no histórico. Precisa virar snapshot datado.
5. Placar da série (2-0 contra 2-1) carrega informação que o Elo ignora.
6. Atividade, inatividade e o número de jogos no calendário mudam a incerteza do rating.

## Ganho esperado por hipótese (hipóteses, não garantias)

| Hipótese | Dados necessários | Disponível agora? | Ganho esperado no Brier | Custo |
|---|---|---|---|---|
| Rating com incerteza (Glicko-2) | resultados | sim | 0 a −1% | baixo |
| Margem da série (2-0/2-1) e K por formato | resultados | sim | −0,5 a −2% | baixo |
| Ranking Valve datado como prior | snapshots históricos VRS (GitHub público) | sim, a importar | −1 a −3% | médio |
| Separar tiers por grafo de confrontos | resultados | sim | −0,5 a −2% | médio |
| Regressão logística regularizada + ensemble calibrado | itens acima | sim | −1 a −3% (somado, não aditivo) | médio |
| Ajuste por elenco (5 titulares datados) | observações PandaScore por jogo | parcial | −1 a −4% | médio |
| Modelo por mapa + vetos confirmados | placares por mapa | não (plano atual) | −3 a −8% | depende de licença |
| Estatísticas de jogador (FACEIT verificado / demos) | identidades aprovadas, demos com permissão | não | −2 a −6% | depende de ação externa |

Faixa realista só com o que existe hoje: **2–6% de melhora no Brier**. Os +15% dependem de mapas e jogadores com licença.

## Etapas

**Etapa 1 — Protocolo e baseline fixos (já, custo baixo)**
- Congelar o conjunto de dados com hash e reproduzir o Elo atual.
- Dividir 2026 em blocos temporais: T0 treino até 31/07, T1 validação aninhada de agosto a setembro, T2 teste bloqueado de outubro.
- Embargo de 24h ou pelo fim real da partida.
- Bootstrap agrupado por dia e torneio.
- O holdout antigo de 545 séries fica aposentado para ajuste: só é lido uma vez por candidato final.
- Período prospectivo: jogos a partir da aprovação, sem nenhum ajuste.
- Go: o baseline reproduz o resultado com diferença de no máximo 0,001 no Brier.

**Etapa 2 — Qualidade de dados 2026 (já, custo baixo a médio)**
- Remover duplicatas e revisar IDs, horários de início e fim, BO e placares coerentes.
- Importar os snapshots históricos do ranking Valve com data e usar só o snapshot anterior ao jogo.
- Coletar a escalação de cada série quando o PandaScore a fornece, com data.
- Separar tiers pelo grafo de confrontos.
- Relatório de cobertura antes e depois por fator.
- Go: zero vazamento nos testes, cobertura de ranking datado ≥80% e de elenco por série medida.

**Etapa 3 — Challengers só com dados atuais (já, custo médio)**
Candidatos:
- Glicko-2;
- Elo com margem da série e K por formato e tier;
- Elo com decaimento por inatividade;
- regressão logística L2 com diferença de rating, ranking datado, BO, calendário, forma ponderada, força dos adversários e mudança de elenco;
- ensemble com calibração isotônica ou de Platt.

Ablação por feature e limite de complexidade. Gradient boosting fica de fora até haver ≥5 mil séries.
- Go (validação T1): melhora no log loss com limite inferior do IC95% acima de zero.
- No-go: manter o Elo e registrar a falha.

**Etapa 4 — Teste bloqueado e ativação (já, após a Etapa 3)**
- Uma única leitura em T2.
- Ativar como modelo registrado só se: log loss e Brier melhores com IC95% > 0, calibração por faixa dentro de ±5 p.p. e nenhuma piora >2% em BO1, BO3, favorito ou azarão.
- A previsão nova é gravada com a versão do modelo. Palpites e previsões anteriores ficam intactos.

**Etapa 5 — Fontes externas (depende de você)**
- FACEIT: aprovar os 5 candidatos e só vincular por Steam ou revisão.
- Mapas: plano do PandaScore com placares por mapa, ou GRID (exige contrato).
- Demos com permissão para Awpy/demoparser2.
- HLTV só com licença.

Para cada fonte, o plano mede valor esperado, cobertura antes e depois e custo antes de integrar.

**Etapa 6 — Validação prospectiva (só com o tempo)**
- Mínimo de 400 séries futuras sem ajuste.
- Painel de drift semanal.
- Os +15% só podem ser anunciados se aparecerem também aqui.

## Risco e parte comercial
- Unidades e lucro só com odds reais autorizadas, horário da cotação e stake definida antes.
- A odd nunca entra no modelo e serve só para análise de valor depois.
- Modo de abstenção quando a incerteza do modelo for alta.
- Evidência não é probabilidade de lucro, e não há garantia financeira.

## Custo estimado (ressalva: estimativa)
- Etapas 1–4: trabalho moderado, cerca de 3 a 5 rodadas de implementação. Roda em scripts de servidor, sem serviços pagos.
- Etapa 5: depende de licenças. Etapa 6: só tempo.

## Checklist de aceitação
- [ ] Métrica primária e divisão T0/T1/T2 registradas antes dos testes
- [ ] Baseline reproduzido
- [ ] Testes de vazamento (ranking, elenco, embargo) passando
- [ ] Ablação e relatório por formato, tier, favorito/azarão e elenco verificado
- [ ] Teste bloqueado lido uma vez, com IC95% agrupado
- [ ] Resultado na população total junto com a curva cobertura × acerto
- [ ] Nenhuma previsão ou palpite histórico alterado
- [ ] Ativação só com go numérico. Senão, Elo mantido e falha documentada
- [ ] Avaliação prospectiva iniciada, sem alegar +15% antes dela

## Detalhes técnicos
- Arquivos novos:
  - `src/lib/engine/model-lab.ts`: protocolo de blocos, bootstrap agrupado, log loss como métrica primária;
  - `src/lib/engine/glicko2.ts`, `src/lib/engine/rating-v3.ts` e `src/lib/engine/logit-v3.ts`;
  - `src/lib/engine/tier-graph.ts`.
- Dados:
  - `scripts/` com importador dos snapshots VRS históricos para `team_statistics` ou tabela própria, com data de publicação;
  - escalação por série em `pandascore_roster_observations`.
- Resultados:
  - `backtest_results` com segmentação;
  - `model_versions` com status `draft` → `active` só com go;
  - `docs/motor-v3-*.md` com o relatório.
- Ativação: `src/lib/engine/prediction-jobs.server.ts` grava previsões com a nova versão.
- Admin: painel com baseline × challenger e drift.
- SQL de leitura usado na auditoria: contagem de finalizadas por formato/mês, duplicatas por (time1, time2, horário ±2h) e cobertura de elenco por série.
