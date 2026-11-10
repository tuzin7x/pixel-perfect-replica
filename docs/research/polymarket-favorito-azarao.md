# Viés favorito-azarão no fechamento da Polymarket (CS2) — resultado negativo, com pista

Pré-registro: `docs/agents/diario-decisoes.md`, 2026-11-10 (~10h40 UTC), escrito antes de ver qualquer número.
Scripts: `scripts/research/polymarket-close-history.py` (coleta) e `polymarket-close-calibration.py` (teste).
Dados: `docs/research/data/polymarket-cs2-closes-2026-09-26_2026-11-09.csv` (a API só serve os ~2.000 eventos fechados mais recentes; este arquivo não pode ser baixado de novo depois).

## Dados
- 1.862 mercados de vencedor da série resolvidos 1/0, de 26/09 a 09/11/2026 (Gamma, série 10310).
- Fechamento = média ponderada por tamanho da probabilidade do resultado 1 nos negócios (lado tomador, Data API v2) de [T-60 min, T).
- Amostra primária (>= 3 negócios na janela): n = 1.428; treino = 999 primeiros, teste = 429 últimos (17 dias).

## Teste primário (pré-registrado)
p* = sigmoid(b x logit(m)), b ajustado só no treino.

| | b (treino) | log loss do mercado (teste) | delta (p* - m) | IC95 |
|---|---|---|---|---|
| primário | 1,176 | 0,5807 | -0,0014 | [-0,0062; +0,0038] |

**Não passa:** o intervalo cruza zero. Pela regra pré-definida, nada muda: nenhuma versão sombra nova, nenhuma banca nova.

## Secundários (só relatados)
| variante | n | b | delta | IC95 |
|---|---|---|---|---|
| com intercepto | 1.428 | 1,154 (a = +0,080) | -0,0020 | [-0,0079; +0,0034] |
| janela 30 min | 1.306 | 1,203 | +0,0002 | [-0,0053; +0,0066] |
| janela 180 min | 1.533 | 1,219 | +0,0008 | [-0,0046; +0,0064] |
| >= 1 negócio | 1.629 | 1,179 | 0,0000 | [-0,0050; +0,0053] |
| >= 5 negócios | 1.292 | 1,241 | +0,0008 | [-0,0065; +0,0088] |
| só BO1 | 214 | 1,320 | -0,0141 | [-0,0382; +0,0184] |
| só BO3 | 1.196 | 1,138 | -0,0001 | [-0,0043; +0,0045] |

## Calibração do fechamento (amostra inteira, descritivo, os dois lados de cada mercado)
| faixa de preço | n | preço médio | acerto | diferença | diferença menos a taxa |
|---|---|---|---|---|---|
| 0,0-0,1 | 53 | 0,067 | 0,038 | -0,030 | -0,033 |
| 0,1-0,2 | 178 | 0,155 | 0,118 | -0,037 | -0,044 |
| 0,2-0,3 | 281 | 0,254 | 0,206 | -0,048 | -0,057 |
| 0,3-0,4 | 421 | 0,353 | 0,347 | -0,006 | -0,017 |
| 0,4-0,5 | 493 | 0,449 | 0,460 | +0,012 | -0,001 |
| 0,5-0,6 | 497 | 0,551 | 0,539 | -0,012 | -0,024 |
| 0,6-0,7 | 419 | 0,647 | 0,654 | +0,007 | -0,004 |
| 0,7-0,8 | 283 | 0,746 | 0,792 | +0,046 | +0,036 |
| 0,8-0,9 | 178 | 0,845 | 0,882 | +0,037 | +0,030 |
| 0,9-1,0 | 53 | 0,933 | 0,962 | +0,030 | +0,026 |

## Leitura honesta
- O sinal aponta sempre para o mesmo lado (b entre 1,14 e 1,32 em todas as variantes; favoritos de 0,70 a 0,90 ganharam 3,7 a 4,6 pontos acima do preço), mas **não é significativo fora da amostra**: o ganho de log loss é pequeno demais para 429 mercados de teste. Cada faixa isolada está a ~1,5-1,9 erros-padrão de zero; com dez faixas olhadas, isso é compatível com acaso.
- A tabela é da amostra inteira e descritiva; não é o teste pré-registrado e não autoriza aposta.
- O preço aqui é de negócio, não o ask executável: quem compra o favorito paga o ask, acima da média dos negócios. Parte (ou tudo) da diferença de +3 pontos pode sumir no spread.
- Ruído do preço de negócio puxa b para baixo; o b real pode ser um pouco maior.

## Próximo passo pré-registrado (sem custo)
- Congelar b = 1,176 (o do treino). Repetir o MESMO teste só em mercados com T depois de 2026-11-10, quando houver >= 1.000 novos (cerca de 4-5 semanas): delta de log loss de sigmoid(1,176 x logit(m)) contra m, mesmo bootstrap. Passa só com IC95 inteiro abaixo de 0.
- Em paralelo, o livro de papel já grava o ask executável dos nossos jogos; a mesma pergunta pode ser medida ali com preço de compra real quando houver amostra.
