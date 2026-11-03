# Handoff para Lovable — integridade e segurança

Estado: preparado pelo Codex, **não enviado ao Lovable**. Não há conector Lovable
disponível nesta execução. Branch: `codex/integrity-hardening-2026-11-03`, baseada
em `main` no commit `c22e281033f762e264996750af88782b9b2a2049`, com merge posterior
da nova `main` em `774c4e7eeea3f75dac03d9f71ecb24a4634b901b`.

## O que integrar

- Webhooks Firecrawl/FACEIT: limitar bytes durante a leitura, incluindo corpos
  sem Content-Length ou com caracteres multibyte. FACEIT autentica antes de
  consumir a cota de entregas.
- Liquidação: adiamento sem nova data permanece pendente; a identidade original
  de ambas as equipes é obrigatória. Troca do adversário anula o palpite, sem
  reescrever a previsão. Inversão dos slots das mesmas equipes preserva o time
  escolhido. Um snapshot ausente não pode ser reconstruído com dados atuais.
- Placares: BO1/BO3/BO5 conhecidos exigem placar final possível. A mesma regra
  protege treinamento, histórico verificado, catálogo e conclusão visual.
  Resultados legados sem formato preservam a regra de inteiros não negativos
  e decisivos; não inventar seu formato.
- Monitoramento: falha parcial na liquidação aparece como `partial` no log e
  na resposta do runner compartilhado. A Action sinaliza falha mesmo se o HTTP
  for 200. No agendamento gerenciado com `waitUntil`, a resposta continua sendo
  `accepted`/202 e o resultado final fica no log da execução.
- Paginação: percorrer pendências por timestamp/ID e ler todos os candidatos
  oficiais da janela do catálogo antes de decidir. Registros antigos inválidos
  não podem bloquear novos palpites; duplicatas em páginas diferentes continuam
  ambíguas. Medir a duração com backlog real em staging, preservando a repetição
  idempotente em caso de timeout.

Arquivos principais: `src/lib/engine/settlement.ts`, `series.ts`, `elo.ts`,
`pregame-history.ts`; `src/lib/{settlement,bot-winrate,pregame-opinions}.server.ts`;
`src/lib/bot-catalog-ledger.server.ts`; `src/lib/match-status.ts`;
`src/lib/webhook-body.ts`; duas rotas de webhook e `.github/workflows/cs2-sync.yml`.
Após incorporar a refatoração da nova `main`, a correção do cron fica em
`src/lib/scheduled-sync.server.ts`. Os endpoints OIDC e gerenciado continuam
delegando à mesma rotina, preservando autenticação e `waitUntil`.
Também inclui `src/lib/pending-ledger-pages.ts` e testes com atualização das
pendências durante a leitura.

## Revisão e validação de produto

1. Revisar o diff da branch contra `main`; não sobrescrever trabalho novo do
   Lovable. Integrar pelo fluxo normal de revisão, preservando o histórico.
2. Repetir build, TypeScript e testes conforme o relatório de continuidade.
3. Em ambiente de teste, com usuários de teste autenticados e administrador,
   verificar Painel, Bot WinRate, Histórico, ficha e Administração, em desktop
   e mobile. Confirmar que um palpite pendente não muda durante adiamento sem
   data e que uma falha de liquidação não recebe indicador de sucesso.
4. Não criar partidas competitivas fictícias no banco compartilhado. Os testes
   automatizados usam fixtures locais e mocks, sem gravações de produção.
5. Não executar cron de produção só para validar o shell. Os testes executam
   o shell real da Action com curl substituído por um executável local de teste.
6. Não executar migrações, regravar resultados já liquidados ou promover modelos.
   Esta entrega não contém migração. Se já houve liquidação incorreta, levantar
   os IDs afetados por consulta somente leitura e decidir a remediação auditável
   separadamente, preservando a imutabilidade.
7. Publicar pelo Lovable somente após revisão/CI e repetir as verificações de
   produto. Registrar URL, commit e evidência da publicação.

## Reversão

Reverter os commits da entrega pelo fluxo normal de PR, sem force push. As
mudanças não alteram esquema, parâmetros treinados ou previsões registradas.
Uma reversão do código não desfaz liquidações feitas após a publicação; por
isso validar em ambiente de teste antes da integração em produção.

Não atualizar `release-notes.json` como “Publicado” sem comprovar a publicação.
