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
  - *[Emenda 2: o rótulo "comprovado" exagera. Atender este critério mostra **acerto observado** ≥ 85% com limite inferior ≥ 80%; isso não demonstra taxa verdadeira sustentada ≥ 85%, porque o limite admite taxa verdadeira de até 80%. Novo nome: "critério de acerto atendido".]*
- **Recorte lucrativo:** além disso, IC95 do ROI ao preço líquido com limite inferior ≥ 0 nos jogos com preço.
  - *[Emenda 2: este gate aceitava um único preço (prova: 1 vencedor a 0,85 dá ROI +15,4% com intervalo degenerado). Em qualquer confirmação nova vale o gate v1.1 da Emenda 2.]*

Passar no primeiro critério sem passar no segundo significa acertar muito em favoritos que o mercado já paga pouco. Nesse caso não há melhoria de lucro.

## Depois do teste
- Nenhum resultado vira palpite, gate ou política sozinho.
- **Se algum candidato passar,** o próximo passo é prospectivo: acompanhar o mesmo recorte nas previsões gravadas antes dos jogos (Elo k24 e contextual em sombra), com leitura aos 100 jogos qualificados e as mesmas métricas. Promoção é decisão da dona, com política nova pré-registrada.
- **Se nenhum passar,** o resultado é negativo e fica registrado aqui e no diário.

## Resultado

### Execução 1 — histórico truncado (run 43629196868: criada 18:54:40Z, concluída 18:58:10Z de 14/11; código `fc5405c`)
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

### Emenda 1 (commit `0ab4d3a` de 14/11 19:16:25Z, integrada em `cdc3442` às 19:17:11Z; escrita antes da execução 2, criada às 19:18:56Z)
*O título dizia "~19h30 UTC"; a hora certa vem do commit e da execução. Corrigido na Emenda 2, sem reescrever o histórico do git.*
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

### Execução 2 — histórico completo (run 43631415070: criada 19:18:56Z, concluída 19:20:20Z de 14/11; código `cdc3442`): **resultado negativo**
- **Dados:** 34 391 jogos pontuados (treino 20 634, validação 6 819, teste 6 838). O teste vai de 25/05 a 14/11/2026. A última partida finalizada é de 14/11 18h10, e todos os 1 345 jogos com preço caem no teste.
- **Elo campeão e concordância:** reprovados já na validação.
- **Contextual "both":** limiar 0,825 escolhido na validação (365/428 = 85,3%, cobertura de 6,3%).
  - **Teste: 325/391 = 83,1% (IC95 79,1–86,5%), cobertura de 5,7%. Não passa:** o acerto fica abaixo de 85% e o limite inferior abaixo de 80%.
  - Por formato:
    - BO1: 57/66 = 86,4% (IC95 76,1–92,7%);
    - BO3: 265/322 = 82,3% (IC95 77,8–86,1%);
    - BO5: 3/3.
  - **Valor nos 94 jogos do recorte com preço:**
    - acerto de 85,1%, contra preço implícito médio do lado escolhido de 81,8%;
    - o favorito do mercado acertou 84,0% nesses mesmos jogos;
    - **ROI +2,7% (IC95 −7,0% a +12,2%)**: não significativo.
    - *[Emenda 2]* São **94 com preço entre os 391 selecionados (24%)**: uma parte pequena e não aleatória do recorte.
      - Só entram jogos ligados à Polymarket, com ≥ 3 negócios, de 26/09 a 09/11, quase sempre de tier mais alto.
      - O ROI é **simulado**: preço médio dos negócios nos 60 min antes do início, mais taxa e meio spread estimados. Não é execução real nem o preço no instante do palpite.
      - Pelo gate v1.1 isso seria "amostra insuficiente" (94 < 100) e também "cobertura de preço insuficiente" (24% < 50%).
  - Calibração no teste:

    | Faixa de confiança | Acerto | Confiança média |
    |---|---|---|
    | 0,80–0,85 | 82,0% | 82,3% |
    | 0,85–0,90 | 84,3% | 87,2% |
    | ≥ 0,90 | 84,2% | 92,6% |

    Acima de 0,85 o modelo fica um pouco confiante demais nesse período.
- **Elo, calibração no teste:**
  - 0,80–0,85: 85,1% (n = 202);
  - 0,85–0,90: 86,7% (n = 75);
  - ≥ 0,90: 84,6% (n = 13).
- **Referência de mercado (descritiva; nunca política, R04/R25),** favorito com preço ≥ m nos 1 345 jogos com preço:

  | m | Acerto | IC95 | Jogos | Parte dos jogos com preço |
  |---|---|---|---|---|
  | 0,70 | 84,5% | 81,0–87,4% | 489 | — |
  | 0,75 | 87,4% | 83,3–90,5% | 332 | — |
  | 0,80 | 90,1% | 85,5–93,4% | 223 | 16,6% |
  | 0,85 | 92,7% | 86,8–96,1% | 124 | — |
  | 0,90 | 96,2% | — | 52 | — |

