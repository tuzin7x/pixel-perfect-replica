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

## Resultado
(preenchido depois da execução; o teste é lido uma única vez)
