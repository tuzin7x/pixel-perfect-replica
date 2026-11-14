# Placar por população e instante — reconciliação (2026-11-14)

Revisão da r6. Três números circularam e pareciam brigar: 36–24 no relatório das ~17h, 39–27 numa medição pública de 13/11 e 45–32 no agregado da landing às 19:52:34Z.

Eles não brigam. **São populações diferentes, medidas em instantes diferentes.** Nada no banco foi alterado para fazer totais coincidirem. Tudo saiu de SELECTs somente leitura em `scripts/research/placar-populacoes.sql` (Q1–Q7), rodados em 14/11 às ~20h20Z.

## Populações (filtro e código de origem)

| Pop. | Filtro | Onde no código |
|---|---|---|
| P0 | todos os escolhidos: `picked_team_id` não nulo, qualquer `kind`, com ou sem odd | — |
| **P1** | **landing pública:** P0 e `reference_odds > 1` | `public-stats.functions.ts` (`getPublicBotStats`) |
| P2 | oficiais de modelo: `kind = recorded_model` e `basis` ∈ {model, moderate, consensus, ml, ensemble}, com ou sem odd | `frozen-bot-pick.ts`, `opinion-ledger-view.ts` |
| **P3** | **oficiais com odd:** P2 e `reference_odds > 1` | — |
| P4a | preliminares/exploratórios com odd: P1 e `kind ≠ recorded_model` (`preliminary`, `exploratory_form`, todos de 03/11) | — |
| P4b | preliminares/exploratórios com ou sem odd | — |
| **P5** | **oficiais com odd e probabilidade numérica:** P3 com `inputs.probability1` ∈ (0,1) e gravado antes do início | `recordedOpinionProbability`; base das métricas |
| A1 / A2 | abstenções: `outcome = abstained`, oficiais (`recorded_model`) / todas | — |
| Banner | P2 decididos com fechamento R47, **mesmo sem odd no registro** | `market-reality.functions.ts` |

**Estado no instante T:** a linha entra se `recorded_at ≤ T`. Ela vale vitória, derrota ou anulada se `settled_at ≤ T`; senão fica pendente. A abstenção conta desde o registro. Em 14/11 nenhuma linha decidida tinha `settled_at` nulo.

**Validação do método:** a reconstrução de P1 em 19:52:34Z dá **45–32** (77 decididos = 13 preliminares + 64 de modelo), exatamente o que a landing respondeu.

## Quando cada placar valeu (Q2)

| Placar | População | Valeu de | Até |
|---|---|---|---|
| **39–27** (13/11) | P1 landing | 13/11 23:48:00Z | 14/11 10:45:04Z |
| **36–24** (relatório "~17h") | **P3** oficiais com odd | 14/11 17:15:04Z | 18:30:01Z |
| 117–64 (mesmo relatório) | P2 oficiais com ou sem odd | 14/11 17:15:04Z | 18:30:01Z |
| **45–32** (landing 19:52:34Z) | P1 landing | 14/11 19:03:00Z | (vigente às 20:21Z) |

Na janela do 36–24, a landing (P1) valia **44–29**. **O 36–24 nunca foi o placar público.** Ele exclui os 13 preliminares de 03/11 (8–5), que a landing conta e sinaliza ("incluindo 13 preliminares de 03/11").

## Tabela por instante (Q3)

Formato das células: vitórias–derrotas · pendentes · anuladas. O denominador do WinRate é vitórias + derrotas.

| População | 13/11 23:59:59Z | 14/11 17:00:00Z | 14/11 18:00:00Z (medição) | 14/11 19:52:34Z = agora (20:21Z) |
|---|---|---|---|---|
| P0 todos os escolhidos | 136–75 · 2 · 56 (211) | 140–77 · 9 · 56 (217) | 141–77 · 8 · 56 (218) | 142–80 · 4 · 57 (222) |
| **P1 landing** | **39–27** · 1 · 11 (66) | 43–29 · 8 · 11 (72) | 44–29 · 7 · 11 (73) | **45–32** · 4 · 11 (77) |
| P2 oficiais (com ou sem odd) | 112–62 · 2 · 45 (174) | 116–64 · 9 · 45 (180) | 117–64 · 8 · 45 (181) | 118–67 · 4 · 46 (185) |
| **P3 oficiais com odd** | 31–22 · 1 · 9 (53) | 35–24 · 8 · 9 (59) | **36–24** · 7 · 9 (60) | 37–27 · 4 · 9 (64) |
| P4a preliminares com odd | 8–5 · 0 · 2 (13) | 8–5 (13) | 8–5 (13) | 8–5 (13) |
| P4b preliminares (todos) | 24–13 · 0 · 11 (37) | 24–13 (37) | 24–13 (37) | 24–13 (37) |
| A1 abstenções oficiais | 157 | 163 | 164 | 164 |
| A2 abstenções (todas) | 259 | 275 | 278 | 279 |

P5 = P3 inteiro: todas as 64 linhas oficiais decididas com odd têm `probability1` numérico. Os 13 preliminares não têm probabilidade e ficam fora de qualquer métrica de calibração.

## Detalhamento de P3 agora (Q4)

**Por base:**

| Base | V–D | Pendentes | Anuladas |
|---|---|---|---|
| model (Elo) | 19–7 | 0 | 5 |
| ml | 11–13 | 3 | 3 |
| consensus | 5–3 | 1 | 1 |
| ensemble | 1–2 | 0 | 0 |
| moderate | 1–2 | 0 | 0 |

