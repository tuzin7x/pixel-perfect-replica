# Pré-registro — hipótese Contextual/Critical/Final (`contextual-critic-v1`)

Escrito em 2026-11-14 (~12h UTC), antes de qualquer execução do estudo com dados reais. Reauditoria, item 20.

## Hipótese
Uma correção aprendida e regularizada sobre a probabilidade congelada do Elo campeão (`elo-series-v1/k24`,
gêmeo exato em Python `champion_elo`) reduz o log loss fora da amostra, sem piorar a calibração. A correção
usa só fatos datados antes do início, com o mesmo embargo de 24 h das features:

- **contexto** (diferença A − B): forma, carga recente, descanso, ranking Valve, taxa de vitória por mapa,
  vantagem no pool de mapas;
- **crítico** (para os DOIS lados): amostra recente fina e troca de elenco encolhem a base para 50 %
  (logit da base × dúvida simétrica), mais a assimetria de troca de elenco B − A;
- **final**: `logit p = logit(base) + w·z`, entradas antissimétricas, **sem intercepto**, penalidade L2 e
  correção limitada a ±1,0 logit. Logo `P(B,A) = 1 − P(A,B)` e contexto neutro não mexe na base. O crítico não
  favorece o azarão por construção (o sinal de cada peso vem dos dados). Nada de "menos 15 %" manual.

Código: `ml/cs2ml/contextual.py`; testes: `ml/tests/test_contextual.py`.

## Método (fixo)
- Dados: partidas finalizadas e pontuadas do dataset do ML (o mesmo do treino diário), ordem cronológica.
- Divisão 60/20/20 com purga de 24 h antes da validação e antes do teste.
- Variantes: `base` (sem correção), `context`, `critic`, `both`.
- λ escolhido na validação, na grade {0,3; 1; 3; 10; 30; 100}. Depois o modelo é reajustado em treino + validação.
- **Teste lido UMA vez**: log loss, Brier e ECE (10 faixas). Δ log loss contra a base nos mesmos jogos, com
  bootstrap pareado (B = 20 000, semente 20261114).

## Regra de decisão (pré-registrada)
Uma variante **passa** se, no teste:
1. o limite superior unilateral corrigido do Δ log loss (α = 0,025/3, três variantes contra a base) for < 0; e
2. o ECE não piorar mais que 0,01 em relação à base.

Se passar: a variante vira **sombra gravada** (nome fixo `contextual-critic-v1/<variante>-l<λ>`, gravação só como
pesquisa e nunca palpite, gate ou voto; promoção é decisão da dona). Se nenhuma passar: **resultado negativo**,
registrado aqui e no diário, e nada é gravado.

## Fora do escopo
Valor de aposta é uma trilha separada (preço executável, taxa, spread, tamanho e fechamento) e não é avaliado aqui.
Odds e mercado nunca entram no modelo (R04).

## Resultado (teste lido uma vez: 2026-11-14 ~12h10 UTC, run 43593448896, código 6c9b56c)
- Linhas: 39 880 (treino 23 928, validação 7 955, teste 7 952), purga de 24 h antes da validação e do teste; B = 20 000.
- **Base** (Elo campeão) no teste: log loss 0,6381, Brier 0,2238, ECE 0,0236.
- **context** (λ 0,3): log loss 0,6280, Δ −0,0101 (IC95 −0,0130 a −0,0073; limite unilateral corrigido −0,0066), ECE 0,0234 → **passa**.
- **critic** (λ 100): Δ −0,0005 (IC95 −0,0012 a +0,0001; limite corrigido +0,0003), ECE 0,0217 → **não passa** (resultado negativo; não é gravado).
- **both** (λ 100): log loss 0,6276, Δ −0,0105 (IC95 −0,0132 a −0,0077; limite corrigido −0,0072), ECE 0,0255 (+0,0019 sobre a base, dentro de 0,01) → **passa**.
- **Decisão pela regra:** `contextual-critic-v1/context-l0.3` e `contextual-critic-v1/both-l100` viram sombra gravada (pesquisa; nunca palpite, gate ou voto).
- Pesos (treino + validação). context: mapa +0,61, ranking +0,34, carga recente +0,16, forma −0,12, descanso −0,05, pool +0,01. both: ranking +0,35, mapa +0,32, carga +0,17, pool +0,13, forma +0,07, descanso −0,04, encolhimento por amostra fina −0,16 e por troca de elenco −0,12 (negativo = puxa a base para 50 %), assimetria de elenco −0,16.

