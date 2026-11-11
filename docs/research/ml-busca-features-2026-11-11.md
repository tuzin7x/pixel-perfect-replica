# Busca pesada de informação nova para o ML, 2026-11-11

Pré-registro: `docs/agents/diario-decisoes.md`, "PRÉ-REGISTRO: busca pesada de informação nova para o ML". Código: `ml/cs2ml/features_v3.py`, `ml/cs2ml/search.py`. Execução: `cs2-ml.yml`, `job = search`, run 42952231509, no runner da dona (notebook), commit `4158d30`.

## Resumo

**Nenhum candidato passou.** A busca achou combinações que melhoravam o log loss em 0,004 nos períodos de busca, mas esse ganho não se repetiu na parte trancada do histórico. Com os dados que temos hoje (resultado de série, ranking da Valve e 90 dias de mapas), o ML atual já extrai o que há para extrair; mais colunas derivadas dos mesmos resultados não acrescentam informação comprovada.

O que a parte trancada confirmou, de novo e em dados nunca usados: o ML atual é melhor que o Elo (log loss -0,017 a -0,018) e pior que o preço do mercado (+0,027 a +0,030).

## Execução

- 497 experimentos em 40 minutos (0,67 h das 8 h de orçamento), 1 bloco; parou sozinha ao terminar.
- 34 231 jogos pontuados: 29 096 na busca (8 períodos de validação em janela crescente, embargo de 24 h) e 5 135 trancados (22/07 a 11/2026), lidos uma vez.
- Passo aceito só com ganho de log loss >= 0,0003.

## O que a busca escolheu (só nos períodos de busca)

| Família | Log loss antes | Depois | Ganho | Escolhas |
|---|---|---|---|---|
| Regressão logística | 0,62084 | 0,61652 | 0,0043 | Elo mapa a mapa; janelas de forma; força dos adversários; forma ponderada no tempo; margem (51 colunas) |
| LightGBM | 0,61972 | 0,61609 | 0,0036 | Elo com K = 40; força dos adversários; forma ponderada no tempo (35 colunas) |

Grupos que não ganharam nem nos períodos de busca: sequência, atividade, formato, nível do torneio, incerteza, confronto direto, mapas, profundidade de mapas e elenco da Valve. Nenhuma coluna isolada passou do limiar.

## Teste final na parte trancada (5 135 jogos)

Referência = melhor família atual na parte trancada (`lgbm_v1`, ajustada com o mesmo esforço dos candidatos). Regra pré-registrada: candidato passa se a diferença for negativa e o limite superior corrigido para 3 candidatos ficar abaixo de zero.

| Modelo | Acerto | Brier | Log loss | Contra o Elo | Contra a referência | IC95 | Limite corrigido | Passa? |
|---|---|---|---|---|---|---|---|---|
| Elo | 62,92% | 0,22398 | 0,63835 | | | | | |
| logreg v1 (atual) | 64,85% | 0,21684 | 0,62160 | -0,0168 | | | | |
| lgbm v1 (atual, referência) | 64,99% | 0,21624 | 0,62049 | -0,0179 | | | | |
| logreg v3 | 64,42% | 0,21669 | 0,62119 | -0,0172 | +0,0007 | [-0,0024; +0,0037] | +0,0044 | não |
| lgbm v3 | 64,52% | 0,21671 | 0,62150 | -0,0169 | +0,0010 | [-0,0013; +0,0034] | +0,0038 | não |
| média dos dois v3 | 64,54% | 0,21609 | 0,61995 | -0,0184 | -0,0005 | [-0,0029; +0,0018] | +0,0023 | não |

## Contra o mercado e ROI (1 345 jogos da parte trancada com preço real anterior ao início)

Preço = média dos negócios da Polymarket nos 60 min antes do início; custo = taxa + 1 centavo; aposta fixa de 1 unidade. Todos os retornos têm mais de 800 apostas.

