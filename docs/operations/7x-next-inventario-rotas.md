# Inventário de rotas e jornadas (7x NEXT, seção 3.7)

Atualizado em 23/11/2026. Para cada tela visível: o que aconteceu no redesign. Nenhuma rota antiga foi removida, então links e favoritos continuam funcionando.

## Destinos e telas

| Rota | Destino (menu › aba) | Situação |
|---|---|---|
| `/` | página pública | **redesenhada**: texto do produto atual (monitor de dinheiro), tema preto e branco |
| `/auth` | login | **redesenhada**: texto atual, botões brancos |
| `/auditoria` | pública | mantida (selo diário dos registros) |
| `/inicio` | Início | **nova**: partidas ao vivo e próximas, o que exige atenção, onde mais entrou dinheiro, "desde a última visita", estado da coleta |
| `/partidas-anteriores` | Partidas › Resultados | **ajustada**: título "Resultados de 2026", sem os números do bot pausado |
| `/pro-terminal/matches` | Partidas › Com mercado na Polymarket | **redesenhada**: lista compacta (ao vivo primeiro, suspeita, dinheiro, um clique para analisar); agenda antiga em "Dados técnicos" |
| `/partidas/$matchId` | página da partida | mantida (placar, mercado e previsão; o relatório de suspeita fica em Fixers) |
| `/pro-terminal/jogos` | Fixers › Jogos (destino padrão) | **nova**: ao vivo e próximos como em Partidas, dinheiro, carteiras e suspeitas por jogo; um toque abre "Quem está apostando" |
| `/pro-terminal/alertas` | Fixers › Alertas | **nova**: caixa de entrada com lido/não lido, agrupamento, aviso do navegador e faixa de atraso medido |
| `/pro-terminal/anomaly` | Fixers › Radar | mantida com o tema novo; os casos já explicam "o que aconteceu / por que chamou atenção" |
| `/pro-terminal/integridade` | Fixers › Suspeita por partida | **nova**: quadro por nota, entradas simuladas e "O monitor funciona?" |
| `/pro-terminal/integridade/$matchId` | relatório da partida | **nova**: por que merece atenção, quem está apostando (carteiras, lado, entradas/saídas, marcar suspeita), para onde foi o dinheiro, três fases, sinais, relatório passo a passo, laboratório do índice, ticket |
| `/pro-terminal/market-flow` | Fixers › Fluxo do dinheiro | **redesenhada**: narrativa (onde entrou, 1/5/15 min, série e mapas, quem acompanhou); visão antiga em "Dados técnicos" |
| `/pro-terminal/wallets` | Fixers › Carteiras | mantida (cartões "comprou/vendeu"), com a falha de leitura corrigida |
| `/pro-terminal/wallets/$address` | perfil da carteira | **ampliada**: resumo com 5 perguntas, acerto contra o preço, carteiras que operam junto, seguir/copiar |
| `/pro-terminal/signals` | Fixers › Sinais | mantida; a captura do primeiro sinal passou a gravar sozinha |
| `/pro-terminal/signals/validation` | Sinais › histórico | mantida |
| `/pro-terminal/matches/$matchId` | detalhe técnico do mercado | mantida (aberta a partir das listas técnicas) |
| `/pro-terminal` | Fixers › Resumo técnico | mantida (saúde do coletor e métricas técnicas) |
| `/operacoes` | Operações › Minha Polymarket | **nova**: conta pública, posições e **Conta real** (ordens reais com limites) |
| `/operacoes/copytrade` | Operações › Copytrade | **nova**: observar, simular e real automático; regras, pausa por carteira, ordens reais separadas |
| `/painel` | 7x Predict › Previsões | ajustada: aviso de bot pausado |
| `/bot-winrate`, `/historico`, `/modelos` | 7x Predict › WinRate, Histórico, Laboratório | mantidas (validação do bot, inclusive resultados ruins) |
| `/configuracoes` | Ajustes › Preferências | mantida |
| `/pro-terminal/settings` | Ajustes › Terminal e coleta | **ampliada**: administração e risco (chaves, emergência, consumo, auditoria), meta de atraso |
| `/admin` | Ajustes › Administração | mantida |
| `/arena`, `/meus-palpites`, `/odds-cs2`, `/ranking`, `/comunidade`, `/notificacoes`, `/updates` | ocultas do menu | mantidas por link (`HIDDEN_NAV_ITEMS`); fora do foco atual |

## Jornadas testadas no site publicado (conta admin, desktop e celular de 390 px)
- **Partida → alerta → carteira → mercado → voltar:** Partidas com mercado → Analisar → relatório; Alertas → Abrir → perfil da carteira → mercados da carteira; o voltar do navegador preserva a aba.
- **Início → previsão oficial → histórico:** Início → 7x Predict (aviso de bot pausado) → WinRate/Histórico.
- **Carteira → acompanhar → copytrade → simulação:** perfil → "Seguir carteira" → "Simular copytrade" → Copytrade (simulação com as regras salvas).
- **Minha conta → posição → ordem → histórico:** Operações → Conta real (status, limites) → ticket na página de suspeita da partida → histórico de ordens reais. O envio real só fica disponível depois que a dona cadastra os segredos e liga a chave. Não houve ordem real em teste: nenhum dinheiro foi gasto para provar o código.
- **Celular:** nenhuma tela com rolagem lateral (verificação automática em Início, Radar, Suspeita, Alertas, Fluxo, Partidas com mercado, Carteiras, Operações, Copytrade, Ajustes e Administração).

## Não testado visualmente
- O envio real de ordem e a aprovação de cópia, porque dependem dos segredos da carteira. Estão cobertos pelas guardas testadas (`engine/trading-guards.test.ts`) e pelo SDK oficial assinando localmente.
- A notificação do navegador, que exige permissão manual.
