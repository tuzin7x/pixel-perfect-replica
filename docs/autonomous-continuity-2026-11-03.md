# Continuidade de engenharia — 03/11/2026

Responsável: Codex (agente principal), com agentes de revisão de segurança e
integridade. Repositório: `tuzin7x/pixel-perfect-replica`.

Branch: `codex/integrity-hardening-2026-11-03`. Base verificada contra `main`:
`c22e281033f762e264996750af88782b9b2a2049`. O checkout começou limpo. Antes de
concluir, a `main` avançou para `774c4e7eeea3f75dac03d9f71ecb24a4634b901b`.
Esse estado foi incorporado por merge na branch de revisão, sem reescrever os
commits publicados nem alterar a branch principal.

## Mandato e limites

Prioridade solicitada: segurança → CI → resultados → registro/liquidação →
WinRate → evidências → FACEIT/elencos → pós-jogo → modelos → interface.
Avançar em correções reversíveis e testadas, com branches/PRs próprios. Ler
`AGENTS.md` e este relatório ao retomar. Usar o checkout isolado existente; não
criar worktrees. Em novas execuções, manter revisões paralelas somente de leitura
ou checkouts/branches exclusivos; serializar a escrita no checkout compartilhado.

Continuam exigindo decisão específica: custos novos, licenças restritas,
operações destrutivas e mudanças sensíveis em produção. Nunca inventar dados,
palpites retroativos, odds, métricas ou mensagens de integração com outro agente.

## Diagnóstico e mudanças desta execução

| Problema confirmado | Causa | Correção |
| --- | --- | --- |
| Corpo de webhook sem limite efetivo de memória | `request.text()` antes do limite; comprimento de string em vez de bytes | Leitura em stream com limite UTF-8, cancelamento e erros sanitizados |
| Terceiro sem token consome cota FACEIT | Limitador global antes da autenticação | Autenticar antes de consumir a cota |
| Adiamento sem data anula palpite definitivamente | Comparação com `scheduled_at:null` antes do tratamento de adiamento | Manter pendente até confirmação de horário/resultado |
| Troca do adversário pode gerar acerto/erro de outro confronto | Verificação apenas do time escolhido | Exigir dupla original dos registros/snapshot |
| Placar parcial/impossível alimenta modelo ou liquidação | Inteiros diferentes aceitos sem validar formato | Validação compartilhada de finais BO1/BO3/BO5 |
| Partida some do Painel com placar impossível | Um único lado acima da meta era suficiente | Exigir ambos os placares e combinação final possível |
| Action verde com liquidação incompleta | `issues` ignorados, exceção descartada e HTTP `success` fixo | Log/resposta `partial` e verificação semântica no shell |
| Pendências antigas bloqueiam a liquidação das posteriores | Apenas o primeiro lote de 180/250/300 linhas era consultado | Cursor composto por timestamp e ID, com corte fixo por execução |
| Resultado antigo ou duplicata some da pesquisa do catálogo | Apenas os 1.600 resultados mais recentes eram considerados | Ler todas as páginas da janela relevante antes de decidir, preservando ambiguidades |

Os testes de regressão de Elo, catálogo e status falharam antes da correção e
passaram depois. Um gerador de testes antigo marcava BO1 com 2–0; foi corrigido
para 1–0, preservando os testes de isolamento temporal e asserções do challenger.

## Validação e integração

Validação final após integrar a nova `main`: **74 suítes, 470 testes passaram**, sem falhas ou testes
ignorados reportados pelo runner. Build de produção, TypeScript, sintaxe do
extrator Awpy e `git diff --check` passaram. Smoke HTTP local: home e login 200,
com texto esperado; cron sem autenticação 401. Fluxos autenticados/admin e
integrações com banco real não foram exercitados.

Paginação: regressões com 650 registros por ledger e 320 pendências antigas
inválidas, empates de timestamp com microssegundos, remoção de `pending` durante
a leitura, corte fixo, limites menores impostos pelo servidor, falha em página
posterior e repetição idempotente. Catálogo: 1.705 candidatos, duplicata em outra
página e mais de 180 pendências antigas. Os mocks não substituem validação do
PostgREST real. Medir duração com o backlog real em staging: o trabalho cresce
com as pendências anteriores ao corte; timeout deve continuar seguro para repetir.

Commits de código:

