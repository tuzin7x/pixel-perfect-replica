# Sincronização automática de CS2

O agendamento usa GitHub Actions e autenticação **GitHub OIDC**. Nenhuma senha compartilhada precisa ser configurada no Lovable ou no GitHub. O endpoint verifica a assinatura JWT no JWKS do GitHub e confere o ID do repositório, o branch main, o caminho exato do workflow e uma audience exclusiva.

## Endereço atualmente configurado

`https://screenshot-to-story-504.lovable.app`

Se você trocar o domínio publicado no futuro, atualize `.github/workflows/cs2-sync.yml`.

## Rotinas

- Agenda, jogos correntes e resultados recentes a cada 15 minutos.
- Atualização de status de jogos ao vivo e resultados recentes a cada 5 minutos.
- O sistema registra execução em `data_sync_logs` (status `scheduled_full` ou `scheduled_live`).
- O navegador consulta o banco periodicamente enquanto aberto.
- A automação atual é de **PandaScore**. A CitoAPI continua restrita ao acesso autenticado e ao controle de cota específico; rounds e estatísticas da Cito não são atualizados pelo GitHub Actions.
- A execução pode se atrasar por fila da GitHub Actions, quota da PandaScore ou indisponibilidade da aplicação.

## Testar e verificar

1. Abra https://github.com/tuzin7x/pixel-perfect-replica/actions/workflows/cs2-sync.yml
2. Clique em `Run workflow`, selecione `full`, e acompanhe a conclusão. Não é necessário criar Secrets.
3. No CS2 Intelligence, abra Administração > Sincronização 24/7 e confira a última execução.
4. Consulte logs `scheduled_full` / `scheduled_live` com `status=success`.

## Segurança

- O backend aceita somente um JWT emitido por `https://token.actions.githubusercontent.com`, com assinatura válida e claims fixos para o workflow do repositório e branch `main`. Aceita também um segredo legado **se** `CS2_CRON_SECRET` for configurado posteriormente.
- Não registre tokens JWT em logs nem coloque API keys em commits.
- A rotina só coleta o que a PandaScore entrega por contrato. Não confunda o uso em teste com licença comercial ou de apostas.
- A opção `PANDASCORE_BETTING_LICENSE_APPROVED=true` no backend é apenas uma configuração técnica e não é, por si só, prova de licença concedida pela PandaScore.
- Alterações no deploy, falha no OIDC ou falta de credenciais PandaScore podem interromper a sincronização. Confira os logs do GitHub e do admin.
