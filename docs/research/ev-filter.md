# Item 1 (ev-filter): filtrar os palpites melhora o ROI com odd real?

**Data:** 2026-11-23 · **Autor:** Pesquisador semanal (Claude) · **Status:** concluído, sem vantagem.

## Hipótese e regra (registradas antes de ler o teste)
- **Pergunta:** algum dos três filtros melhora o ROI dos palpites registrados com odd real da Polymarket?
  - EV ≥ 0 (p × odd − 1 ≥ 0, com p do modelo gravado);
  - odd entre 1,60 e 2,20;
  - tier S/A/B (PandaScore s/a/b).
- **Divisão cronológica:** primeiros 60% dos palpites (decis 1–6 por `recorded_at`) para validação; últimos 40% (decis 7–10) para teste.
- **Escolha:** o filtro de maior ROI na validação é o único lido no teste, uma vez.
- **Métrica:** ROI com stake fixo de 1 unidade na odd registrada (`reference_odds`, preço no momento da decisão), mais o excesso de acerto sobre a probabilidade implícita (1/odd).
- **Critério de rejeição:** IC95 por bootstrap (4.000 reamostras, semente 0,23) do ROI no teste contendo 0 ou abaixo de 0.

## Dados
- **Fonte:** `pregame_opinions` com `picked_team_id` e `reference_odds > 1`, `outcome` won/lost.
- **Amostra:** n = 165, de 03/11 a 22/11/2026, só SELECT em produção.
- **Consultas:** reproduzidas no fim deste arquivo.

## Resultado
| Filtro | Parte | n | Acerto | Implícito (1/odd) | ROI |
|---|---|---|---|---|---|
| todos | validação | 101 | 58,4% | 64,4% | −12,5% |
| EV ≥ 0 | validação | 42 | 47,6% | 53,0% | −14,7% |
| **odd 1,60–2,20** | validação | 30 | 63,3% | 55,5% | **+16,7%** (escolhido) |
| tier S/A/B | validação | 19 | 63,2% | 54,8% | +16,6% |
| todos | teste | 64 | 53,1% | 58,2% | −8,0% |
| **odd 1,60–2,20** | **teste (lido uma vez)** | **26** | **42,3%** | **54,0%** | **−19,9%** |

- **ROI do filtro escolhido no teste:** IC95 de −55,7% a +15,3%.
- **Excesso de acerto sobre o preço no teste:** −11,7 pp, com IC95 de −30,9 a +7,3 pp.
- Os outros filtros aparecem no teste só como registro. EV ≥ 0 deu −15,7%; tier S/A/B deu +3,4% com n = 18. Não foram escolhidos e não contam como resultado.

## Conclusão
Sem vantagem. O filtro que parecia bom na validação (+16,7%) virou −19,9% no teste. É o padrão típico de escolher o melhor entre vários segmentos pequenos. Nenhum filtro entra.

## Incerteza e poder
Com o desvio do ROI por aposta perto de 0,9, medir ±10 pp com IC95 exige cerca de 310 palpites no segmento. Com 26, o teste só descartaria efeitos enormes. Fica registrado como "sem vantagem demonstrada", não como prova de que nenhum filtro funciona.

## O que pode estar errado
- **Preço:** é o do momento do registro, não o de fechamento; o CLV fica com o item 3.
- **Bot pausado (p14):** a amostra não cresce, então não haverá leitura prospectiva.
- **Comparações:** 3 filtros comparados na validação. O teste foi um só, então dispensa correção, mas a escolha já carrega o viés de seleção.

## Impacto no lucro
Nenhum: o bot está pausado e nenhuma regra muda.

## Consultas
Validação e teste por filtro: `ntile(10) over (order by recorded_at)`, decis ≤ 6 = validação. Bootstrap: `setseed(0.23)`, 4.000 × n sorteios com reposição (`generate_series`), `percentile_cont(0.025/0.975)`. O SQL completo está na entrada de 23/11 do diário.
