# Incidente 2026-11-14 — o bot não palpita no tier S e a tela alega falta de evidência

Auditoria Z0–Z5 pedida pela dona. Dados de produção lidos só com SELECT. Nenhuma opinião histórica
foi reaberta, apagada ou regravada; nenhum limiar (58/60/65 %, amostra 5/2, acordo, embargo, liquidez)
foi mexido; a política de palpite não mudou (continua `p10-2026-11-13`).

## Z0. Causa raiz e funil

**Causa.** A PandaScore manda os jogos do BLAST Rivals Fall 2026 (tier S) como `postponed`, já com
o horário novo anunciado, e eles ficam assim até começar. O pipeline de previsões só aceitava
`upcoming`: Elo (`predictions`), campeão em sombra, ensemble, V6, mapas, laboratório de séries, o
dataset do ML e o gatilho `guard_shadow_forecast` (exceto a referência de mercado). Sem previsão, a
leitura caía no índice exploratório, o registrador gravava abstenção e a tela dizia
"Abstenção · evidência insuficiente". Não faltava dado: faltava a previsão.

**Funil histórico** (jogos encerrados de 11/11 até 14/11 00:23 UTC, mesmo instante para todas as colunas):

| grupo | jogos | Elo | campeão | ensemble/ML | registrados | palpites | com ticks Polymarket |
|---|---:|---:|---:|---:|---:|---:|---:|
| tier S | 10 | 0 | 0 | 0 | 10 (abstenção) | 0 | 10 |
| tier D adiados até o live | 42 | 20 | — | — | — | — | — |
| tier D não adiados | 44 | 32 | — | — | — | — | — |

**Funil prospectivo** (14/11 01:03:20 UTC; denominador = 33 jogos `upcoming`/`postponed` com os dois
times nas próximas 24 h; ninguém ainda na janela T-3h):

| tier | jogos | upcoming | adiados | reagend. confirmado | previsíveis antes → depois | Elo | campeão | ensemble | ML | tick ≤30 min | registrados | palpites |
|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| C | 8 | 8 | 0 | 0 | 8 → 8 | 7 | 8 | 8 | 8 | 5 | 0 | 0 |
| D | 23 | 17 | 6 | 6 | 17 → 23 | 12 | 21 | 21 | 14 | 20 | 1 | 1 |
| S | 2 | 0 | 2 | 2 | 0 → 2 | 0 | 0 | 0 | 0 | 2 | 0 | 0 |
| total | 33 | 25 | 8 | 8 | **25 → 33** | 19 | 29 | 29 | 22 | 27 | 1 | 1 |

Tier S agora: Spirit × MOUZ (08:00 UTC, revisto há 0 min) e FURIA × Team Falcons (10:30 UTC, revisto
há 3 min), ambos `postponed` com horário, ticks negociáveis, só a sombra de mercado, nenhuma previsão
de resultado. Com a regra nova os dois passam a ser previsíveis. Isso é cobertura, não acerto: não há
promessa de palpite (as faixas, o acordo, a amostra e a odd verificada continuam valendo).

**Três tipos de ausência, agora separados:**
- erro de provedor (CLOB/Gamma 503, 429, timeout, payload inválido) → `acquisition` `read_failed`/`invalid_payload`, espera;
- ausência real (leitura OK sem mercado ou sem livro) → `market_absent`/`no_book`, segue o prazo p8 (T-1h);
- abstenção estatística (modelos presentes, nenhum lado passou os limites) → registrada como decidida.

**Job de ML 43527300466:** agendado às 23:27:54 UTC de 13/11, continua `queued` (01:03 UTC). O runner
próprio (notebook da dona) está desligado desde ~22:09 UTC; o último sucesso foi 43516582426 (22:07 UTC).
Não é defeito do código: basta ligar o runner (`runner` no WSL). Nenhum runner foi contratado, nenhum
agendamento novo foi criado e nenhum treino pesado foi disparado.

## Z1. Falha de leitura de odds nunca vira abstenção "sem odd"

- `polymarket/market-data.server.ts`: estados `ok`, `market_absent`, `no_book`, `invalid_quote`,
  `read_failed`, `invalid_payload` por jogo (`acquisition`), cotação de falha com `readFailed`; `/books`
  com 1 nova tentativa por bloco (400 ms) e **sem cache de falha** (antes: livro nulo em cache por 40 s);
  links além de `MAX_OPEN_MARKETS` = `read_failed` (antes: ficavam sem leitura, em silêncio).
- `pregame-opinions.server.ts`: um jogo só conta como "lido" se a SUA leitura deu certo; falha → espera
  (`waitedForPriceRead`, no log da liquidação como `opinionsWaitedPriceRead`) e nova tentativa até o início.
- Tela: "Falha temporária na leitura de odds" (`odds-board`), "Leitura falhou" (Painel).
- Prova antes/depois (mesmo teste, `pregame-opinions-price-read.test.ts`): no código anterior, falha do
  CLOB a T-30min gravava 1 abstenção terminal; payload inválido idem; lote misto (falha, ok, ausente)
  gravava 3 em vez de 2. Agora 9/9 e 11/11 (`market-data.server.test.ts`).

