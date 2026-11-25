# Prompt: análises do 7x no Telegram (rascunho para a dona revisar)

> Prompt para a próxima sessão do Claude Code executar **depois que a dona aprovar** este texto.
> Nada daqui está implementado ainda.

## Objetivo

O robô do Telegram do 7x passa a mandar **análises explicadas, com imagem**, em vez de só avisos de texto.

- **Antes do jogo:** dinheiro incomum.
- **Ao vivo:** o que mudou.
- **No fim do jogo:** se o dinheiro acertou.
- **Uma vez por dia:** o relatório do dia.

O estilo é de "esports fix monitor": curto, visual, com números e um gráfico. A identidade é do **7x**: cores preto e vermelho do site, logo e textos próprios. Nada de copiar marca, frases ou layout de outro site.

## Regras que não mudam (AGENTS.md)

- **R00:** custo zero. Só fontes e bibliotecas gratuitas, sem plano pago, sem serviço externo que cobre por imagem.
- **R63, R64, R68, R69:** é exibição e alerta, nunca palpite, resultado ou liquidação. Toda imagem e mensagem leva no rodapé: "Não é prova de manipulação · sinais observados".
- **Honestidade:** acerto e simulação usam só a leitura **antes do início** (`preMatchReading` em `src/lib/daily-report.server.ts`). Nunca o pico ao vivo, que inflava o acerto: 83% contra 53% reais em 24/11.
- **Elite:** só a lista manual (`elite_wallets`). Candidatas a elite aparecem como "candidata", nunca como elite. "Possível insider" só com 3+ famílias fortes (R69).
- **Sem dado pessoal:** só endereço público e o nome do perfil da Polymarket.
- **Textos:** pt-BR, curtos. Valores em US$, odds em decimal e em %.

## Mensagens

### 1. Dinheiro incomum (antes do jogo)

**Quando sai:** a leitura pré-jogo do índice chega a **Suspeita** (40+) **ou** entra US$ 300+ de uma carteira **elite 👑**, de um **possível insider** ou de uma **candidata a elite**.

- Uma mensagem por jogo e por motivo.
- No máximo 1 por jogo a cada 30 min.
- Tier S fica de fora, como no pop-up.

**Texto, em até 5 linhas:**

```
🕵️ Dinheiro incomum · FlyQuest RED x Milk (MD3) · Tier 4
• US$ 945 nas 6 h antes do alerta, de 3 carteiras; 98% em Milk
• Odd de Milk: 1,52 antes → 1,59 no alerta (US$ 1.317 de conta nova de 21 dias)
• 👑 RN01 entrou US$ 415 em Milk · 1 possível insider em Milk
• Índice pré-jogo: 46 (Suspeita) · começa em 2 h 10 min
🔗 link da análise no 7x
```

**Imagem (1200×675 PNG):**
- linha da odd do lado do dinheiro nas últimas 24 h;
- barras do dinheiro por hora;
- marcador vermelho "ALERTA @ odd";
- painel lateral com: lado do dinheiro, valor nas 6 h, % no lado, odd antes → no alerta → no início, tempo até o início.

### 2. Ao vivo

**Quando sai:** só com fato relevante.
- uma elite, insider ou candidata entra com US$ 300+;
- a odd do lado do dinheiro anda 10 pontos percentuais ou mais em 15 min;
- um mapa termina.

Uma mensagem por jogo a cada 10 min no máximo, juntando os fatos.

**Texto:**

```
🔴 AO VIVO · Walczaki 1–1 KUUSAMO.gg · mapa 3 (11–12)
• KUUSAMO.gg 56% → 79% em 12 min (+23 pp)
• US$ 8,6 mil em KUUSAMO.gg ao vivo vs US$ 4,4 mil no outro lado
• 3 carteiras elite 👑 em KUUSAMO.gg (US$ 1.009)
```

### 3. Resultado (fim do jogo)

**Quando sai:** quando o vencedor oficial chega. Se ainda não chegou, pelo preço da Polymarket em 98%+, marcado como "pela Polymarket". Só para jogos que geraram a mensagem 1 ou que tinham elite.

**Texto:**

```
✅ Los Niños venceu 2–0 · o dinheiro acertou (+59% na odd do alerta)
• Antes do jogo: 92% do fluxo de uma carteira (JackaShepard) em Los Niños
• O mercado andou contra antes do início (42% → 35%) e o ao vivo confirmou (US$ 8,6 mil x 4,4 mil)
• Mapas: M1 Los Niños, M2 Los Niños
Últimos 30 dias (pré-jogo): 49/59 (81%) · simulação US$ 10: +10,1% por entrada
```

