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

## Validação pesada (walk-forward), só no runner próprio

`python -m cs2ml.cli walkforward <dataset.json> <out.json>` (módulo `cs2ml/walkforward.py`): a primeira metade do histórico pontuado só treina; a segunda é cortada em blocos seguidos e cada bloco é previsto por modelos que só viram o que veio antes (menos as últimas 24 h). Dentro de cada treino o procedimento é o de produção (hiperparâmetros num corte interno no tempo, calibrador fora da dobra). Sai a diferença de log loss de cada família contra o Elo, com IC por bootstrap pareado e limite corrigido para as 4 famílias.

É retrospectivo e lido uma vez: não registra versão, não promove, não muda palpite. No GitHub: Actions > CS2 Intelligence ML > Run workflow, `job = walkforward` (roda só no runner próprio, com prioridade baixa; `folds` e `trials` aumentam o peso). O relatório fica como artefato `walkforward-<run>` e o resumo sai no log.

## Busca pesada de features (`search`), só no runner próprio

`python -m cs2ml.cli search <dataset.json> <out.json>` com `SEARCH_STATE_DIR` (módulos `cs2ml/features_v3.py` e `cs2ml/search.py`). Procura informação nova nos resultados que já temos: 18 variantes de Elo e cerca de 60 colunas candidatas em famílias (janelas de forma, forma ponderada no tempo, força dos adversários, margem, sequência, atividade, formato, nível do torneio, incerteza, confronto direto, mapas, elenco).

- **Sem vazamento:** as colunas novas usam o mesmo embargo de 24 h das atuais (testes de resultado próprio, embargo e futuro); toda nota é um walk-forward em janela crescente; os últimos 15% do histórico ficam trancados e são lidos uma vez, no FINAL; as odds só são juntadas no FINAL.
- **Busca adaptativa:** base v1 → uma variante de Elo → grupos (seleção para frente) → poda → colunas isoladas → hiperparâmetros → combinação. Um passo só é aceito se melhora o log loss em pelo menos 0,0003.
- **Recursos:** orçamento TOTAL de 8 h entre todos os blocos; cada bloco para sozinho em ~105 min (limite de segurança de 3 h); o estado é regravado depois de CADA experimento e um bloco retomado não repete o que já terminou; carga, memória, GPU e temperatura (o que o runner expuser) vão para o relatório.
- **Decisão pré-registrada:** candidato passa se for melhor que a melhor família atual na parte trancada, com o limite superior corrigido abaixo de zero. ROI e comparação com o preço do mercado são reportados com IC e número de apostas; ROI nunca escolhe modelo.
- **Produção:** nada é registrado, promovido ou previsto. Sai um relatório.

No GitHub: Actions > CS2 Intelligence ML > Run workflow, `job = search`. O próximo bloco é disparado sozinho; se um bloco morrer, o próximo job do ML no runner retoma a busca.

