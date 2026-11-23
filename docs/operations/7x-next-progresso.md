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
- **Cor (dona, 23/11, depois):** "não quero roxo mais". Escolheu preto com branco/cinza neutro: `--primary #ededef` com texto preto nos botões. A cor fica só para sinais: verde para lucro, vermelho para perda e erro, âmbar para alerta. O roxo saiu do tema e dos componentes; ficou só nos emblemas de patente da Arena, que estão ocultos.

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
| Central de alertas | **pronto (lote 2)** | `/pro-terminal/alertas`: suspeita, carteiras, entradas simuladas e coleta; lido/não lido (`alert_reads`), aviso do navegador |
| Coleta mais ampla | **pronto (lote 2)** | 10 mercados por rodada (antes 5), 8 requisições por rodada (antes 2), prioridade para jogos ao vivo e das próximas 24 h |
| Copytrade/ordens reais | **bloqueado** | região close-only; executor não construído |
| Relatórios persistidos (snapshots) | **pronto (lote 2)** | migração 0185 aplicada; passo `integridade` do job de pesquisa grava `integrity_snapshots` e `integrity_paper_entries`; a tela marca "gravado no momento" × "reconstrução retrospectiva" |
| Regras de copytrade e conta no banco | **pronto (lote 2)** | `copytrade_settings` por usuário (só endereço público e regras validadas) |
| Redesign interno de todas as telas | **parcial** | novos: Início, Operações, monitor, alertas; demais telas do terminal com tema e navegação novos (cores fixas trocadas por tokens), layout interno vindo dos PRs #282–#287 |
| 35 PRs de refactor (#244–#281) | **25 integrados, 2 superados, 8 pendentes** | integrados: 245–248, 250–256, 258–262, 264, 265, 271–279; superados pelo redesign: #244 (navegação) e #249 (landing); pendentes por depender de caminhos movidos depois: #257, #263, #266, #267, #269, #270 (leituras do navegador → servidor) e #280, #281 (coleta) |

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

## Lote 2 (23/11)
- Migração **0185** (aditiva, aplicada e conferida: RLS ligado, sem escrita para usuários, gatilhos append-only).
  Rollback: `DROP` das tabelas `integrity_snapshots`, `integrity_paper_entries`, `copytrade_settings`, `alert_reads`
  e da função `guard_integrity_paper_entry`.
- Gravação do monitor como passo `integridade` do job de pesquisa (agendador gerenciado, sem cron novo).
- Coleta ampliada; central de alertas; preferências de Operações salvas por usuário; 25 PRs de refactor integrados.
- Testes: `tsc` ok, `vitest` 2.926 ok, `vite build` ok.
- **Publicado** em 23/11 ~10h23 UTC (deploy `7e69dc8e`, PRs #290/#291). Primeira execução em produção do passo `integridade`: 4 partidas lidas, 4 relatórios gravados.
- **Incidente da coleta (resolvido):** o checkpoint do coletor estava no limite (92 mercados, 1,99 MB) e todas as rodadas gravavam zero operações (p50 de atraso ≈ 4,5 h, p95 ≈ 40 h nas 6 h anteriores). O checkpoint foi enxugado no banco às ~10h20 UTC; rodadas seguintes: 390 e 218 operações, 0 erros. A correção no código (#292/#293), que poda os mercados antigos, foi **publicada** às ~10h33 UTC (deploy `f97a398c`).

## Próximos passos (priorizados)
1. Medir p50/p95 do atraso da coleta ampliada e a cobertura contra o volume da Polymarket.
2. Rebasear os PRs #257, #263, #266, #267, #269, #270, #280 e #281 sobre o `main` atual (leituras via servidor).
3. Redesign interno restante (radar, fluxo, perfil de carteira) com conferência visual por uma conta admin.

## Lote 3 (23/11)
- **PRs pendentes reaplicados sobre o main atual:**
  - integrados: #257, #263, #266, #267, #269 (leituras do terminal pelo servidor, com RLS), #280 e #281 (coleta e grandes movimentações em `src/features/terminal`);
  - **superado:** #270, porque repetia o #267 e o #269 com outros nomes.
  - Assim, os 35 PRs de refactor estão resolvidos: 32 integrados e 3 superados (#244, #249, #270).
- **Jornadas ligadas:**
  - perfil da carteira → "Seguir carteira" → "Simular copytrade";
  - Radar e Fluxo → "relatório da partida".
- **Ticket de operação simulado** na página de cada partida (`engine/order-ticket.ts`, valores em micro-unidades inteiras):
  - mostra mercado e lado, livro público do CLOB, preço médio, taxa, retorno potencial, deslizamento e avisos de liquidez, spread e mínimo de ordem;
  - o botão de ordem real fica bloqueado e mostra o motivo.
- **Saúde da coleta:**
  - o terminal avisa quando há rodadas seguidas com erro e sem gravação, e mostra o tamanho do estado interno;
  - a central de alertas tem o alerta urgente "Coleta parada".
- **Medição depois da correção** (4 rodadas, 10h35–10h55 UTC): 741 operações, 18 mercados, 0 erros. Atraso de chegada p50 ≈ 42 min e p95 ≈ 91 min, contra p50 ≈ 4,5 h e p95 ≈ 40 h antes. Ainda incluía a recuperação do atraso acumulado. **Regime normal (10h45–11h00 UTC): 245 operações, 0 erros, atraso p50 ≈ 9 min e p95 ≈ 15 min**, compatível com rodadas a cada 5 min mais a demora da própria fonte.
- **Monitor de integridade:** 18 relatórios gravados até 10h55 UTC; nenhuma entrada simulada ainda (nenhuma partida chegou a índice ≥ 45).

- **Auditoria:** migração 0186 (aditiva, aplicada e conferida) cria `operations_audit_log`, append-only e com leitura só para admin. Registra "conta/regras salvas" e "carteira seguida" com usuário e horário, sem nenhum segredo.
- PRs do 7x NEXT fechados no GitHub depois da integração: #244–#286, num total de 26.
- **Publicado:** lote 3 (deploy `74dddf92`) e auditoria (deploy `bb6494e4`), em 23/11 por volta das 11h UTC. Conferido no site: `/inicio`, `/painel` e `/partidas-anteriores` abrem sem erro no desktop e no celular.

## Conferência das telas de admin (23/11)
- A dona liberou a conta de teste ("mod"). Esse papel não existe no 7x: só há `admin` e `user`. Por isso, a conta recebeu `admin` **temporariamente**, só para a conferência, e o papel foi **revogado** ao final.
- **Telas conferidas em produção, no desktop e no celular:** `/inicio`, Alertas, Suspeita por partida, Radar, Minha Polymarket e Copytrade. Todas abriram sem erro e com dados reais (35 partidas vinculadas no monitor).
- **Corrigido:**
  - rolagem lateral no celular, na lista "Onde mais entrou dinheiro" do Início e no filtro do Radar;
  - o monitor agora lista as partidas da maior nota de suspeita para a menor, como pede a especificação;
  - o resultado zerado do copytrade deixou de aparecer em verde.

## Lote 4 (23/11): o que faltava dos prompts
- **Redesign interno (3.5):**
  - **Fluxo do dinheiro:** narrativa com onde entrou, 1/5/15 min, série e mapas, e carteiras que acompanharam ou contrariaram;
  - **relatório da partida:** "Por que este jogo merece atenção?" e o fluxo no topo;
  - **Partidas com mercado:** lista compacta;
  - **Resultados, 7x Predict, página inicial e login:** texto atual (bot pausado; monitor de dinheiro).
- **Carteiras (7):**
  - resumo com as 5 perguntas;
  - "acerta mais que o preço?" (`engine/wallet-edge.ts`, com intervalo de 95% e Bonferroni);
  - carteiras que operam junto (`engine/wallet-network.ts`, só comportamento).
- **Alertas e latência (8, 9):**
  - agrupamento de 30 min, carteira nova, subida de 15 pontos no índice, coleta normalizada;
  - faixa com atrasos medidos (fonte, coletor, alerta, última rodada, tela).
- **Admin (15):** migração 0187 (aplicada e conferida), com chaves dos módulos, botão de emergência, verificação manual sem duplicatas, consumo de 24 h (requisições, 429, erros), tamanho das tabelas e auditoria.
- **Lab e Validação (13):**
  - Laboratório do índice com a conta completa e hipóteses alternativas;
  - "O monitor funciona?" com resultados oficiais por faixa (Wilson 95%) e o placar das entradas simuladas.
- **Correções encontradas no caminho:**
  - a lista de Carteiras falhava com 11.608 operações em 24 h;
  - os tetos de leitura foram de 10.000 para 40.000;
  - visões técnicas recolhidas só buscam dados quando abertas.
- **Ainda não feito:** integração autenticada da conta para encerrar posições (exige assinatura da carteira e autorização específica da dona) e canal externo de alertas (Telegram/e-mail exigem credenciais).

## Lote 5 (23/11, tarde): ordens reais e o que faltava
- **Ordens reais (dona: conta na Colômbia, liberada pela Polymarket):**
  - migração 0188, `trading.server.ts` (SDK oficial v2), guardas testadas, ticket real com confirmação, painel "Conta real";
  - copytrade automático com limites de US$ 10 por ordem e US$ 50 por dia;
  - quando a Polymarket vê o servidor automático num país close-only (no teste apareceu US), a cópia aguarda aprovação da dona com um clique.
  - **Tudo desligado até a dona cadastrar os segredos** `POLYMARKET_PRIVATE_KEY` e `POLYMARKET_FUNDER_ADDRESS` e ligar as chaves.
- **Signal Center:** tinha 0 sinais, porque a captura dependia de uma variável nunca definida. Agora grava por padrão, no passo "sinais" do job.
- **Copytrade:** pausa por carteira, índice de seções, ordens reais separadas; alertas da conta real.
- **Alertas por Telegram:** migração 0189; prontos e aguardando os segredos `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`.
- **Metas de atraso:** configuráveis em Ajustes; sai o "Voltar ao dashboard" redundante.
- **Coleta:** os erros de 24 h eram do incidente da manhã; desde 12h UTC são 0 erros.
- **Documentos:** inventário de rotas e jornadas (`7x-next-inventario-rotas.md`) e arquitetura (`7x-next-arquitetura.md`).
- **Jornadas reais no site publicado (deploy 95cea1a1): 9 de 9 passaram, 0 erros de página.** Nenhuma tela com rolagem lateral no celular (12 telas verificadas).

## Bloqueios que dependem da dona
- **Ordens reais e Telegram:** prontos; dependem só dos segredos no Lovable Cloud (ver Lote 5).

## Lote 6 (23/11/2026): Jogos, quem aposta e aviso de carteira suspeita
- **Fixers › Jogos** (`/pro-terminal/jogos`, destino padrão do Fixers): ao vivo, próximos (com "em X min") e encerrados recentes; dinheiro observado, carteiras e suspeitas por jogo. O quadro passou a ordenar ao vivo → próximos → encerrados antes do corte de 40.
- **Quem está apostando** no relatório da partida (`engine/match-bettors.ts`, testado): cada carteira, lado atual, valor por time, situação (posicionada, saiu, nos dois lados), marcas (nova, grande, contra o fluxo, saiu antes do jogo, trocou de lado, marcada) e linha do tempo de entradas e saídas. Filtros "só suspeitas" e por time.
- **Marcar como suspeita** no relatório e no perfil da carteira (`suspicious_wallets`, migração 0191, só admin).
- **Aviso:** a cada coleta (5 min) `detectWalletMatchEvents` grava em `wallet_match_events` (append-only) quando uma carteira suspeita entra, aumenta, sai ou troca de lado num jogo ao vivo ou das próximas 6 h; vira alerta (urgente se marcada/seguida), Telegram quando ligado, e aviso na tela (e do navegador, com permissão) em qualquer página do Fixers.
- Suspeita = marcada ou seguida, nova e grande, ou grande com troca de lado / saída antes do jogo. Fatos observados, não prova.

## Lote 7 (23/11/2026): 7x Intelligence v2 (fase 1)
- **Página de entrada nova** (`components/landing/intel-landing.tsx`): visual preto/vermelho de terminal, sem o WinRate do bot pausado. Números públicos só agregados (`public-monitor.functions.ts`): ao vivo, próximos, operações e carteiras; a faixa lista jogos monitorados sem rótulo de suspeita. Login usa os mesmos números.
- **Fixers › Ao vivo** (`/pro-terminal/jogos`): uma tela com lista, card de decisão e avisos.
- **Leitura do dinheiro** (`engine/money-read.ts`, testado): lado do dinheiro, odd agora, odd justa pelo Elo e vantagem, checklist do porquê. "Forte" só quando os fatos concordam; nunca "aposte"; marcada "em teste".
- Próxima fase: histórico de resultados com simulação, carteiras elite, gráfico da rede de carteiras, cards para compartilhar.

## Lote 8 (23/11/2026): avisos, carteiras clicáveis e telas simples
- **Aviso de carteira suspeita** em qualquer página para admin (`suspicious-notifier.tsx`): mostra hora, ação, jogo, time, mercado, valor e a carteira; cada aviso aparece uma vez só (fechou, não volta); continua no **sino do Fixers** no topo (`fixers-alerts-bell.tsx`).
- **Carteiras clicáveis** (`components/wallet-chip.tsx`): o nome abre o perfil público na Polymarket; a lupa abre a análise no 7x.
- **Telas mais simples:** Suspeita por partida (anel, "dinheiro foi para", até 3 motivos), Sinais (linha: jogo, time, odd, ▲/▼ pp), Carteiras ("apostou em / vendeu / resgatou", mercado, odd), Central de alertas (30 por vez, avisos de carteira em blocos), Radar (texto mais curto).
- Gráfico de preço com compras ▲ e vendas ▼ da carteira no mercado.
