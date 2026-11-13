# Linha de base congelada — 2026-11-13 (auditoria do bot)

Congelada antes de qualquer resultado das correções e dos challengers novos (`ensemble-v2/sym-elo-glicko-ctx`,
`v6q2-tier-fast-2026-11-13/k16-t50-b1.5-dur`, ML `r4-2026-11-13`). Dados: banco de produção, só SELECT, 14/11 ~00h UTC.

## 1. Modelos em sombra (prospectivo, previsões gravadas antes do jogo e liquidadas)

Primeira previsão de cada família por jogo; Δ = log loss do modelo − referência nos MESMOS jogos (negativo = melhor);
IC95 por bootstrap pareado (B = 20 000). Mercado = meio do livro da Polymarket, spread ≤ 0,10, último antes do início,
orientado ao time 1 da previsão.

| modelo|n|acerto [IC95]|Brier|log loss|n vs Elo|Δ vs Elo [IC95]|n c/ mercado|Δ vs mercado [IC95]|log loss mercado |
|---|---|---|---|---|---|---|---|---|---|
| elo-series-v1/k24|324|59.0% [53.6; 64.3]|0.2302|0.6522|324|+0.0000 [+0.0000; +0.0000]|222|+0.0935 [+0.0598; +0.1263]|0.5557 |
| ensemble-v1/elo-glicko-ctx|232|59.5% [53.2; 65.8]|0.2219|0.6322|232|-0.0161 [-0.0388; +0.0068]|184|+0.0618 [+0.0259; +0.0980]|0.5644 |
| glicko-v1/c12-rd350|232|60.8% [54.5; 67.1]|0.2239|0.6355|232|-0.0128 [-0.0417; +0.0168]|184|+0.0650 [+0.0239; +0.1075]|0.5644 |
| lgbm|251|61.8% [55.7; 67.8]|0.2239|0.6363|251|-0.0115 [-0.0411; +0.0187]|200|+0.0649 [+0.0269; +0.1045]|0.5504 |
| lgbm-players-v1|22|68.2% [48.7; 87.6]|0.2512|0.7104|22|+0.0041 [-0.0992; +0.1246]|16|+0.0271 [-0.0826; +0.1206]|0.6152 |
| lgbm-players-v1/base|22|63.6% [43.5; 83.7]|0.2520|0.7061|22|-0.0002 [-0.1022; +0.1191]|16|+0.0261 [-0.0747; +0.1109]|0.6152 |
| lgbm-v2|238|59.7% [53.4; 65.9]|0.2253|0.6413|238|-0.0049 [-0.0353; +0.0269]|191|+0.0728 [+0.0342; +0.1131]|0.5529 |
| logreg|251|59.8% [53.7; 65.8]|0.2245|0.6378|251|-0.0100 [-0.0388; +0.0196]|200|+0.0708 [+0.0314; +0.1121]|0.5504 |
| logreg-v2|238|58.4% [52.1; 64.7]|0.2256|0.6400|238|-0.0062 [-0.0365; +0.0241]|191|+0.0727 [+0.0330; +0.1139]|0.5529 |
| map-v1/k20-km16-s8|113|61.1% [52.1; 70.1]|0.2402|0.6730|113|+0.0154 [-0.0235; +0.0550]|83|+0.1363 [+0.0820; +0.1918]|0.5410 |
| map-v2/k20-km16-s8-mov1-uniform|108|55.6% [46.2; 64.9]|0.2398|0.6712|108|+0.0149 [-0.0222; +0.0535]|79|+0.1366 [+0.0827; +0.1925]|0.5443 |
| market-correction-v1/beta0|127|58.3% [49.7; 66.8]|0.2121|0.6082|112|-0.0460 [-0.0909; +0.0009]|114|+0.0026 [-0.0183; +0.0229]|0.6074 |
| v5-shadow-2026-11-03/hl30-l30|324|61.1% [55.8; 66.4]|0.2247|0.6387|324|-0.0135 [-0.0271; +0.0006]|222|+0.0720 [+0.0387; +0.1037]|0.5557 |
| v6-tier-fast-2026-11-04/k16-t50-b1.5-dur|284|64.4% [58.9; 70.0]|0.2201|0.6287|284|-0.0213 [-0.0536; +0.0120]|221|+0.0671 [+0.0231; +0.1122]|0.5556 |
| v7-roster-2026-11-05/k24-shrink0.5|285|58.2% [52.5; 64.0]|0.2278|0.6472|285|-0.0033 [-0.0091; +0.0025]|222|+0.0917 [+0.0588; +0.1240]|0.5557 |

Leitura:
- **Nenhum modelo vence o campeão Elo com IC95 inteiro abaixo de zero.** O mais perto é `market-correction-v1/beta0`
  (referência de mercado, nunca promovível) e o V5 (−0,0135 [−0,0271; +0,0006]).
- **Todos perdem para o mercado** (Δ positivo com IC95 inteiro acima de zero), exceto a correção de mercado, que empata.
- O acerto do V6 (64,4%) é o maior, mas o log loss não é distinguível do Elo; acerto sozinho não prova modelo melhor.
- Calibração do campeão por faixa (n = 324): 50–60% previsto → 52,3% de acerto; 60–70% → 68,8%; ≥ 70% → 85,2% (n = 27).
  Por formato: BO1 (n = 73) log loss 0,699 (pior que 50/50); BO3 (n = 250) 0,640.

## 2. Livro oficial (só palpites com odd real, R24)

- Acumulado: 22 V · 16 D (57,9%), ROI −23,4% [−45,5%; −1,9%] (n = 38, `recorded_model`); CLV médio −3,7% (n = 40).
- A favor do mercado (favorito pela odd): 33, −3,88 u; contra: 5, −5,00 u.
- Política p9 (registro a partir de T-3 h) começou em 13/11; p10 entra com o grupo 1 da auditoria.

## 3. Critérios pré-registrados para os challengers novos

- `ensemble-v2`, `v6q2` e ML r4: leitura nos checkpoints de 150/300/450 jogos pareados com o campeão, bootstrap pareado
  B ≥ 20 000, limite unilateral corrigido (alfa 0,025 / número de leituras × famílias) abaixo de zero **e** Δ contra o mercado
  reportado. Passar não promove: promoção é decisão da dona (R27/R34). Nenhum parâmetro é escolhido no teste já lido.
- O ganho de acerto não vale sozinho: exige log loss/Brier melhores e CLV não negativo na trilha de valor.
- Se nenhum passar, o campeão fica e o resultado negativo é registrado com os números.

## 4. Conferência operacional (14/11 ~00h UTC, só SELECT)

- RLS ligado em todas as tabelas públicas; nenhum palpite de jogo encerrado sem liquidação.
- Jobs 24 h: 1 173 sucesso, 72 parcial, 4 pulados, 1 erro. Os parciais são adiamentos por tempo (a liquidação roda no próprio
  job `scheduled_settlement`, último sucesso há 3 min), espera do gate da Liquipedia e descoberta FACEIT incompleta; o erro foi
  limite da FACEIT.
- Frescor: feed 1–2 min, liquidação 3 min, pesquisa 1 min, agentes ~2 h.
- Próximas 24 h: 24 jogos, 16 com tick da Polymarket, 0 com opinião (esperado: a janela p9 abre em T-3 h).
- ML: 8 versões r3 ativas (2 por família); depois do grupo 2 elas param de prever até o `train` registrar versões r4.
- Migração 0176 (índice de `data_sync_logs`) **não aplicada** (aguarda ok da dona).
- Políticas registradas nos últimos 3 dias: p7 25, p8 74, p9 39.
