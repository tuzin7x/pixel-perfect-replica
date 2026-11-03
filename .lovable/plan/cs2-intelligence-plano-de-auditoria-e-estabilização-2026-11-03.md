# CS2 Intelligence — Plano de auditoria e estabilização

## O que já encontrei (verificado agora)

- **Verificação de código quebrada**: 523 erros de tipos.
  - 508 vêm de uma regra de escrita (acesso a campos com ponto em vez de colchetes). Não quebram o app, mas sujam o relatório e escondem erros reais. A automação do GitHub já desliga essa regra; o painel do Lovable não.
  - 15 são reais: o índice de páginas está desatualizado (ainda aponta para a página "Azarões", que foi apagada, e não conhece Bot WinRate, Odds CS2, Ranking, Updates, Partidas anteriores e rotas automáticas).
- **Testes**: 250 de 250 passam em 51 arquivos; 1 arquivo (navegação) não roda por causa do mesmo índice desatualizado.
- **Banco de dados**:
  - 1.864 partidas encerradas têm placar, mas não têm vencedor gravado. Isso afeta forma recente, Elo, treino do modelo e liquidação de palpites.
  - 20 partidas estão marcadas "ao vivo" sem atualização há mais de 3 horas.
  - Nenhum time ou ID externo duplicado.
  - Nenhum palpite do Bot (8) ou sinal de catálogo (72) foi gravado depois do início da partida.
  - Nenhuma previsão de partida encerrada ficou sem resolução.
- **Integrações**: PandaScore sincronizou há 20 min. Firecrawl conectado. FACEIT e GRID aguardam configuração; HLTV bloqueado (correto, sem licença). Os 5 erros das últimas 24 h foram cliques manuais sem chave ou licença, e não falhas da rotina automática.
- **Integração com assistentes de IA**: ficou pela metade no pedido anterior (falta a tela de aprovação e o retorno após login).

## Etapas, em ordem de prioridade

1. **Verificação de código limpa** (alta)
   - Regenerar o índice de páginas.
   - Alinhar a regra de escrita com a do GitHub, para que os 15 erros reais apareçam e sejam corrigidos.
   - Rodar de novo a verificação de tipos e os 52 arquivos de teste.
   - Crédito estimado: baixo (1–2 pedidos).
2. **Dados inconsistentes** (alta)
   - Descobrir por que o vencedor não é gravado quando a partida termina.
   - Corrigir a rotina de sincronização.
   - Preencher o vencedor a partir do placar oficial já salvo. É uma alteração em massa, mas reversível e sem apagar nada. **Peço aprovação antes de rodar.**
   - Destravar as partidas "ao vivo" antigas, conferindo cada uma na fonte.
   - Adicionar teste para a regra "placar final define vencedor".
   - Crédito estimado: médio (2–3 pedidos).
3. **Bot WinRate e histórico** (alta)
   - Auditar a liquidação de cada palpite: odds e stake no momento da publicação, lucro/prejuízo em unidades, ROI, winrate e drawdown.
   - Confirmar que repetir a rotina não duplica nada.
   - Confirmar que o banco recusa edição retroativa.
   - Testes com valores concretos.
   - Crédito estimado: médio (2 pedidos).
4. **Confiabilidade da inteligência** (média)
   - Revisar se há vazamento de dados futuros no treino (embargo de 24 h e corte cronológico).
   - Revisar o vínculo FACEIT por evidência, a calibração e o tratamento de amostra insuficiente.
   - Corrigir só o que for comprovado.
   - Crédito estimado: médio (2–3 pedidos).
5. **Experiência do usuário** (média)
   - Testar como usuário logado: painel, lista de partidas, ficha da partida, Bot WinRate, admin. Em computador e celular.
   - Na lista, deixar o palpite compacto e destacado; detalhes técnicos só na ficha.
   - Melhorar mensagens de erro e carregamento.
   - Crédito estimado: médio-alto (3–4 pedidos).
6. **Terminar a integração com assistentes de IA** (baixa, opcional)
   - Crédito estimado: baixo-médio (1–2 pedidos).
7. **Entrega**
   - Relatório final com os 6 itens que você pediu e evidências de cada teste.
   - Nova versão no feed de Updates.
   - Publicar só com a sua confirmação.

**Total estimado: 12 a 17 pedidos.** É uma estimativa aproximada: o consumo real depende do que cada auditoria encontrar. Posso parar depois de qualquer etapa.

## Regras durante o trabalho

- Nada de dados simulados.
- Nada de apagar histórico.
- Nenhuma funcionalidade removida sem justificativa.
- Toda alteração em massa no banco ou mudança irreversível passa por você antes.
- Só declaro algo resolvido com evidência: teste, consulta ou captura de tela.

## Detalhes técnicos

- `src/routeTree.gen.ts` está obsoleto e é a causa dos TS2322/TS2345 e da falha de `src/test/app-routing.test.tsx`.
- Os TS4111 vêm de `noPropertyAccessFromIndexSignature: true` em `tsconfig.json`. O CI usa `--noPropertyAccessFromIndexSignature false`. Proposta: alinhar o tsconfig ao CI (`false`).
- Avisos de `createServerFn().inputValidator()` obsoleto: trocar por `.validator()`.
- Para `matches` com `status='finished'`, placar e `winner_team_id null`: backfill via UPDATE usando o placar e os `team1_id`/`team2_id`, só com aprovação; correção na origem em `src/lib/providers/pandascore*.ts`.
