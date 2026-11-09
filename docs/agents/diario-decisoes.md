# Diário de decisões do 7x

Só se acrescenta; nunca se reescreve o passado (`docs/agents/padrao-de-conduta.md`, seção 1).
Formato: data, quem decidiu, decisão, evidência (com n e IC95 e onde reproduzir), alternativa descartada e por quê.

## 2026-11-08: dono / Claude
- **Decisão:** direção de apostas de valor no pré-jogo; o produto é privado; a odd pode entrar numa faixa separada; modo papel até 150 apostas com CLV positivo.
- **Evidência:** nenhum modelo bate o fechamento da Polymarket (log loss 0,56–0,62 contra cerca de 0,49 do mercado; 53–91 jogos pareados); misturar qualquer peso de modelo com o mercado piorou o log loss em todos os modelos testados; a abertura (cerca de 11h e meia antes) foi só um pouco pior que o fechamento (0,508 contra 0,494; 63 jogos). Consultas nesta sessão sobre `shadow_forecasts`, `market_kickoff_snapshots` e `polymarket_odds_ticks`.
- **Descartado:** apostar com os modelos atuais (sem vantagem medida) e o bot ao vivo por enquanto (vantagem por velocidade improvável: a Cito grátis declarava 60 s de atraso e entregou dado com 5 min; os spreads ao vivo da Polymarket eram de 1 a 2 centavos).
- **Incerteza:** amostras pequenas; a diferença para o mercado (cerca de 0,08 de log loss) é grande demais para ser ruído, mas a conclusão vale para *estes* modelos, não para modelos com dados novos.
