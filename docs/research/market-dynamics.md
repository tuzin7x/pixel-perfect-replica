# Dinâmica de preço da Polymarket em CS2 (market-dynamics-v1, 2026-11-09)

**Pergunta:** existe vantagem na dinâmica do próprio mercado, como entrar cedo, viés favorito/azarão no fechamento, tendência ou reversão do preço, cotar como maker ou explorar a liquidez?
**Resposta:** nenhuma das 5 hipóteses passou. Sem vantagem: a trilha de valor continua devolvendo o próprio mercado (EV 0).

## Protocolo
- **Pré-registro** em `scripts/research/market-dynamics/PREREG.txt` (sha256 `cda598a2…1498`), escrito às 13:05 UTC, antes de exportar qualquer vencedor ou preço por jogo.
- **Amostra:** 105 jogos encerrados com fechamento (05/11 09:10 a 09/11 ~09:07 UTC); 88 BO3, 16 BO1 e 1 BO5.
- **Testes:** 13 testes primários com Bonferroni (α = 0,05/13). Divisão cronológica 60/20/20; o teste usa os 21 jogos mais recentes e foi lido uma vez.
- **Reprodução:** bootstrap por jogo com B = 10.000 e semente 20261109; `python3 -I scripts/research/market-dynamics/study.py scripts/research/market-dynamics`. O md5 das linhas exportadas é `ea7a75eccdf29c333c31ae7734d2f74d`.

## Resultado

| Hipótese | n dev/teste | Efeito no dev | Veredito |
|---|---|---|---|
| **H1 — entrar cedo:** T-24h (favorito e azarão) | 1/1 | — | inconclusivo (quase nunca há livro em T-24h) |
| H1 — T-12h, favorito | 19/12 | CLV −3,0% | inconclusivo, sinal contrário |
| H1 — T-12h, azarão | 19/12 | CLV −6,8% | inconclusivo, sinal contrário |
| H1 — T-6h, favorito | 41/16 | CLV −1,6% [−3,4; +0,2] | não passou |
| H1 — T-6h, azarão | 41/16 | CLV −7,6% [−12,2; −3,4] | não passou |
| **H2 — viés no fechamento:** H2a, calibração média do favorito | 84/21 | +2,5 pp | não passou |
| H2b — ROI comprando o favorito no fechamento | 84/21 | −1,3% | não passou |
| H2c — ROI comprando o azarão no fechamento | 84/21 | −27,6% | não passou (prejuízo) |
| **H3 — tendência ou reversão do preço** | 1/1 | — | inconclusivo |
| **H4 — maker (cotar 1 tick abaixo do ask)** em T-24h | 1/1 | — | inconclusivo |
| **H5 — liquidez:** spread largo piora a calibração | 84/21 | c = −0,81 | não passou |

## Achados que explicam o resultado
- **Entrar cedo não é executável.** A partir de cerca de 18 h antes do jogo, o livro de CS2 na Polymarket é largo (spread mediano de 0,45) ou o mercado ainda não existe. Há 56 jogos com livro válido entre 0 e 6 h, e só 3 entre 24 e 30 h.
- **O preço já está certo 6 a 12 h antes.** A deriva do preço justo até o fechamento é zero (favorito em T-6h: +0,85% [−0,8; +2,6]). Quem entra como taker só paga o spread: −2,4% no favorito e −5,3% no azarão.
- **Maker sofre seleção adversa.** A ordem só é executada quando o preço vai contra. Em T-6h, as ordens executadas no favorito tiveram CLV de −2,4% [−4,3; −0,6] (exploratório).
- **A Polymarket cobra taxa de taker em esportes**, `0,05·p·(1−p)` por share (pesquisa da mesma data), e este estudo não a descontou. Com ela, o CLV de taker fica ainda pior.
- **Inclinação de calibração do fechamento:** dev b = 1,75 [1,18; 2,71]. Aplicada ao teste, deu Δ log loss de +0,0015, ou seja, nenhum ganho fora da amostra. É o mesmo sinal do `mscale` (`fatigue-market.md`), nos mesmos jogos.

Os 13 exploratórios, decididos depois de ver os dados e sem poder de decisão, estão em `secondary.py` e `secondary.json`.

## Incerteza
- **Poder:** para detectar +1% de CLV líquido seriam necessários cerca de 550 jogos com âncora. Para validar uma inclinação de 1,5 a 1,75 por log loss, de 320 a 700 jogos.
- **Amostra:** um regime único de 4 a 5 dias; só entram jogos com livro líquido.

## Próximo passo (pré-registro proposto, decisão da dona)
1. **Sombra `close-calib-v1/b1.75`:**
   - Antes do início, gravar `p = sigmoid(1,75·logit(m))`, com m = preço justo do último tick até 30 min antes.
   - Aposta em papel com EV ≥ 3% LÍQUIDO da taxa e spread ≤ 0,05.
   - Teste com 300 ou mais jogos novos.
2. **Dados do livro:** gravar o tamanho no topo do livro e os negócios antes de refazer o H4. A profundidade nos ticks entra na mesma leva desta data.
