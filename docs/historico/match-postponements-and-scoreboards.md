# Adiamentos e placar no painel

Os jogos não iniciados mostram VS em vez de 0:0, mesmo que a API ou o banco tragam resultados iniciais zerados. Um placar numérico só aparece após status live recentemente confirmado, ou finished.

## PandaScore
- status=postponed sem rescheduled e novo scheduled_at: nenhuma data confirmada. scheduled_at antigo é ignorado e salvo como NULL.
- status=not_started com rescheduled=true e scheduled_at diferente de original_scheduled_at: jogo marcado como postponed na interface, com novo scheduled_at oficial; não é tratado como iniciado.
- status=running: partida começou. Placar da série é exibido somente se vier da API, inclusive 0:0.
- status=finished: placar final, caso informado pela API.
- O cron /api/cron/pandascore?mode=full atualiza o calendário.
- A rotina live a cada ciclo também revisita até quatro jogos adiados e quatro jogos próximos do início por ID PandaScore, pois um jogo adiado pode deixar a lista /upcoming. Atualiza status, scheduled_at e limpa placares anteriores quando a partida ainda não começou.

## Interface
- Card do painel e central do jogo usam a mesma função matchSeriesScore.
- Partidas adiadas ficam numa seção própria, inclusive sem horário.
- Sem novo horário: ADIADA · Horário ainda não disponível.
- Com novo horário confirmado: ADIADA · Novo horário: [data/hora no fuso do usuário].
- Quando PandaScore confirma running, o jogo passa para AO VIVO, então o placar numérico aparece.

Referência de estados: https://developers.pandascore.co/docs/matches-lifecycle

Limites: o provedor pode atrasar ou omitir alterações. O site não deduz início nem data de adiamento pelo relógio; precisa do status e da data confirmados pela fonte. Os jobs agendados devem estar ativos para atualizar automaticamente.
