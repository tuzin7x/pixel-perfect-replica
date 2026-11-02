# Atualização automática de CS2

Esta integração **não está ativa até terminar a configuração** abaixo.

## O que está implementado

- O navegador consulta o banco a cada **30 segundos** enquanto a aba está aberta.
- GitHub Actions agenda **15 minutos** para atualizar agenda + partidas em andamento + últimos resultados.
- GitHub Actions agenda **5 minutos** para revisar partidas em andamento e resultados recentes.
- O endpoint de backend `POST /api/cron/pandascore?mode=full|live` autentica por segredo, registra logs e rejeita sincronizações sobrepostas.
- Não há feed de eventos, kills ou rounds em tempo real: isso requer planos Live PandaScore e outra implementação.

## Habilitação pelo proprietário

1. Garanta que a licença PandaScore autoriza o uso real da aplicação. O código atual também verifica `PANDASCORE_BETTING_LICENSE_APPROVED=true`.
2. No Lovable > Settings > Secrets, mantenha uma chave PandaScore válida somente no servidor como `PANDASCORE_API_KEY`.
3. Gere uma senha aleatória longa, **mínimo 32 bytes**, num gerenciador de senhas. Salve-a no Lovable em **Settings > Secrets** com nome `CS2_CRON_SECRET`.
4. No GitHub, repositório `tuzin7x/pixel-perfect-replica` > Settings > Secrets and variables > Actions:
   - Repository **secret**: `CS2_CRON_SECRET`, exatamente o mesmo valor do Lovable.
   - Repository **variable**: `CS2_SYNC_BASE_URL`, endereço **publicado e acessível externamente** do aplicativo, por exemplo `https://seu-app.lovable.app`. Não coloque `/api/cron/pandascore` no final.
5. Publique o site pelo botão **Publish** do Lovable, se ainda não publicou. O endpoint de cron exige endereço público acessível por HTTPS; páginas internas do dashboard continuam protegidas por login.
6. No GitHub > Actions > **CS2 PandaScore sync** > **Run workflow**, escolha `full` para testar.
7. No site, visite Administração > Histórico de sincronizações e verifique `scheduled_full`, status `success` e contagens importadas.

A GitHub Actions é programada, mas não garante disparo exatamente no minuto indicado: pode atrasar. Confira também consumo de minutos do GitHub e cotas de chamadas da PandaScore.

## Segurança

- Nunca grave `PANDASCORE_API_KEY` ou `CS2_CRON_SECRET` no repositório.
- Use URL **HTTPS** no valor de `CS2_SYNC_BASE_URL`.
- Se uma chave já foi exposta num print ou conversa, revogue-a e gere outra.
- Não crie sincronização automática antes de confirmar a licença PandaScore adequada à finalidade real do produto.

## Como conferir se está funcionando

1. GitHub Actions deve indicar execução bem-sucedida.
2. `data_sync_logs` deve conter `scheduled_full` ou `scheduled_live` com `status=success`.
3. `data_sources.pandascore.last_sync_at` deve avançar no tempo.
4. A página Painel deve atualizar automaticamente quando a consulta ao banco encontrar dados mais recentes.