## Z2. Dossiê em cache não apaga o palpite do ledger

- `recorded-insights.ts`: `ledgerReading` + `withLedgerPick` (Painel e página da partida). O palpite lido
  agora no ledger é o mostrado; troca de slots dos mesmos times é lida nos slots atuais; time
  substituído derruba o palpite antigo do dossiê (`ledgerRowFitsFixture`).
- Prova (`recorded-insights-z2.test.ts`): no código anterior 6/9 falhavam — palpite apagado em 5 cenários
  (ordem de chegada, refetch, memória, live) e, com slots trocados, o card mostrava **o outro time**.
  Agora 10/10; guardas (linha inválida rejeitada, relógio atrasado, mesmo objeto) passam nos dois.

## Z3. Estado de publicação

`publication-state.ts` (sem servidor; janelas espelhadas e testadas iguais às do registrador):
"Aguardando janela", "Aguardando registro", "Falha na leitura de odds", "Sem odd · sem palpite",
"Modelo indisponível", "Skippar" (só a abstenção decidida), "Sem palpite registrado", carregando/indisponível.
O motivo da abstenção chega ao navegador só como `marketGate.reason` e `unavailable` (nunca o lado).
Na página da partida um lado não registrado aparece como "Candidato do modelo (não registrado)" (antes: "PALPITE:").

## Z4. Cinco eixos separados

Cobertura · integridade · evidência da escolha · vantagem · publicação (`evidence-axes.ts`, mostrado no
painel da partida). Fator "Previsão do modelo" no lugar de "Modelo validado" (cobertura % igual; aprovação
só quando avaliada; motivo da lacuna: sem previsão / sem integridade / probabilidade inválida). Sem lado,
`gradeEvidence` fica no nível 0 ("Sem nível de evidência") sem alegar falta de fontes; o texto de
vantagem só diz "sem vantagem" quando uma previsão registrada foi avaliada. Prova: 4/7 falhavam antes.

## Z5. Matriz antes/depois

| caso | antes | depois | teste |
|---|---|---|---|
| 1 reagendado confirmado com dados → previsível; fora de T-3h explica a espera | sem previsão; "evidência insuficiente" | campeão/ensemble/ML/Elo elegíveis; "Aguardando janela" | `engine/reschedule.test.ts`, `ml-dataset-reschedule.test.ts`, `publication-state.test.ts` |
| 2 CLOB 503/429/timeout/payload a T-30min; T-2h; Gamma; sem livro; iniciado | abstenção terminal | espera; recupera e grava 1 vez; prazo p8 só para leitura OK; nada após o início | `pregame-opinions-price-read.test.ts`, `market-data.server.test.ts` |
| 3 erro em cache; lote parcial | falha em cache 40 s como "sem livro" | sem cache de falha; motivos por jogo; jogo com livro grava | idem |
| 4 dossiê antigo + ledger válido | palpite some | palpite fica; linha inválida segue rejeitada | `recorded-insights-z2.test.ts` |
| 5 abstenção sem odd; 50/50; discordância | "Skippar"/"evidência insuficiente" | motivo próprio; sem alegar falta de fontes | `publication-state.test.ts`, `evidence-axes-z4.test.ts`, `pregame-insight.test.tsx` |
| 6 previsão não validada | "Modelo validado" | "Previsão do modelo · ainda não validado"; % de cobertura igual | `evidence-axes-z4.test.ts` |
| 7 candidato não registrado | "PALPITE: time" | "Candidato do modelo (não registrado)" | `pregame-insight.test.tsx` |
| 8 registros pré-jogo, imutáveis, odd real; guards TS = SQL | — | inalterado; gatilho 0177 = `confirmedReschedule` | `scripts/db-guards` (PGlite 249/0), suíte completa |

## Custo, limites, implantação e reversão

- Custo zero: nenhum serviço novo; +1 leitura de `/books` só quando um bloco falha; +2 campos JSON no select do ledger.
- **Ordem obrigatória:** merge #208 → #209 → #210 → este PR; **aplicar a migração 0177 (e a 0176) antes do
  deploy** (precisa da aprovação da dona); depois publicar. Sem a 0177 o gatilho recusa as linhas dos
  reagendados; `insertDrafts` agora isola e conta essas recusas (`refused`, `refusedByReason`) para não
  derrubar o lote dos outros jogos.
- Reversão: reverter o merge; o gatilho volta reaplicando a 0173. Nenhum dado gravado precisa ser desfeito.
- Pendências: ligar o runner; ajustar a consulta "modelo vs mercado" da rotina diária (já anotada);
  F02 (digest do dataset no snapshot do ML), F05 (purga do embargo dentro do calibrador), F03/F06 (testes
  de ordem do histórico e empate no V6); grupos 3 (F08–F15) e 4 nos próximos dias.