- `ee376f0`: limites de leitura dos webhooks e proteção da cota FACEIT.
- `c743159`: erros parciais do cron e validação semântica na Action.
- `5dc1923`: identidade, placares e paginação da liquidação.

A nova `main` extraiu o cron para `runScheduledSync` e adicionou o endpoint de
agendamento gerenciado Lovable. O único conflito ficou na rota antiga; a
resolução preservou a rota fina da nova `main` e transferiu a correção de
`partial` para `src/lib/scheduled-sync.server.ts`, compartilhado pelos dois
endpoints. Preservados autenticação gerenciada, `waitUntil`, novas correções de
cards/histórico e novo `AGENTS.md`. Testes cobrem ambos os endpoints, autenticação
antes da leitura do corpo, modos históricos OIDC, JSON inválido e resposta 202
do caminho em background seguida do registro `partial` no banco simulado.

O primeiro push foi confirmado no GitHub em `b662972`; o merge de compatibilidade
e este relatório atualizado fazem parte da atualização seguinte da mesma branch.

O relatório, o handoff e o [corpo do PR preparado](pr-integrity-hardening.md)
ficam em commit de documentação separado. A API bloqueada impediu a abertura do
PR; a comparação está em
`https://github.com/tuzin7x/pixel-perfect-replica/compare/main...codex/integrity-hardening-2026-11-03`.
Não houve merge em `main`. A nova execução de Actions ainda não foi confirmada.

Nenhuma gravação em banco real, coleta de provedor, migração, alteração de pesos,
promoção de modelo ou publicação do aplicativo foi executada. Não há evidência de melhoria
percentual de previsão; o ganho demonstrado é proteção da integridade dos dados
e visibilidade de falhas. A meta de 15% continua não comprovada.

Comandos em `/workspace/pixel-perfect-replica`:

```bash
export PATH="/workspace/.onboarding-tools/node_modules/.bin:$PATH"
bun run build
node_modules/.bin/tsc --noEmit --noPropertyAccessFromIndexSignature false
bun run test
git diff --check
```

## Acessos e dependências externas

- Leitura Git HTTPS funcionou e confirmou a base. A API GitHub falhou antes de
  chegar ao destino: `CONNECT tunnel failed, response 403` para `api.github.com`.
  Não é evidência de token ausente. Runs, logs de Actions e alertas remotos não
  foram lidos; não afirmar que todos os erros remotos foram investigados.
- Foram acrescentados ao **rascunho** da configuração os domínios
  `api.github.com` e `screenshot-to-story-504.lovable.app`. Salvar o rascunho não
  aplica nem publica essa política no runtime. Revisar/salvar em configurações
  e publicar o ambiente; depois repetir a operação que falhou e conferir as
  permissões efetivas da API antes de solicitar outra credencial.
- Sem conector Lovable nesta execução. Alertas, estado atual do editor e testes
  visuais autenticados/admin não foram verificados de forma independente.
  [Handoff preparado](lovable-handoff-integrity-2026-11-03.md), não enviado.
- Os valores existentes no `.env` ignorado foram preservados. Não copiar
  credenciais para commits ou relatórios. Nenhuma credencial adicional foi pedida.
- Não há ferramenta de agendamento autônomo de tarefas Codex disponível. As
  Actions e o novo endpoint de agendamento gerenciado agendam
  sincronização/modelos, não esta manutenção de código. O código do endpoint
  gerenciado veio da nova `main`; seu agendamento real não foi criado nem
  inspecionado por esta execução. Nenhum ciclo autônomo de manutenção de código
  foi iniciado.

## Próximas etapas

1. Após liberar a API GitHub, consultar runs reais, logs de falhas, PRs abertos
   e alertas; separar erros anteriores dos introduzidos pela entrega.
2. Revisar a integração da branch com o trabalho atual do Lovable e validar
   fluxos de usuário/admin em ambiente de teste antes de publicar.
   Seguir também `docs/roadmap-2026-11-03.md`, incorporado da nova `main`, para
   monitoramento administrativo e análise pós-jogo dos `pregame_opinions`.
3. Auditar, somente por leitura, registros que possam ter sido anulados ou
   liquidados incorretamente antes desta correção. Não reescrever histórico.
4. Avaliar cobertura de evidências e modelos usando dados reais autorizados.
   Preservar o embargo temporal e um período prospectivo ainda não utilizado;
   o estudo V3 documentado foi no-go. Não reutilizar seu holdout como teste novo.