**Imagem:** tabela de fases do jogo, com uma linha por fase e o dinheiro de cada lado + as maiores carteiras.
- 6 h antes do alerta;
- do alerta até o início;
- ao vivo.

Junto, a linha da odd com o momento do alerta e do início.

### 4. Relatório do dia

**Quando sai:** 1 vez por dia, no horário que a dona escolher (sugestão: 23:50 no horário dela). Com o mesmo conteúdo de Fixers › Resultados do dia (`engine/daily-report.ts`).

**Texto:**

```
📊 Resultados de 24/11 · 42 jogos
• Lado do dinheiro (antes do jogo) venceu 10 de 19 (53%)
• Alertas Suspeita+: 4 de 6
• Simulação US$ 10 por jogo: −US$ 18,62 (−10%)
• Destaques: 3 jogos com elite 👑, 15 com contas novas, 0 possíveis insiders
🔗 Resultados do dia no 7x
```

**Imagens:** álbum de até 4 imagens (`sendMediaGroup`).
1. Capa com os 4 números do dia.
2. Curva da simulação.
3. Os 3 jogos mais suspeitos do dia, cada um com lado do dinheiro, motivo e resultado.
4. Carteiras do dia: elite, candidatas e possíveis insiders, com valor e acerto.

## Dados: o que já existe e o que falta

| Precisa | Onde está |
|---|---|
| Índice antes do jogo | `preMatchReading` (`daily-report.server.ts`) |
| Pico, motivos e passos do índice | `fix_snapshots` |
| Dinheiro por fase, por lado e top carteiras | `live_fills` + `wallet_trades` via `loadIntegrityInput(db, id, asOf)` |
| Elite, insiders e candidatas | `elite_entries`, `wallet_match_events` (motivos `insider` e `candidata_elite`), `getEliteCandidates` |
| Resultado e mapas | `matches` (vencedor oficial), estado esportivo da Polymarket (R52) |
| Relatório do dia | `readDailyReport` |
| Envio, preferências e anti-repetição | `sendTelegramAlerts`, `telegram-bot.server.ts`, `alert_deliveries` |
| **Falta:** série da odd no tempo (24 h) | Montar com os preços de `live_fills` e `polymarket_odds_ticks` (pré-jogo), agrupando por 15 min. Função pura nova em `engine/` com teste. |

## Imagens (decisão técnica, custo zero)

- **Opção A (recomendada):** desenhar o gráfico em SVG com função pura e converter para PNG no próprio site com `@resvg/resvg-wasm` (gratuita, MIT). Antes, medir se cabe no limite do servidor do site.
- **Opção B:** desenhar no servidor de Estocolmo, que já roda Node, num serviço novo `7x-charts`. Só com autorização da dona. **Nunca mexer no `7x-live`, no `7x-copytrade` nem no `polyshadow-a`.**
- Mandar com `sendPhoto`, ou `sendMediaGroup` no relatório.
- Cada imagem é gerada uma vez e guardada para não repetir o trabalho.

## Controle

- No menu do robô (`/start`), um interruptor por tipo: dinheiro incomum, ao vivo, resultado, relatório do dia.
- Filtros: tier mínimo e valor mínimo.
- Limite global: no máximo 20 mensagens por hora. Acima disso, junta tudo numa mensagem só.
- Cada envio fica registrado em `alert_deliveries`, com uma chave por mensagem, para nunca mandar duas vezes.

## Etapas (um PR por etapa, testes antes)

1. Funções puras dos textos das mensagens 1 a 4 e a série de odd no tempo, com testes.
2. Gerador de imagem SVG → PNG para os 4 formatos. Conferir as imagens geradas com dados reais de 24/11.
3. Gatilhos e envio: dinheiro incomum, resultado e relatório do dia. Interruptores no menu.
4. Ao vivo, com o limite de frequência.
5. Uma semana em modo teste: manda só para a dona. Medir a quantidade de mensagens e o acerto. Depois ajustar.

**Pronto quando:**
- as 4 mensagens chegam no Telegram da dona com imagem;
- nenhuma se repete;
- o acerto e a simulação vêm só da leitura antes do jogo;
- o custo é zero;
- todos os testes passam.

## Decisões da dona (antes de começar)

1. Para onde mandar: só para você (como hoje), um grupo privado ou um canal público?
2. Horário do relatório do dia.
3. Mensagem 1: só Suspeita+ e elite/insider/candidata, ou também US$ 1.000+ de qualquer carteira?
4. Ao vivo: ligado desde o início ou só depois de uma semana de teste?
5. Imagens: opção A (no site) ou B (servidor de Estocolmo)?
