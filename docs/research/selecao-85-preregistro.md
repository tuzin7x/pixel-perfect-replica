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
(preenchido depois da execução; o teste é lido uma única vez)