### Leitura honesta
- Quase todo o ganho vem do **contexto** (mapas e ranking Valve); o crítico sozinho não muda nada mensurável. Ou seja: os dados não confirmam o "70 % deveria cair" por si só; o que ajuda é informação que o Elo não tem.
- O ganho (−0,010 de log loss contra o Elo) é do mesmo tamanho do que as famílias de ML já têm contra o Elo em produção (−0,009 a −0,014, ainda sem significância prospectiva). Não é evidência de bater o mercado: no relatório diário de 14/11 todos os modelos ficam ≥ 0,06 piores que o fechamento da Polymarket.
- Diferenças entre este texto e o código executado, ambos no commit anterior à execução (PR #217, nada mudou depois do resultado): o modo `contextual` leu o histórico inteiro de mapas (`maps: "history"`, como o walk-forward), não o dataset do treino diário; e `matrix()` usa todas as partidas finalizadas, inclusive o aquecimento antes de 2024-08-07. Isso só muda o que o treino via; o teste (os 20 % finais, depois da purga) foi lido uma vez. Permitido pela R09 (backfill antigo = pesquisa).
- O λ caiu nas pontas da grade (0,3 e 100). A grade era fixa; nada foi rodado de novo.

### Sombra gravada (prospectiva)
- `contextual-live` no job de previsão, só no runner da dona (`RUNNER_ENVIRONMENT=self-hosted`, nunca minuto pago), grava pelo mesmo caminho `research_forecasts` (checagem de identidade e de embargo de 24 h, gatilho que recusa depois do início).
- A cada execução: pesos reajustados com λ fixo nas partidas iniciadas ≥ 24 h antes da gravação (a mesma regra de linhas do estudo), base = Elo campeão com o mesmo corte, contexto com o embargo; `data_cutoff_at` = gravação − 24 h. Usa o dataset da previsão (mapas dos últimos 200 dias, R09), então o peso de mapa é estimado em menos linhas que no estudo.
- **Emenda 1 (commit `0ab4d3a`, 2026-11-14 19:16:25Z, antes de qualquer leitura de resultado; o texto original dizia "~19h30"):** as linhas gravadas antes da publicação da correção do dataset usaram um histórico truncado, que guardava as 40 000 partidas finalizadas mais antigas e terminava em ~22/05/2026.
  - A leitura prospectiva conta só a **coorte pós-correção** da Emenda 2.
  - O estudo retrospectivo acima (run 43593448896) também leu o dataset truncado. Seu teste é um período anterior (até ~mai/2026) e continua válido como teste daquele período.
- **Emenda 2 (revisão da r6, 2026-11-14, antes de qualquer leitura de resultado): a coorte é definida pela proveniência, não pelo nome.** As duas variantes têm o mesmo nome antes e depois da correção.
  - **Regra:** uma linha entra só se `inputs.run.runId` ≥ **43631415070** e `created_at` ≥ **2026-11-14T19:18:38Z**.
    - 43631415070 é a 1ª execução do `cs2-ml.yml` criada depois da publicação. A última anterior, 43629837140, terminou às 19:03:55Z, e nenhuma outra existiu nesse intervalo.
    - O histórico é lido no início da execução; por isso a execução decide.
    - O deploy antigo ainda era servido às 19:18:15Z e o corrigido (`ac7da3d2`) já era às 19:18:38Z.
  - **Exclusões:** linhas sem `inputs.run` saem.
    - As anteriores continuam no banco e nunca são regravadas.
    - Os 32 jogos que só têm linha pré-correção (gravadas às 19:03:47Z de 14/11) nunca entram na leitura.
  - **Pareamento com o `elo-series-v1/k24`:** a 1ª linha por (variante, jogo), as duas liquidadas e o campeão orientado pelos ids dos times. A ordem é a do resultado conhecido, como `paired_rows` no Python.
  - **Ferramentas:** `src/lib/engine/post-fix-cohort.ts` (`postFixCohort`, `pairWithChampion`), consulta 2 de `scripts/research/coorte-pos-correcao.sql` e testes em `post-fix-cohort.test.ts` (fronteira de tempo e de execução, nome igual, mistura r5/r6).
- **Leitura prospectiva pré-registrada (antes de qualquer jogo gravado):** uma leitura aos 300 jogos liquidados pareados com o `elo-series-v1/k24`. Passa se o limite unilateral do Δ log loss com α = 0,025/2 (duas variantes) ficar abaixo de 0; o mercado entra só como comparação descritiva. Passar apenas PROPÕE uma família à dona. Antes disso aparece só no relatório diário (item 7), sem decisão.