### Conclusão
- **Pelo critério pré-registrado, nenhum candidato atendeu o critério de acerto na execução que decide (a 2).**
  - O acerto **observado** de 86,1% da execução 1 (período até mai/2026, histórico truncado) não se repetiu no período mais recente: 83,1%.
  - Mesmo o 86,1% não demonstraria taxa verdadeira sustentada ≥ 85% (Emenda 2).
  - Não há recorte lucrativo comprovado.
- **Acerto observado de 85% ou mais só aparece nos favoritos fortes do mercado** (≥ 0,80: ~90% observado, IC95 85,5–93,4%). Esse acerto é informação do mercado, que já cobra por ela: com preço médio ~0,87 mais taxa, o empate fica em ~88–89% de acerto.
  - **Exploratório, não pré-registrado:** no fechamento oficial (ticks desde 06/11, só 8 dias), o favorito ≥ 0,80 foi 36/36, com preço médio de compra de 0,88. A amostra é pequena demais para afirmar lucro; o IC95 de Wilson do acerto vai de 90,4% a 100%.
  - **Hipótese possível:** viés favorito–azarão. Exigiria um teste prospectivo pré-registrado em papel, e a decisão é da dona. Hoje é vedado: odd nunca escolhe vencedor (R25), e um modelo ancorado ao mercado precisa de teste próprio (R04).
- **Nada muda em palpites, gates ou políticas.** A sombra contextual continua com sua leitura própria aos 300 jogos.

## Emenda 2 (2026-11-14, revisão da r6; escrita antes de qualquer confirmação nova)
Nada foi executado de novo para esta emenda. As duas execuções ficam preservadas como dados, e a decisão negativa não muda.
- Execução 1: `docs/research/data/selecao-85-v1-run1-43629196868.json`.
- Execução 2: `docs/research/data/selecao-85-v1-run2-43631415070.json`.

### Rótulos
- **"Critério de acerto atendido"** substitui "recorte de 85% comprovado". Significa acerto observado ≥ 85%, Wilson inferior ≥ 80% e cobertura ≥ 5% no teste. Só uma confirmação prospectiva fala de taxa sustentada.
- **ROI = simulado:** preço médio histórico mais custos estimados, nunca execução real. Ele sempre vem com o número de jogos com preço **e** o de selecionados.

### Gate de lucro v1.1 (`ml/cs2ml/selection.py`, `VERSION = "selecao-85-v1.1"`)
- **Só é avaliado se o critério de acerto foi atendido;** senão o estado é `nao_avaliado`.
- **Amostra mínima:** **≥ 100 jogos com preço** no recorte; abaixo disso, `amostra_insuficiente`.
  - Nos preços desses recortes (~0,80–0,90), uma aposta tem desvio-padrão de lucro de ~0,40–0,45.
  - Com 100 jogos, o IC95 do ROI fica em ~±8–9 pp. Com menos, nada se separa da taxa.
- **Representatividade:** **≥ 50% dos selecionados do teste com preço**; abaixo disso, `cobertura_insuficiente`. Com menos, o ROI fala só pelos jogos de mercado líquido, uma minoria do recorte.
- **Intervalo de decisão:** o mais largo entre o bootstrap (B = 20 000, semente 20261114) e o de Wilson do acerto × pagamento médio.
  - Se todos os jogos com preço têm o mesmo resultado, o bootstrap vira um ponto; o de Wilson não.
  - Um só vencedor nunca aprova.
- **Estados separados:**

  | Estado | Quando |
  |---|---|
  | `aprovado` | limite inferior ≥ 0 |
  | `reprovado` | limite superior < 0 |
  | `inconclusivo` | intervalo contém 0 |
  | `amostra_insuficiente` / `cobertura_insuficiente` | regras acima |
  | `nao_avaliado` | critério de acerto não atendido |

  "Inconclusivo" nunca é "aprovado".
- **Testes:** `ml/tests/test_selection.py`. Cobrem:
  - zero, um e poucos preços, e o caso da revisão (200 selecionados, 175 vitórias, um vencedor a 0,85: ROI +15,42% → `amostra_insuficiente`);
  - todos vencedores com amostra suficiente (o bootstrap aprovaria, o gate não);
  - cobertura baixa, e amostras adequadas aprovada, reprovada e inconclusiva;
  - as duas execuções guardadas relidas com o v1.1: a decisão continua negativa e nenhum candidato vira `aprovado`.

### As duas execuções relidas com o v1.1 (`reclassify`, sem recalcular nada)
- **Execução 1, contextual "both":** critério de acerto atendido (observado 298/346 = 86,1%). Lucro `amostra_insuficiente` (0 preços).
- **Execução 2 (a que decide):** nenhum candidato atendeu o critério de acerto. Lucro `nao_avaliado`; o contextual teria 94 preços em 391 selecionados, o que daria `amostra_insuficiente`.
- **Decisão: resultado negativo, inalterado.**

