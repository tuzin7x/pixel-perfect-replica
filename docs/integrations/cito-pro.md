# CitoAPI Pro: como ligar

Estado em 2026-11-09: **pronto, aguardando o plano**. Com `CITO_PRO_ENABLED` desligado nenhuma chamada Pro sai e o webhook responde 503. A única coisa que já roda no plano grátis é o vínculo de séries (seção 5).

## 1. O que comprar

A página de preços da Cito não tem um plano chamado "Pro+". Os planos são Free, Starter, **Pro (US$ 59/mês)**, Scale (US$ 100/mês) e Enterprise.

- O **Pro** já inclui tudo o que esta integração usa: webhooks com entrega ao vivo, odds e histórico de odds, dados ao vivo em tempo real e o arquivo completo de estatísticas por mapa.
- O add-on **Live WebSockets** (+US$ 15/mês) **não é necessário**. Esta integração usa só REST e webhook.

Fontes:
- https://citoapi.com/pricing/
- https://citoapi.com/docs/api/cs2/#plans
- https://citoapi.com/docs/webhooks/#webhook-plan-required

## 2. No dia da compra (lista exata)

1. Assinar o **Pro** em https://citoapi.com/signup/pro/. A chave atual (`CITO_API_KEY`) passa a ter o plano novo e não precisa ser trocada. Se a Cito gerar uma chave nova, troque o secret `CITO_API_KEY` no Lovable.
2. **Aplicar a migração** `drizzle/migrations/0100_cito_pro.sql` no Lovable. Ela termina com `NOTIFY pgrst, 'reload schema'`.
3. **Ligar a flag:** no Lovable, em Secrets, crie `CITO_PRO_ENABLED` com o valor `true`.
4. **Criar o webhook** no painel da Cito (https://citoapi.com/dashboard/webhooks/create/) com estes dados:
   - URL: `https://screenshot-to-story-504.lovable.app/api/public/webhooks/cito`
   - Eventos: `cs2.match.started`, `cs2.map.started`, `cs2.map.completed` e `cs2.match.completed`.
   - Sem filtros: em CS2, `league` é sempre `cs2`.

   Os eventos ao vivo (round, bomba, `score.updated`, `player.state_changed`) **não** devem ser assinados: o site os confirma e descarta. A conta tem limite de 5 webhooks.
5. **Copiar o segredo** que a Cito mostra **uma única vez** e guardá-lo no Lovable como secret `CITO_WEBHOOK_SECRET`. O segredo nunca deve ir para o chat nem para o código.
6. **Publicar o site** no Lovable, para que a rota nova e a flag entrem no ar.
7. **Enviar um teste** pelo painel da Cito (botão de teste do webhook) e abrir **Admin, seção "Cito Pro+"**. O que deve aparecer:
   - estado **Ativo**;
   - plano **PRO**;
   - "Último webhook" com o evento marcado "(teste)";
   - o checklist todo marcado.
8. Em até 15 minutos, o painel deve mostrar "Último vínculo: success", e "Odds observadas" deve subir nos jogos das próximas 48 h que têm mercado.

Para desligar tudo: apague `CITO_PRO_ENABLED` ou mude o valor para `false`. Para desligar também o vínculo diário: `CITO_LINK_DISABLED=1`.

## 3. Webhook: contrato documentado e o que o site faz

Fonte: https://citoapi.com/docs/webhooks/ e https://citoapi.com/docs/api/cs2/webhooks/.

**Assinatura:**
- `X-Cito-Signature` é o HMAC-SHA256 em hexadecimal do corpo **cru**, com o segredo do webhook. Não há prefixo.
- O site recalcula a partir dos bytes recebidos e compara em tempo constante (`citoSignatureValid`).
- O teste usa o vetor oficial da documentação: segredo `cito_test_secret_123`, assinatura `97db77f5…54171`.

**Contra replay:**
- A janela usa o `timestamp` de **dentro do corpo assinado**. O cabeçalho `X-Cito-Timestamp` não é assinado, por isso não é usado.
- Entrega normal: até 10 min de atraso, ou até 5 min no futuro.
- Catch-up e replay da Cito (`data.catch_up` / `data.replayed`, também assinados): até 7 dias.
- Fora disso, a resposta é 400.

**Idempotência:**
- O `id` do evento é igual em toda retentativa, replay e catch-up.
- `cito_webhook_events.event_id` é UNIQUE: uma repetição responde 200 `duplicate` e não processa de novo.

**Respostas:**

| Situação | Resposta |
|---|---|
| Recibo gravado | 202, e o vínculo roda em `waitUntil` |
| Duplicado ou evento não armazenado (ticks ao vivo) | 200 |
| Assinatura inválida | 401 |
| Corpo inválido ou velho | 400 |
| Flag desligada, segredo ausente ou falha ao gravar | 503 (a Cito tenta de novo) |

**Comportamento da Cito:**
- Sucesso é qualquer 2xx em até 10 s.
- São 3 tentativas por evento, com 1 s e 2 s de intervalo.
- Depois de 3 eventos falhos seguidos, a Cito pausa o envio por 1, 5, 15 e 30 min.
- Após 20 respostas permanentes seguidas (401/403/404/410), a Cito desliga o webhook.

**O que é gravado:** só id, evento, ids da Cito (série, mapa, time vencedor), número e nome do mapa, placar, horários e flags de teste, replay e catch-up. Nunca o payload inteiro.

## 4. Endpoints usados (cliente tipado em `src/lib/cito.server.ts`)

| Função | Endpoint | Uso |
|---|---|---|
| `citoUpcomingForLinking` | `GET /api/v1/cs2/matches/upcoming?limit=100` | Vínculo de séries; no Pro traz `odds[]` embutido (sem custo extra) |
| `citoProVeto` | `GET /api/v1/cs2/matches/{id}/veto` | Veto em ordem (ban, pick, decider, com o time) |
| `citoProMaps` | `GET /api/v1/cs2/matches/{id}/maps` | Mapas da série com a linha de cada jogador e o início e fim do mapa (1 requisição por série) |
| `citoProOdds` / `citoProOddsHistory` | `GET /api/v1/cs2/matches/{id}/odds`, `.../odds/history?market=h2h&since=` | Preço atual e movimento da linha (Pro) |
| `citoProMatch` | `GET /api/v1/cs2/matches/{id}` | Uma série (status, início, veto) |

Fontes:
- https://citoapi.com/docs/api/cs2/matches/
- https://citoapi.com/docs/api/cs2/odds/

**Não usado de propósito:** `/lineup-stats`. Seus números são calculados na data da consulta, não na data do jogo (regra do AGENTS.md); a forma por jogador é reconstruída a partir das linhas por mapa.

**Limites** (https://citoapi.com/docs/rate-limits/):
- Pro: 250.000 requisições por período de 30 dias e 100/min publicadas. Só o teto de segurança de 1.200/min é aplicado.
- No máximo 12 requisições em paralelo.
- Todo 429 traz `Retry-After`.
- `GET /api/v1/health` não conta como requisição.

**Proteções do cliente:**
- Flag verificada antes de qualquer `fetch`.
- No máximo 90/min por isolate.
- Pausa até o `Retry-After` depois de um 429.
- Uma única nova tentativa depois de 1 s em erro de rede ou 5xx.
- Reserva mensal falha fechada quando o restante é desconhecido. A coleta Pro para abaixo de 100 restantes; o vínculo, abaixo de 20.
- A cota vem dos cabeçalhos `X-RateLimit-Monthly-*` e do `/health`.

**Orçamento por execução do job de pesquisa (a cada ~5 min):**
- 1 leitura do calendário (a cada 15 min com Pro);
- até 4 vetos, cada série consultada no máximo a cada 30 min (até 12 vezes na janela);
- até 4 séries de estatísticas.

Estimativa no pior caso, com ~100 séries por dia: ~1.200 vetos/dia + ~200 estatísticas/dia + 96 calendários/dia, cerca de 45 mil requisições por mês (~18% do Pro). Na prática o veto para de ser consultado quando é aceito.

## 5. Vínculo de séries (já roda no plano grátis)

Aprovado pela dona em 2026-11-09. O passo `cito_vinculo` do job de pesquisa faz o seguinte:
- lê `/cs2/matches/upcoming` no máximo **1 vez por dia** no grátis (a cada 15 min com Pro);
- casa as séries com `engine/cito-link.ts` (nome único ou 2+ séries coincidentes; depois exatamente uma partida nossa em ±6 h, senão em ±36 h; ambiguidade nunca vincula);
- grava **só o id da série** em `external_ids` (`source_id = 'cito'`, com `source_url` e `fetched_at`). O identificador é o mínimo para casar e não carrega conteúdo licenciado;
- desliga sozinho abaixo de 20 requisições mensais restantes;
- nunca reaponta um vínculo existente.

## 6. Coletor Pro (passo `cito_pro`, só com a flag ligada e chave Pro)

Roda dentro do job de pesquisa, que ocupa a vaga da fila de jobs pesados (`job-queue.server.ts`).

**Odds:** as cotações embutidas no calendário vão para `cito_odds_observations`, mas só em partidas vinculadas das próximas 48 h que têm mercado na Polymarket. Antes de gravar:
- a orientação (`swapped`) é a do vínculo desta execução;
- o trigger recusa jogo que já começou e cotação com horário futuro.

**Veto (`cito_series_vetoes`):**
- é consultado de T-2 h a T+4 h, até um ser aceito;
- é gravado como observação datada: `known_at` é o relógio do servidor quando **nós** vimos o veto.

A guarda `vetoAcceptance` exige:
- série ao vivo ou encerrada, ou um horário de anúncio explícito do provedor;
- time em todo ban e pick (o decider, que sobra pela regra, pode vir sem time);
- só os dois times da série;
- nenhum mapa repetido;
- pelo menos um ban e um pick.

Motivo: o placeholder de `/matches/upcoming` vem com `vetoStatus: "complete"` dias antes, só "pick", `teamId` nulo e mapa repetido. Ele nunca passa.

**Estatística por mapa (`cito_map_player_stats`):**
- coletada de partidas vinculadas encerradas há 1 h a 14 dias, com prioridade para times que jogam nas próximas 48 h;
- só a linha daquele mapa: kills, deaths, assists, ADR, KAST, rating, HS, first kills e first deaths;
- os objetos aninhados `player`/`team` (rating de carreira, ranking atual) são descartados;
- qualquer leitura em `t` usa `citoLinesAsOf` (`fetched_at <= t` e início da série + 24 h <= `t`).

Nenhum dado destes entra em palpite, filtro, banca ou modelo. Os testes pré-registrados estão em `docs/agents/diario-decisoes.md` (2026-11-09, Cito Pro).

## 7. Licença

Termos lidos em 2026-11-09: https://citoapi.com/terms/.

**Permitido:**
- uso interno;
- análise e pesquisa;
- ferramentas para apostador individual (modelos, comparação de odds);
- cache local ("Cache responses when possible", na página de limites).

**Proibido:**
- redistribuir os dados como feed ou API;
- revender;
- construir serviço concorrente;
- usar por ou para casa de apostas, exchange ou operador.

A Cito também avisa que é agregador independente e não vende dado "betting-grade".

**Decisão do 7x:**
- as tabelas são só de admin e guardam só ids e campos factuais necessários aos testes;
- nunca o payload inteiro, fotos, skins ou nomes além dos times usados no vínculo;
- nada é exportado nem aparece em página pública;
- se a dona for usar o site como produto comercial, o plano pago cobre o uso comercial do serviço, mas **não** os direitos de terceiros (ligas, Valve).

## 8. O que ainda depende de confirmar com dado real

- **Semântica de `timestamp`:** a página geral diz "quando a entrega foi enviada"; a tabela de campos de CS2 diz "quando o evento aconteceu". A janela de 10 min cobre os dois casos na entrega normal. Se um catch-up chegar sem `data.catch_up`, ele seria recusado com 400. Confira no log de entregas da Cito depois da primeira pausa.
- **Formato do veto:**
  - os nomes das ações além de `ban`/`pick` (o parser aceita `decider`, `left_over`, `leftover`, `remaining` e `remove`);
  - se o decider vem com `teamId` nulo;
  - se existe algum campo de horário de anúncio (o parser procura `vetoAnnouncedAt`, `vetoCompletedAt` e `vetoUpdatedAt`).

  Hoje, sem esse campo, só vetos de séries ao vivo ou encerradas entram.
- **Odds:** a Cito documenta as odds de CS2 como `provider: "prediction_market"`, provavelmente a própria Polymarket. Nesse caso o teste (c) "casa sharp contra soft" não tem casa tradicional para comparar e fica bloqueado. O provedor é gravado para mostrar isso.
- **Tamanho do segredo:** o site exige pelo menos 16 caracteres; o tamanho real não é documentado.
- **`/matches/{id}/maps`:** a documentação mostra `startedAt`/`endedAt` e `playerStats` por mapa. Se `playerStats` vier vazio logo após o jogo ("not_yet_indexed"), o coletor tenta de novo depois de 2 h.
