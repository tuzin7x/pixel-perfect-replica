# Pré-registro — existe um recorte útil com 85% de acerto? (`selecao-85-v1`)

Escrito em 2026-11-14 (~17h UTC), antes de qualquer execução com dados reais. Missão de desempenho, itens 4 e 5.

## Pergunta
Existe uma regra de seleção, decidida **antes** do jogo e só com informação pré-jogo, cujo acerto fora da amostra é ≥ 85% numa fração útil dos jogos? E esse recorte dá lucro ao preço real da Polymarket?

Uma probabilidade exibida de 85% não comprova 85% de acerto: o estudo mede o acerto observado com intervalo.

## Dados e protocolo (fixos)
- **Dados:** partidas finalizadas e pontuadas do dataset do ML desde 2024-08-07 (`SCORED_FROM`), em ordem cronológica. Mesmo pedido de dataset do estudo contextual (histórico inteiro de mapas).
- **Divisão:** 60/20/20 cronológica, com purga de 24 h antes da validação e antes do teste.
- **Modelos candidatos** (sem odds):
  - **A.** Elo campeão (`champion_elo`, gêmeo de `elo-series-v1/k24`). É walk-forward com embargo de 24 h, logo fora da amostra por construção.
  - **B.** Contextual "both" (λ = 100, fixo do estudo anterior), com pesos ajustados **só no treino**.
  - **C.** Concordância: A e B no mesmo lado, confiança = a menor das duas.
- **Regra de seleção:** confiança = max(p, 1 − p) ≥ t, com t na grade {0,70; 0,725; …; 0,95}. Para cada candidato, t é escolhido **só na validação**: o menor t com acerto de validação ≥ 85% e cobertura de validação ≥ 5%. Sem t que cumpra, o candidato é reprovado já na validação.
- **Teste lido uma vez:**
  - acerto com IC95 (Wilson), cobertura e n;
  - recortes por formato (BO1/BO3/BO5);
  - calibração do Elo em faixas;
  - valor esperado ao preço real: a seleção é só pré-jogo, e o preço é juntado depois.

## Preço (avaliação, nunca entrada de modelo — R04)
- **Fonte:** `docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv`, com preço médio dos negócios nos 60 min antes do início, ≥ 3 negócios, orientado ao nosso time 1.
- **Custo:** taxa 0,05·p·(1−p) mais meio spread de 1 centavo (`roi.net_price`).
- **Medidas:** no recorte, com preço: probabilidade implícita média do lado escolhido, ROI com IC95 por bootstrap (B = 20 000, semente 20261114) e acerto do favorito do mercado no mesmo recorte.
- **Referência exploratória:** "favorito do mercado com preço ≥ m", com m escolhido na **validação** quando houver preço nela. Como o arquivo de preços cobre só 26/09–09/11, a referência é descritiva e nunca política (uso de odd na escolha exige modelo ancorado ao mercado pré-registrado, R04).

## Critério (pré-registrado)
- **Recorte de 85% comprovado fora da amostra:** no teste, acerto ≥ 85% **e** limite inferior de Wilson ≥ 80% **e** cobertura ≥ 5% dos jogos do teste.
- **Recorte lucrativo:** além disso, IC95 do ROI ao preço líquido com limite inferior ≥ 0 nos jogos com preço.

Passar no primeiro critério sem passar no segundo significa acertar muito em favoritos que o mercado já paga pouco. Nesse caso não há melhoria de lucro.

## Depois do teste
- Nenhum resultado vira palpite, gate ou política sozinho.
- **Se algum candidato passar,** o próximo passo é prospectivo: acompanhar o mesmo recorte nas previsões gravadas antes dos jogos (Elo k24 e contextual em sombra), com leitura aos 100 jogos qualificados e as mesmas métricas. Promoção é decisão da dona, com política nova pré-registrada.
- **Se nenhum passar,** o resultado é negativo e fica registrado aqui e no diário.

## Resultado