| Modelo | Log loss | Contra o mercado (IC95) | ROI valor >= 3% (IC95) | ROI palpite >= 60% (IC95) |
|---|---|---|---|---|
| Mercado | 0,57759 | | | |
| Elo | 0,61728 | +0,0397 [+0,0251; +0,0541] | -10,3% [-18,5; -1,9] | -0,2% [-5,1; +4,8] |
| logreg v1 | 0,60788 | +0,0303 [+0,0166; +0,0438] | -9,3% [-17,6; -0,7] | +2,6% [-2,0; +7,2] |
| lgbm v1 | 0,60469 | +0,0271 [+0,0138; +0,0404] | -13,1% [-21,1; -4,5] | +2,2% [-2,5; +6,8] |
| logreg v3 | 0,61093 | +0,0333 [+0,0197; +0,0467] | -15,1% [-23,3; -6,8] | +0,7% [-3,9; +5,2] |
| lgbm v3 | 0,60868 | +0,0311 [+0,0179; +0,0443] | -14,1% [-22,3; -5,4] | +3,3% [-1,3; +7,9] |
| média v3 | 0,60864 | +0,0311 [+0,0178; +0,0440] | -13,6% [-21,8; -5,0] | +2,7% [-1,9; +7,3] |

- Todo modelo é pior que o mercado, com o intervalo inteiro acima de zero.
- A regra de valor perde em todos, de forma significativa.
- A regra do palpite >= 60% fica entre -0,2% e +3,3%; nenhum intervalo exclui zero. O maior número (lgbm v3, +3,3%) não é motivo para escolher esse modelo: ele não passou no critério principal e a diferença para os outros está dentro do ruído.

## Auditoria dos dados

Cobertura dentro do conjunto que o ML usa (parte de busca / parte trancada):

| Informação dos dois times | Busca (29 096) | Trancada (5 135) |
|---|---|---|
| Ranking da Valve | 45% | 54% |
| Algum resultado de mapa | 3% | 68% |
| Pelo menos 8 mapas cada | 2% | 54% |
| Elenco no ranking da Valve | 34% | 40% |
| Pelo menos 10 jogos cada | 74% | 72% |
| Confronto direto anterior | 41% | 39% |

No banco (consulta de 11/11): 38 800 jogos terminados desde 01/2021; resultado mapa a mapa da PandaScore: 0 linhas (`match_maps`); mapas da Liquipedia: 9 980; vetos: 0; histórico de elencos: 8 dias, 239 times; estatística por jogador: 0; LAN/online conhecido em 382 jogos (1%); fase do torneio em 100%, mas fora do conjunto do ML; odds ao vivo da Polymarket desde 06/11 (202 jogos); odds históricas: 1 752 jogos em 45 dias.

**A lacuna que mais pesa:** os dados de mapa só existem para os últimos meses. Na parte de busca, 3% dos jogos tinham mapa dos dois times; por isso as famílias de mapa não puderam ser aprendidas, e isso não prova que mapa não ajuda.

## Limitações

- As colunas novas são todas derivadas dos mesmos resultados de série; não havia fonte nova.
- Contexto competitivo ficou restrito ao nível do torneio (LAN e fase não estão no conjunto do ML).
- Alterações de elenco só pelo ranking da Valve (34% a 40% dos jogos).
- Preços reais cobrem 45 dias e só jogos com mercado na Polymarket.
- O ganho visto na busca (0,004) e não confirmado depois é o efeito esperado de escolher entre 497 experimentos; foi para isso que a parte trancada existiu.
- Máquina: carga média 70 (pico 181) em 16 núcleos, porque cada um dos 15 processos da regressão abriu várias linhas de cálculo; funcionou, mas desperdiçou tempo. Memória livre mínima 10 GB. GPU ociosa a 52 °C. A temperatura do processador não é exposta dentro do Ubuntu no Windows.

## Próximos investimentos, por impacto esperado

1. **Histórico mapa a mapa de anos, não de 90 dias.** É a informação que o mercado usa e que nos falta em 97% do histórico. Exige rever o limite de 4 pedidos por rodada da Liquipedia (R09) ou achar o resultado por mapa na PandaScore; decisão da dona.
2. **Histórico de elencos e de quem jogou.** Hoje há 8 dias. Troca de jogador é o que mais muda a força de um time e o Elo demora a perceber.
3. **LAN/online e fase do torneio dentro do conjunto do ML.** A fase já existe para 100% dos jogos; é barato de ligar.
4. **Preço da casa onde a dona aposta.** A Gamdom aparece inativa na fonte gratuita; sem isso o ROI real fica sem medida.
5. **Parar de ajustar os mesmos dados.** Dois estudos seguidos (walk-forward e esta busca) mostram que o teto com os dados atuais é o ML v1.

## Decisão

Pelo pré-registro: nenhuma família nova. Nada foi registrado, promovido ou alterado em produção.
