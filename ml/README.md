# 7x Intelligence · plataforma de ML

Treino contínuo, validação cronológica e campeão × desafiante, rodando grátis no
GitHub Actions (`.github/workflows/cs2-ml.yml`) com o Supabase como banco central.

## Fluxo
1. **dataset**: o workflow pede ao app (`POST /api/cron/ml`, autenticado por token OIDC
   do GitHub, sem segredo guardado) o histórico encerrado, as próximas partidas (26 h),
   o arquivo do ranking Valve, as versões ativas e as previsões já liquidadas. Sem odds.
2. **train** (diário): `cs2ml.pipeline.train`
   - atributos walk-forward com embargo de 24 h (`features.py`): Elo K=24, Elo por tier,
     amostra, atividade em 90 dias, forma (10), H2H aplicado, descanso, rank VRS da época,
     tier do evento e formato;
   - corte cronológico 60/20/20 a partir de 2024-08-07: treino / validação (hiperparâmetros
     via Optuna e calibração Platt) / teste lido uma vez;
   - famílias: `logreg`, `lgbm` (o `elo` é a referência). Linhas simetrizadas (lados trocados)
     e previsões com média das duas orientações.
   - registra como **desafiante** só quem não é pior que o Elo no teste retrospectivo.
3. **predict** (a cada 3 h): cada versão ativa é reajustada com todo o histórico disponível
   (calibrador cruzado nos últimos 20%) e grava a previsão de cada jogo das próximas 26 h em
   `shadow_forecasts` (append-only; o gatilho recusa linhas após o início).
4. **evaluate**: compara cada versão com o Elo registrado **nas mesmas partidas, em previsões
   prospectivas liquidadas**. Só a **família** promove (desde 2026-11-09, rodada 2 do Quant;
   a versão isolada só é relatada): primeira previsão por jogo, só versões da revisão atual
   (`params.rev == PIPELINE_REV`, os checkpoints recomeçam a cada revisão), decisão só nos
   checkpoints 150/300/450 com o limite unilateral corrigido (alfa 0,025/12, 20 000 reamostras)
   abaixo de zero, e só enquanto não há campeão (nunca troca campeão por campeão sozinho);
   aposenta (rollback) um campeão significativamente pior (n ≥ 100, IC95 inferior > 0).

O teste retrospectivo nunca promove modelo. Os palpites do bot continuam vindo do Elo
registrado até um campeão de ML ser ligado ao bot com essa prova prospectiva.

## Rodar localmente
```bash
pip install -r ml/requirements.txt
cd ml && python -m pytest -q tests
python -m cs2ml.cli train dataset.json train.json <sha>
```
