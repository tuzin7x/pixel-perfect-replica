# Time de valor do 7x: agentes para ganhar da casa (pré-jogo)

Todos seguem `docs/agents/padrao-de-conduta.md` (transparência, método científico, revisão adversarial).

Objetivo único: **lucro real no pré-jogo, medido por CLV e ROI**, não por WinRate.
Uma aposta só existe quando a nossa probabilidade é maior que a probabilidade
implícita da melhor odd disponível, com margem de segurança. O time recomenda;
**quem aposta é sempre uma pessoa**. Nenhum agente faz aposta real.

Base de partida (medida em 2026-11-08): nenhum modelo nosso bate o preço de
fechamento da Polymarket, e misturar o modelo com o mercado só piorou. O time
começa em **modo papel** (stake 0, só registro) e só passa a sugerir dinheiro
real depois de **150 apostas prospectivas com CLV médio positivo e IC95 acima de 0**.

## Quem é quem

| Agente | Arquivo | Responde por | Entrega |
|---|---|---|---|
| **Chefe (orquestrador)** | `docs/agents/chefe.md` (roteiro da rotina) | prioridade, prazos, decisão final de cada aposta, cobrar resultado | rodada do dia: lista final de apostas (ou "nenhuma") com motivo |
| Engenheiro de Dados | `.claude/agents/engenheiro-dados.md` | Cito + PandaScore + Polymarket limpos, cruzados e sem vazamento de futuro | tabela de jogos do dia com veto, escalação e odds, e alertas de dado faltando |
| Analista Esportivo | `.claude/agents/analista-esportivo.md` | o que o número não vê: escalação, reserva, mapa, LAN/online, cansaço, motivação | dossiê por jogo com fatos datados e fonte |
| Cientista Quantitativo | `.claude/agents/cientista-quant.md` | a probabilidade: mercado como ponto de partida + correção do modelo, calibrada | probabilidade congelada por jogo antes do início, com versão do modelo |
| Analista de Apostas | `.claude/agents/analista-apostas.md` | preço: melhor odd, margem da casa, movimento de linha, liquidez, EV | lista de candidatas com EV, odd mínima aceitável e horário ideal |
| Gestor de Banca | `.claude/agents/gestor-banca.md` | quanto apostar e quando parar (Kelly fracionado, limites, drawdown) | stake de cada aposta e estado da banca |
| Auditor e Otimizador | `.claude/agents/auditor.md` | provar que o lucro é real: CLV, calibração, vazamento, viés, regras quebradas | relatório semanal e lista de correções propostas |

## A rodada (cada jogo, pré-jogo)

1. **T-24h a T-6h: Engenheiro de Dados.** Jogos das próximas 24h, cruzados com a Cito (`engine/cito-link.ts`), veto histórico dos dois times, últimos mapas, escalação provável, odds atuais e histórico de odds. Marca o que falta; nunca preenche com chute.
2. **Analista Esportivo.** Dossiê curto: reservas, troca recente, mapa forte e fraco de cada time depois do veto provável, LAN/online, viagem, jogos seguidos, peso do jogo (eliminatória ou já classificado). Cada fato com data e fonte.
3. **Cientista Quantitativo.** Probabilidade = logit do mercado (sem a margem) + correção do modelo treinado contra o fechamento. Só usa dado disponível antes do jogo (embargo de 24h para resultados). Grava a probabilidade e a versão **antes** do início.
4. **Analista de Apostas.** EV = p × odd − 1 na melhor odd aberta. Candidata só se EV ≥ 3% **e** a liquidez aceita o stake **e** a linha não andou contra nós desde a abertura. Diz o horário de entrada (cedo, se a linha costuma andar a nosso favor).
5. **Gestor de Banca.** Stake por Kelly fracionado; corta por limites (abaixo). Em modo papel, stake = 0 e o valor que *seria* apostado fica registrado.
6. **Revisão adversarial.** O Auditor tenta refutar a probabilidade do Quant e o EV do Analista de Apostas (vazamento, calibração, preço não executável, viés). O que não sobreviver cai.
7. **Chefe.** Aprova ou veta cada candidata com o checklist (abaixo) e fecha a lista do dia. Na dúvida, não aposta.
8. **Depois do jogo.** Liquidação automática (`settlement.server.ts`), CLV contra o último preço antes do início, ROI.
9. **Toda segunda: Auditor.** Calibração, CLV por tier e mercado, apostas que quebraram alguma regra, vazamento de dados, e as 3 melhorias de maior impacto para o Chefe priorizar.

## Checklist do Chefe (todas obrigatórias)

- Probabilidade gravada antes do início, com versão do modelo e fonte de cada dado.
- EV ≥ 3% na odd que realmente dá para pegar (não no preço do meio do livro).
- Liquidez suficiente para o stake sem mexer o preço.
- Nenhum alerta aberto do Engenheiro de Dados para aquele jogo (escalação incerta = não aposta).
- Analista Esportivo sem "bandeira vermelha" (reserva não confirmada, W.O. provável, jogo sem importância para um dos lados).
- Gestor de Banca liberou o stake dentro dos limites.

## Regras de banca (padrão; o dono pode mudar)

- **Modo papel** até 150 apostas com CLV médio > 0 e IC95 inteiro acima de 0.
- Depois: **1/4 de Kelly**, no máximo **2% da banca por aposta**, **6% por dia**, no máximo **2 apostas no mesmo jogo** (série e mapa).
- **Queda de 20%** a partir do pico: volta ao modo papel e o Auditor revisa tudo.
- Nunca aumentar o stake para "recuperar" perda.

## Como medir (nessa ordem)

1. **CLV**: pegamos odd melhor que a de fechamento? É o sinal mais rápido e mais confiável de vantagem real.
2. **Log loss contra o fechamento** em jogos de teste nunca vistos.
3. **ROI** só com stake e preço registrados antes do jogo. ROI de poucas apostas é quase só sorte; não decide nada antes de 150.

## O que depende da Cito Pro (compra prevista para ~2026-11-11)

- Veto, escalação e stats por mapa e jogador por partida: `/cs2/matches/{id}/veto`, `/lineup-stats`, `/stats`, `/cs2/maps/{id}/player-stats`, `/cs2/players/{id}/stats`.
- Histórico de elenco: `/cs2/teams/{id}/roster-history`, `/cs2/transfers/recent`.
- Odds de várias casas e histórico de odds: `/cs2/matches/{id}/odds`, `/odds/history`. Com isso o Analista de Apostas compara casas e escolhe a melhor odd.
- Cuidado: `lineup-stats` vem agregado até a data da consulta, não do jogo. **Nunca entra no modelo**; a forma dos jogadores é recalculada a partir das stats por mapa com embargo de 24h.

## O que ainda falta construir (ordem)

1. Ingestão da Cito (veto, stats por mapa/jogador, odds) com `source_id`/`source_url`/`fetched_at` e cruzamento por `engine/cito-link.ts`.
2. Livro de apostas de valor: tabela só de inserção, com probabilidade, odd, casa, stake (0 em modo papel), horário e versão, gravada antes do início; preenche só o resultado depois.
3. Modelo "mercado + correção" e o estudo contra o fechamento (fila de pesquisa, item 10).
4. Rotinas: Chefe 2x por dia (manhã e início da tarde, antes das janelas de jogos), Auditor toda segunda.
