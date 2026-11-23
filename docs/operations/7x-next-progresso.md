# 7x Intelligence NEXT — progresso

Documento vivo para continuar em novas sessões. Fonte da especificação: os dois prompts da dona de 23/11
(`PROMPT MASTER | 7X INTELLIGENCE NEXT` e a versão "Redesign total"). Prioridades da dona: 1) redesign completo,
2) Fixers inteligente, 3) Polymarket integrada e copytrade, 4) código limpo, 5) autonomia (sem mensagens ao
agente da Lovable).

## Conflitos entre instruções e como foram resolvidos
- **Merge e publicação:** antes exigiam aprovação no chat (R56); a dona autorizou por escrito em 23/11 a integrar
  e publicar versões validadas. Mantido: nada de force push, nada de migração destrutiva, nada de custo novo.
- **Ordens reais:** a dona quer operar pelo 7x, mas a Polymarket classifica o Brasil como "close-only" no site
  e na API (docs.polymarket.com/api-reference/geoblock, lido em 23/11). Resultado: o executor de ordens reais
  **não existe no código** (`REAL_TRADING_ENABLED = false`); a conta é lida pelo endereço público; copytrade só
  observa e simula. Não há contorno (VPN, conta de terceiros).
- **Cor:** o main estava preto/vermelho (#1b90363); a dona pediu preto/roxo. O roxo voltou (`--primary #8b5cf6`);
  vermelho ficou só para erro (`--destructive`). Teste: `src/lib/theme-contract.test.ts`.

## Publicação
- A Lovable está ligada à branch **`feature/7x-wallet-tracker-v2`**, não ao `main`. O fluxo é: PR → `main` → PR `main` → `feature/7x-wallet-tracker-v2` (avanço sem conflito) → sincronização da Lovable → `deploy_project`.
- Lote 1: #288 (em `main`) e #289 (`main` → branch da Lovable), em 23/11. **Publicado** em 23/11 ~03h40 UTC, deploy `227cc610`. Conferido no site: login cai em `/inicio`; `/inicio` e `/painel` abrem no desktop e no celular sem erro; `/operacoes` redireciona a conta não-admin para `/painel`, como esperado.

## Inventário (23/11)
| Área | Estado | Evidência / observação |
|---|---|---|
| Coleta de operações (Data API v2) | **pronto e em produção, parcial** | 9 mil operações em 22/11; 5 condições por rodada (2 fixas + 3 em rodízio) |
| Vínculo partida ↔ mercado (série, mapas) | **pronto** | `match_market_links`, 56 vínculos/27 partidas |
| Monitor de integridade (3 fases, índice, relatório) | **pronto, novo** | `engine/match-integrity.ts`, 23 testes, replay em 2 partidas reais |
| Radar, fluxo, carteiras, sinais (Pro Terminal) | **pronto** | integrados de #282–#287 |
| Alertas automáticos de carteira (#284) | **implementado, integrado** | notificação no app; canal externo pendente |
| Preços por WebSocket e coleta recente primeiro (#287) | **implementado, integrado** | latência ao vivo ainda sem medição em produção |
| Navegação por tarefa (5 destinos + Ajustes) | **pronto, novo** | `nav-config.ts`, `WorkspaceTabs`, rotas antigas preservadas |
| Início | **pronto, novo** | `/inicio`, login cai aqui |
| Minha Polymarket (leitura) | **pronto, novo** | `/operacoes`, Data API v2 pública, região pelo navegador |
| Copytrade observar/simular | **pronto, novo** | `/operacoes/copytrade`, `engine/copytrade.ts` (7 testes) |
| Copytrade/ordens reais | **bloqueado** | região close-only; executor não construído |
| Relatórios persistidos (snapshots) | **ausente** | hoje são recalculados com corte por `received_at`; tabela append-only precisa migração |
| Regras de copytrade no banco | **ausente** | hoje no navegador (localStorage); migração aditiva pendente |
| Redesign interno de todas as telas | **parcial** | novos: Início, Operações, monitor; demais telas mantêm o layout do terminal |
| 35 PRs de refactor (#244–#281) | **não integrados** | movimentos mecânicos de arquivo; reavaliar contra o redesign, muitos ficarão obsoletos |

## Navegação antes → depois
- Painel → 7x Predict › Previsões · Validação (WinRate, Histórico, Laboratório) → subabas do 7x Predict.
- Partidas + Partidas Monitoradas → Partidas › Todas / Com mercado monitorado.
- Visão Geral, Radar, Signal Center, Fluxo, Grandes Carteiras, Suspeita → Fixers (subabas); o "o que importa
  agora" foi para o Início.
- Configurações + Configurações do terminal + Administração → Ajustes (um lugar só, rodapé).
- Novo: Início, Operações (Minha Polymarket, Copytrade).

## Testes desta rodada
- `bunx tsc --noEmit` ok; `bunx vitest run` 2.922 testes (5 falhas de navegação corrigidas); `vite build` ok.
- Visual (Playwright, desktop 1440 e celular 390): Início, 7x Predict e Partidas conferidos; corrigido vazamento
  horizontal no celular. **Não conferido visualmente:** telas de admin (Fixers, Operações, monitor), porque a
  conta de teste não é admin.

## Próximos passos (priorizados)
1. Migração aditiva: `integrity_snapshots` (append-only) para congelar o relatório e as entradas simuladas no
   momento, e `copytrade_rules`/`copytrade_follows` por usuário.
2. Coletor: ampliar para todos os mercados de CS2 das próximas 24 h e medir p50/p95 de atraso.
3. Redesign interno das telas do terminal (radar, fluxo, carteira) no mesmo padrão do Início.
4. Alert Center unificado (inbox lida/não lida) sobre `trade_anomalies` + mudanças do índice.
5. Reavaliar os PRs de refactor #244–#281 e fechar os superados.
