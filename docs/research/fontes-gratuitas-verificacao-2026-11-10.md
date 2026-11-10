# Fontes e ideias gratuitas: verificação dos 25 candidatos (2026-11-10)

A pesquisa de 09/11 levantou 25 candidatos; só 4 tinham sido verificados antes de o limite de uso derrubá-la. Aqui está cada um, conferido direto (chamadas reais quando deu, sem agentes).

## Resultado por candidato
| # | Candidato | Veredito | Evidência |
|---|---|---|---|
| 1 | **CitoAPI plano grátis: veto** | **Aproveitado.** O plano grátis responde o veto completo. | Chamada real: tier FREE, HTTP 200, ordem de ban/pick por time. Coletor `runCitoFreeVeto` (2 pedidos por jogo, dentro da cota). Limite: 500 req/mês (restavam 76 em 10/11; zera em 02/12) e só ~9 dos nossos jogos por dia têm vínculo com a Cito. |
| 2 | CitoAPI grátis: quem jogou (pós-jogo) | Possível, não ligado | Mesma cota de 500/mês; o veto tem prioridade. |
| 3 | **FACEIT: partidas oficiais (ESEA, ESL Challenger League)** | **Dado existe; tempo real depende da dona.** | Sonda admin: `EU ECL S52 Cup 11 - Playoffs: aimclub vs Alliance` com os 5 jogadores exatos de cada lado e os 3 mapas; `configured_at` 16 min antes de `started_at`. Mas a API só lista a partida depois de terminada (histórico do jogador) e os campeonatos do organizador não vêm em ordem útil. Tempo real = webhook de organizador, que é uma assinatura gratuita no portal de desenvolvedor da FACEIT (conta da dona); a rota que recebe já existe e tem 0 eventos. |
| 4 | FACEIT Data API (competições) | Igual ao 3 | — |
| 5 | Liquipedia `{{MapVeto}}` | **Sem dado para CS2** | 7.301 mapas coletados, 0 vetos; o wikitexto das páginas de CS2 não traz veto. |
| 6 | Liquipedia TeamCards (elenco por torneio) | Marginal, não feito | O elenco de início já vem do PandaScore (`roster_kickoff`). |
| 7 | LiquipediaDB (LPDB v3) | Depende da dona | Acesso grátis só por pedido aprovado. |
| 8 | PandaScore grátis: rosters de torneio / expected_roster / incidents | Marginal, não feito | Já lemos o elenco por `/csgo/teams`; `incidents` não está no plano atual. |
| 9 | PandaScore: início real do mapa 1 | Já coberto | O sync ao vivo já grava a mudança de horário (`fixture_schedule_changes`). |
| 10-16 | OddsPapi (Pinnacle/bet365, .bet.br, quadro pré-jogo, Kalshi, casas soft, Betfair, segunda referência) | Depende de uma chave grátis da dona | Plano grátis confirmado na página de preços: 250 requisições/mês, com histórico. |
| 17 | Histórico de preços da Polymarket | **Feito** | 1.862 mercados em `docs/research/data/`. |
| 18 | Recalibração favorito-azarão | **Testado: não passou** | `polymarket-favorito-azarao.md`. |
| 19 | Reversão/continuação do movimento de linha | **Testado: não passou** | Abaixo. |
| 20 | Correção descorrelacionada do mercado (Hubáček) | Sem base hoje | O teste do Elo deu peso zero (`elo-vs-fechamento-polymarket.md`); só faz sentido com informação nova (veto, escalação). |
| 21 | Rating implícito do mercado (Betting-Odds Elo) | Não feito | Serviria para jogos sem mercado, onde não há onde apostar. |
| 22 | Termo de popularidade (Wikimedia Pageviews) | Não feito | Times de tier C/D quase não têm página; sinal fraco. |
| 23 | Fluxo de carteiras habilidosas da Polymarket | Possível, não feito | A Data API v2 dá a carteira de cada negócio; estudo maior, fica na fila. |
| 24 | GRID Open Access | Depende da dona | Exige cadastro/aprovação. |
| 25 | GGScore Free | Depende da dona | Exige chave grátis do painel deles. |

## Teste do movimento de preço (pré-registro 2026-11-10 ~12h55 UTC)
- 920 mercados com >= 3 negócios em cada janela (cedo, meio, fim); treino 644, teste 276.
- Inclinação de d2 sobre d1 no treino: +0,076 (teste: +0,013).
- Primário (seguir o movimento quando |d1| >= 0,10): n = 114, ganho médio -0,0008, IC95 [-0,0092; +0,0081]. Exigido: limite inferior > 0,0125. **Não passa.**
- Secundários: |d1| >= 0,05: -0,0012 [-0,0069; +0,0053]; |d1| >= 0,20: +0,0007 [-0,0169; +0,0161]; resultado do jogo menos preço do meio: -0,028 [-0,096; +0,032].
- Leitura: o preço de 6 h a 1 h antes do jogo já é tão bom quanto o do fechamento; entrar mais cedo seguindo o movimento não dá CLV.

## O que os três testes do dia dizem juntos
Com 920 a 1.428 mercados resolvidos: o fechamento não tem viés explorável de favorito, o Elo não acrescenta nada a ele e o movimento anterior não continua. Com dado público de preço e de resultado não há vantagem. O que resta de gratuito e ainda não medido é informação de última hora: **veto e escalação antes do início** (Cito grátis, já ligado; FACEIT por webhook, depende da dona).
