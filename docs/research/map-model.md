# Estudo: modelo por mapa (map-v1)

**Pergunta:** calcular a série a partir de força por mapa + veto aproximado
erra menos que um Elo por série?

**Dados:** resultados por mapa da Liquipedia (tiers S/A/B), 2.122 séries com
vencedor definido. Exportação compacta (ids numéricos), mesma base para os dois
modelos. Script: `scripts/research/map-model-study.ts`.

**Método (walk-forward):** cada série é prevista só com mapas anteriores ao seu
primeiro mapa; depois os dois modelos aprendem com ela.
- `map-v1` (`src/lib/engine/map-model.ts`), parâmetros declarados antes do
  teste (`MAP_MODEL_PARAMS`: K=20, K por mapa=16, encolhimento 8 mapas, pool
  pelos últimos 120 dias com suavização 1). Série por combinatória exata.
- Linha de base: Elo por série, K=24, nos mesmos dados.
- Cronológico 60/20/20; sem ajuste de parâmetros; teste lido uma vez.
  IC95 por bootstrap pareado (2.000 reamostragens) da diferença de log loss.

## Resultados

| Recorte | n | Log loss map-v1 | Log loss Elo | Diferença | IC95 | Acerto map-v1 | Acerto Elo |
|---|---|---|---|---|---|---|---|
| Validação | 424 | 0,6646 | 0,6695 | −0,0048 | [−0,0156; +0,0009] | 56,6% | 57,8% |
| **Teste** | **425** | **0,6681** | **0,6789** | **−0,0108** | **[−0,0201; −0,0018]** | **55,8%** | **52,7%** |
| Teste, times com ≥5 séries | 269 | 0,6579 | 0,6721 | −0,0142 | [−0,0315; +0,0041] | 57,2% | 53,2% |
| Teste BO3 | 358 | 0,6646 | 0,6756 | −0,0110 | [−0,0229; +0,0033] | 55,6% | 52,5% |

## Conclusão
O modelo por mapa errou menos que o Elo por série no teste, com IC95 da
diferença inteiramente abaixo de zero; na validação a direção é a mesma, mas o
IC95 encosta em zero. É evidência retrospectiva favorável, não prova: a linha de
base aqui é um Elo só com dados da Liquipedia (não o Elo de produção, que usa o
histórico completo da PandaScore) e a cobertura dos times de tier S ainda está
sendo corrigida.

**Próximo passo (feito):** `map-v1` entrou como challenger em modo sombra
(`shadow_forecasts`, versão `map-v1/k20-km16-s8`), gravando previsões de T-24h
com embargo de 24h e só quando os dois times têm ≥6 mapas nos últimos 120 dias.
Promoção só por resultado prospectivo (n ≥ 150, IC95 < 0 contra o champion).