**Por política (`policyVersion`):**

| Política | V–D |
|---|---|
| p0 | 9–10 |
| p3 | 1–0 |
| p6 | 2–1 |
| p7 | 4–0 |
| p8 | 11–7 |
| p9 | 4–4 |
| p10 | 6–5 (+3 pendentes) |

**Por revisão do ML (base ml):**

| Revisão | V–D |
|---|---|
| sem rev | 2–3 |
| r3 | 7–6 |
| r4 | 1–2 |
| r5 | 1–2 (+3 pendentes) |

**Por formato:** BO3 35–17 e BO1 2–10.

P4a (preliminares) por formato: BO3 8–3 e BO1 0–2.

## Métricas (só em P5; Q5–Q7)

| | Medição (18:00Z, n = 60) | Agora (n = 64) |
|---|---|---|
| Acerto | 36/60 = 60,0% | 37/64 = 57,8% |
| Brier do modelo / do preço de referência gravado¹ | 0,2398 / 0,1935 | 0,2450 / 0,2011 |
| Log loss do modelo / do preço de referência¹ | 0,6763 / 0,5611 | 0,6863 / 0,5778 |
| Δ Brier (modelo − referência), IC95 | +0,015 a +0,079 | +0,013 a +0,075 |
| **ROI simulado²**, aposta fixa na odd gravada | **−16,1%** (IC95 −34,3% a +1,9%) | **−18,8%** (IC95 −36,6% a −1,3%) |
| CLV contra o fechamento R47³ | −5,2% (EP 2,0%; n = 49) | −5,0% (EP 1,8%; n = 53) |
| Movimento de linha do painel⁴ | −2,05% (EP 1,47%; 25/50 a favor) | −1,86% (EP 1,37%; 26/54 a favor) |
| Brier modelo / fechamento R47³ | 0,232 / 0,183 (n = 49) | 0,239 / 0,192 (n = 53) |

¹ 1/odd do lado escolhido no registro. É o preço com margem, porque só há um lado; **não é o fechamento**.
² Simulado: não é execução real. Os IC vêm de bootstrap determinístico (B = 20 000, sorteio por `hashtext`, reproduzível em SQL).
³ Odd gravada × preço justo de fechamento − 1. O fechamento é o último tick negociável até 30 min antes do início, com spread ≤ 0,10 nos dois lados e sem margem; a reserva é o snapshot T-30. É a regra de `engine/market-close.ts`, reconstruída em SQL.
⁴ `pickClvFromTicks`: preço médio do lado escolhido no último tick antes do início ÷ preço médio no primeiro tick a partir do registro − 1. Mede o mercado depois do palpite, **não o preço pago**.

**Por grupo, agora:**

| Grupo | n | Vitórias | ROI simulado | Brier modelo / referência |
|---|---|---|---|---|
| Base model (Elo) | 26 | 19 | −5,2% | 0,175 / 0,127 |
| Base ml | 24 | 11 | −31,5% | 0,302 / 0,250 |
| Base consensus | 8 | 5 | −10,0% | — |
| Base ensemble | 3 | 1 | −35,9% | — |
| Base moderate | 3 | 1 | −40,5% | — |
| p0 | 19 | 9 | −35,3% | — |
| p3–p7 | 8 | 7 | +18,7% | — |
| p8–p10 | 37 | 21 | −18,4% | 0,257 / 0,217 |

Amostras pequenas: nenhum grupo tem IC próprio que permita conclusão.

## Correções do que relatei antes (o banco não mudou; mudaram os rótulos)

1. **"Placar público 36–24" (relatório das ~17h).** Era **P3**, oficiais `recorded_model` com odd, no estado de 17:15:04Z a 18:30:01Z. O público (P1) valia 44–29 nessa hora, porque inclui os 13 preliminares (8–5).
2. **"117–64 (64,6%)" e "p0 73–43, p3–p7 24–8, p8–p10 20–13".** São **P2**, oficiais com ou sem odd, na mesma janela. Somam 117–64.
3. **"Brier 0,240 do modelo contra 0,193 do mercado".** O 0,193 é o **preço de referência gravado** (com margem), não o fechamento. Contra o fechamento R47 (n = 49) a comparação é 0,232 contra 0,183.
4. **"CLV −2,0%".** Era o **movimento de linha do painel**. Contra o fechamento R47, o CLV é **−5,2%** (n = 49, EP 2,0%).
5. **"ROI −16,1% (IC95 −34% a +1,6%)".** É P5 às 18:00Z, simulado. Pelo bootstrap determinístico o IC vai de −34,3% a +1,9%; agora é −18,8% (IC95 −36,6% a −1,3%).
6. **ML "antes do corte 21/34; depois 8/18".** O texto do PR #221 dizia "com odd", e está errado para o "antes":
   - 21–13 mistura 3–3 com odd e 18–10 sem odd (anteriores à p8).
   - Só com odd: antes **3–3**, depois **8–10**.
   - O "depois" (8–10) vale com ou sem filtro: depois de 11/11 todo palpite tem odd.
7. **"Elo 9–1 desde o corte".** É a base `model`, com odd, gravada desde 11/11 11:00Z.
8. **"39–27 de 13/11".** É **P1** (landing), na janela de 13/11 23:48:00Z a 14/11 10:45:04Z.

O placar público continua definido como em R24 (P1). Esta nota só nomeia as populações. Nenhum total foi ajustado.
