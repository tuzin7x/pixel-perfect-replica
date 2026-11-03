# CS2-ORCH 12: verificação operacional prospectiva

Data: 2026-11-03. Relatório de auditoria somente leitura; não é confirmação de deploy.

## Evidência observada

- shadow_forecasts: 32 linhas champion (elo-series-v1/k24) e 32 challenger (v5-shadow-2026-11-03/hl30-l30).
- Todos os 64 registros têm created_at anterior a scheduled_at.
- Os 64 outcomes estavam pending e settled_at ausente no momento da consulta.
- Nenhuma previsão pending tinha scheduled_at anterior a now() - interval '3 hours'.
- Estes números NÃO provam coleta contínua nem liquidação futura; contadores shadowRecorded/shadowSettled zerados em uma execução isolada também não provam falha.

## Consultas read-only de acompanhamento

```sql
SELECT model_version, model_role, outcome, count(*) AS n,
       count(*) FILTER (WHERE created_at >= scheduled_at) AS recorded_too_late,
       min(created_at) AS first_recorded_at,
       max(created_at) AS last_recorded_at
FROM public.shadow_forecasts
GROUP BY 1,2,3
ORDER BY 1,2,3;
```

```sql
SELECT model_version, model_role,
       count(*) FILTER (WHERE outcome = 'pending' AND scheduled_at < now() - interval '3 hours') AS aged_pending,
       count(*) FILTER (WHERE settled_at IS NOT NULL) AS settled,
       count(*) FILTER (WHERE data_cutoff_at > created_at) AS cutoff_after_record
FROM public.shadow_forecasts
GROUP BY 1,2;
```

```sql
SELECT job_type, status, count(*) AS runs, max(started_at) AS latest
FROM public.data_sync_logs
WHERE started_at >= now() - interval '2 hours'
GROUP BY job_type, status
ORDER BY job_type, status;
```

## Critérios para conclusão

1. Observar novas partidas com previsões de ambos os modelos registradas automaticamente antes do início, sem backfill retroativo.
2. Confirmar partidas finalizadas e sua liquidação automática com vencedor oficial, void apropriado e timestamps consistentes; investigar apenas pendências efetivamente elegíveis.
3. Comparar contadores por execução com alterações reais no banco, sem interpretar zero como falha automática.
4. Verificar GitHub Actions do SHA em HEAD, segurança RLS, autorização não-admin, licença de odds e smoke test desktop/mobile antes de publicar.
5. Manter Elo K24 champion e V5 challenger até amostra prospectiva suficiente com métricas por BO1/BO3/BO5.

## Limitações

Sem credenciais de navegador autenticado para teste de membro comum. Alertas RLS e licença comercial de odds seguem pendentes de avaliação. Nenhuma publicação autorizada por este relatório.
