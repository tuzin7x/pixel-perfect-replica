# Diário de decisões do 7x

Só se acrescenta; nunca se reescreve o passado (`docs/agents/padrao-de-conduta.md`, seção 1).
Formato: data, quem decidiu, decisão, evidência (com n e IC95 e onde reproduzir), alternativa descartada e por quê.

## 2026-11-08: dono / Claude
- **Decisão:** direção de apostas de valor no pré-jogo; o produto é privado; a odd pode entrar numa faixa separada; modo papel até 150 apostas com CLV positivo.
- **Evidência:** nenhum modelo bate o fechamento da Polymarket (log loss 0,56–0,62 contra cerca de 0,49 do mercado; 53–91 jogos pareados); misturar qualquer peso de modelo com o mercado piorou o log loss em todos os modelos testados; a abertura (cerca de 11h e meia antes) foi só um pouco pior que o fechamento (0,508 contra 0,494; 63 jogos). Consultas nesta sessão sobre `shadow_forecasts`, `market_kickoff_snapshots` e `polymarket_odds_ticks`.
- **Descartado:** apostar com os modelos atuais (sem vantagem medida) e o bot ao vivo por enquanto (vantagem por velocidade improvável: a Cito grátis declarava 60 s de atraso e entregou dado com 5 min; os spreads ao vivo da Polymarket eram de 1 a 2 centavos).
- **Incerteza:** amostras pequenas; a diferença para o mercado (cerca de 0,08 de log loss) é grande demais para ser ruído, mas a conclusão vale para *estes* modelos, não para modelos com dados novos.

## 2026-11-09: dono / Claude (higiene de palpites)
- **Decisão 1, portão de amostra nos tiers ML e ensemble:** cada time precisa de pelo menos 5 séries e pelo menos 2 nos últimos 90 dias (mesmo critério do moderado; `engine/sample-gate.ts`). Sem isso, abstenção.
  - **Evidência:** Analista Esportivo, 03–08/11: ML com time abaixo de 5 séries teve 4V–6L; com amostra suficiente, 8V–1L. Corte exploratório, sem correção para testes múltiplos.
  - **Descartado:** manter os palpites de times sem histórico.
- **Decisão 2, versão exibida e usada pelo ML:** campeão; senão, o desafiante LightGBM mais recente. Deixa de ser escolhida pela nota de teste.
  - **Evidência:** Auditor e Cientista Quantitativo apontaram que escolher pela nota de teste a cada retreino diário reaproveita o teste e infla o resultado.
- **Pré-registro dos limiares em vigor:** mudar qualquer um é hipótese nova, testada em dado novo.
  - **Palpites:** validado ≥ 58% com 2+ barras; moderado ≥ 60% com 5 séries e 2 em 90 dias; consenso Elo ≥ 60% + V6 ≥ 65%; filtro de concordância ensemble ≥ 55%; ML ≥ 60%; ensemble ≥ 65%; portão de amostra 5/2.
  - **Apostas:** valor ≥ 3% no ask; spread ≤ 0,10; bancas com odd ≥ 1,50, agressiva com máx(US$ 10; 20% do disponível), controlada com 1/4 de Kelly até 2%.
- **Incerteza:** as regras vêm de amostras pequenas. Serão julgadas prospectivamente por log loss contra o fechamento e por CLV.