### Execução 1 — histórico truncado (2026-11-14 ~18h55 UTC, run 43629196868, código `fc5405c`)
**Defeito descoberto por esta execução.** Nenhum jogo do teste tinha preço (`priced` = 0 em todos os candidatos, e faltava a referência de mercado). Motivo: a leitura do dataset do ML guardava as 40 000 partidas finalizadas **mais antigas**. Desde 11/11, o backfill de histórico antigo levou a tabela acima disso (46 985 em 14/11), e o histórico passou a terminar em ~22/05/2026. A planilha de preços cobre 26/09–09/11. Corrigido no PR seguinte (histórico completo desde 2023-08-07 ou erro).

Os números abaixo valem para o período que o dataset continha. O teste vai até ~mai/2026; as datas exatas não estavam na saída.

- **Dados:** 27 414 jogos pontuados: treino 16 448, validação 5 443 e teste 5 447.
- **A. Elo campeão: reprovado já na validação.** Nenhum limiar teve acerto ≥ 85% com cobertura ≥ 5%.
  - Calibração no teste:
    - 0,80–0,85: 84,2% (n = 171);
    - 0,85–0,90: 85,0% (n = 60);
    - ≥ 0,90: 89,5% (n = 19).
  - Só 4,6% dos jogos ficam com confiança ≥ 0,80.
- **C. Concordância: reprovada na validação.** A confiança é a menor das duas, e o Elo raramente fica confiante.
- **B. Contextual "both": aprovado no critério de acerto.**
  - Limiar 0,825, escolhido na validação: 247/290 = 85,2%, com cobertura de 5,3%.
  - **Teste: 298/346 = 86,1% (IC95 82,1–89,4%), cobertura de 6,35%.**
  - Por formato:
    - BO3: 236/271 = 87,1% (IC95 82,6–90,6%);
    - BO1: 59/72 = 81,9% (IC95 71,5–89,1%);
    - BO5: 3/3.
  - Calibração no teste:

    | Faixa de confiança | Acerto | Confiança média |
    |---|---|---|
    | 0,80–0,85 | 82,4% | 82,2% |
    | 0,85–0,90 | 88,6% | 87,1% |
    | ≥ 0,90 | 89,1% | 92,7% |

  - Os 86% vêm de o modelo estar calibrado e muito confiante nesses jogos, que são favoritos fortes. Não é uma "regra mágica".
- **Lucro: não medido** (sem preço no período).
- **Ressalva:** este período de teste já tinha sido lido uma vez pelo estudo contextual (log loss), que escolheu a variante "both". Não é um teste virgem.

### Emenda (2026-11-14 ~19h30 UTC, escrita antes da execução 2)
- **Execução 2:** mesmo código e mesmas regras, no histórico completo depois da correção da leitura. Ficam iguais:
  - a grade, o alvo, a cobertura mínima e o limite inferior;
  - λ = 100, a semente e os candidatos;
  - o preço e o custo.
- **Só a saída ganha campos:** `lastFinishedAt`, `testFrom`, `testTo` e `pricedTest`, para mostrar as janelas.
- **O limiar é escolhido de novo, mecanicamente, na nova validação.** Ela cobre parte do teste da execução 1, que já foi lido; a regra é automática e não deixa escolha ao analista.
- **A decisão vem da execução 2,** que usa os dados que este pré-registro pretendia e é a única com preço no teste. A execução 1 fica como verificação num período anterior e não "salva" uma execução 2 reprovada. As duas são relatadas.
- **Prospectivo, fixado agora e antes de qualquer jogo:** se a execução 2 aprovar um candidato, ele é acompanhado nas previsões gravadas antes do jogo.
  - Para o contextual "both": a sombra `contextual-critic-v1/both-l100`, só as gravadas depois da publicação da correção.
  - Recorte: confiança ≥ o limiar da execução 2.
  - Leitura única aos 100 jogos qualificados liquidados:
    - acerto com IC95 de Wilson;
    - nos jogos com odd de referência da Polymarket (`reference_odds` > 1 ou fechamento `closingFromTicks`): ROI ao preço líquido com IC95 por bootstrap (B = 20 000, semente 20261114) e o acerto do favorito do mercado.
  - Passar só PROPÕE à dona; nunca vira palpite, gate ou política sozinho (R04/R23/R27).
