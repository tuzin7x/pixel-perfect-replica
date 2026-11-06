# Diagnóstico operacional: previsões versus palpites oficiais

Atualizado em 2026-11-06. Execute as consultas em modo somente leitura no banco de produção. Não use estes resultados para gerar palpites retroativos.

## Por que os números diferem?

`predictions` contém previsões estatísticas pré-jogo; `bot_picks` contém apenas seleções que passaram pelas regras de publicação. Não se deve interpretar toda previsão sem pick como falha. O código em `src/lib/bot-winrate.server.ts` exige modelo ativo, integridade temporal, `computePregameInsights`, `recordedPregameModel`, lado oficial coerente, histórico e holdout válidos, e sinal mínimo de 58% (`src/lib/engine/bot-winrate.ts`). Ausência de odds **não** impede um palpite estatístico, mas impede stake monetária não autorizada.

## Cobertura por formato (próximas 24 horas)

```sql
WITH future AS (
  SELECT id, format, scheduled_at
  FROM public.matches
  WHERE status = 'upcoming'
    AND scheduled_at > now() + interval '1 minute'
    AND scheduled_at < now() + interval '24 hours'
), coverage AS (
  SELECT f.id, f.format, f.scheduled_at,
    EXISTS (SELECT 1 FROM public.predictions p
            WHERE p.match_id = f.id AND p.is_pre_match = true
              AND p.created_at < f.scheduled_at) AS has_forecast,
    EXISTS (SELECT 1 FROM public.bot_picks b
            WHERE b.match_id = f.id AND b.created_at < f.scheduled_at) AS has_pick
  FROM future f
)
SELECT format, count(*) AS matches,
  count(*) FILTER (WHERE has_forecast) AS forecasted,
  count(*) FILTER (WHERE has_pick) AS official_picks,
  count(*) FILTER (WHERE has_forecast AND NOT has_pick) AS forecast_without_pick
FROM coverage GROUP BY format ORDER BY format;
```

## Integridade e liquidação

```sql
SELECT outcome, count(*) FROM public.bot_picks GROUP BY outcome ORDER BY outcome;

SELECT b.id, b.match_id, m.status, m.scheduled_at, b.created_at,
       b.outcome, b.settled_at
FROM public.bot_picks b JOIN public.matches m ON m.id=b.match_id
WHERE b.created_at >= m.scheduled_at
   OR (b.outcome='pending' AND m.status='finished')
ORDER BY b.created_at DESC LIMIT 100;

SELECT job_type, status, started_at, finished_at, error_message
FROM public.data_sync_logs
WHERE started_at > now()-interval '24 hours'
  AND (job_type ILIKE '%prediction%' OR job_type ILIKE '%settle%'
       OR job_type ILIKE '%full%')
ORDER BY started_at DESC LIMIT 40;
```

## Interpretação e próximo passo

Em 2026-11-06 aproximadamente 00:15 BRT, a consulta inicial retornou 5 BO1 com 5 forecasts e 0 picks, e 27 BO3 com 22 forecasts e 4 picks. **Não** é prova de bug: classifique cada partida por motivo de abstenção antes de mudar gates. Priorize investigar as cinco BO3 sem previsão e se o job de geração executou após a ingestão. Para as previsões sem pick, compare `model_versions.status`, `data_quality`, `inputs_snapshot` e a avaliação oficial. Nunca afrouxe requisitos de validação apenas para aumentar a cobertura.

Critérios de aceite: previsões pré-jogo comprovadas, motivos de abstenção observáveis, liquidação sem pendências antigas, testes e CI aprovados. Não declarar publicação atual sem conferir deployment SHA.
