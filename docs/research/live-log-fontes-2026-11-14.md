# Live Log CS2 — fontes, permissões e alcance (verificação de 2026-11-14)

Pedido da dona: painel de acontecimentos ao vivo (abates, bomba, rounds), inspirado no Live Log da Polymarket. A integração tinha de ser confiável e com custo adicional zero. Base: main `52c7a1a`. Verificação somente leitura feita em 14/11 entre ~13h00 e ~13h20 UTC.

## Conclusão
**Não existe hoje fonte documentada, autorizada e gratuita de eventos dentro do jogo (abate, plantar ou desarmar a C4) para CS2.** Por isso **não foi construído Live Log de abates**: nenhum conector finge estar ativo e nada é estimado a partir do placar. Entregue, conforme o critério da dona, **só o painel "Acompanhamento ao vivo"**, com o estado esportivo oficial da série vinculada:
- mapas da série e mapa atual;
- rounds do mapa atual, quando a fonte publica;
- ao vivo ou encerrado;
- as mudanças observadas enquanto a página está aberta.

Regra R52.

## Matriz

| Campo/evento | Fonte/API | Payload documentado / observado | Cobertura CS2 | Direito de uso | Credencial | Custo |
|---|---|---|---|---|---|---|
| Abate, plantar/desarmar C4, fim de round com motivo | Polymarket Sports WS (`wss://sports-api.polymarket.com/ws`) | Doc: só `slug`, `live`, `ended`, `score`, `period`, `elapsed`, `last_update`, `finished_timestamp`, `turn` (NFL). Nenhum tipo de abate/bomba. Amostras da dona: sem esses eventos. | Não comprovada (nem documentada) | — | nenhuma | 0 |
| idem | GRID Live API/WebSocket (plano "Media") | Documentado comercialmente | Sim (oficial) | Só por contrato, "availability scoped per agreement". O antigo `/open-access` redireciona para `/plans` (sem plano gratuito público). Produto ligado a palpites/odds exige acordo próprio. | chave (`GRID_API_KEY` não usada) | sob consulta ("Talk to Sales") |
| idem | PandaScore Live Basic/Pro (play-by-play) | Documentado | Sim | Página de preços: os planos de estatística são "only available to customers with non betting-related usage"; para uso de previsão, contato comercial | chave atual = plano grátis | Live Basic a partir de 1000 €/mês por jogo; play-by-play no Pro |
| idem | CitoAPI Pro | — | — | Fora do escopo por decisão da dona (R50) | — | — |
| Placar de mapas da série | Gamma `GET /events/{id}` (`score` segmento 2) | Doc: `score`, `period`, `live`, `ended`, `elapsed` no Event; `gameId` no Market. Observado: `"3-4\|1-0\|Bo3"` | **Verificado**: 11 séries encerradas batem com os resultados oficiais do nosso banco, na ordem `teams[0]`–`teams[1]`. FURIA x Falcons ao vivo bate com o PandaScore (1–0). | API pública documentada; os Termos (14/11) proíbem raspar o site e o uso ou redistribuição dos dados por "Capital Market Client"/"market data distributor"; uso pessoal e privado via API não é vedado no texto. Brasil está na lista geobloqueada só para ordens (close-only), e o 7x não negocia. | nenhuma | 0 |
| Mapa atual | Gamma `period` | `"2/3"` (`"0/3"` antes do 1º mapa) | Verificado (série BO3 e BO1 `1/1`) | idem | nenhuma | 0 |
| Rounds do mapa atual | Gamma `score` segmento 1 | `"3-4"` → `"6-4"` → `"7-4"` (`updatedAt` 13:05:53) → `"7-5"` (13:08:56), +1 por vez | **Parcial**: só algumas séries (ex.: BLAST Rivals). `"000-000"` aparece até em jogos ao vivo e significa *sem dado de round*, não 0-0 | idem | nenhuma | 0 |
| Ao vivo / encerrado | Gamma `live`, `ended` | booleanos | Verificado. **Encerrado com mapas 0-0 = cancelado** (ALKA x Low Cortisol: `"000-000\|0-0\|Bo3"` encerrado; no banco, `cancelled`). Nunca vira resultado. | idem | nenhuma | 0 |
| Os mesmos campos, em tempo real | Polymarket Sports WS | Doc: `slug`, `score`, `period`, `live`, `ended`, `last_update`. **Real (captura de 10 min em 14/11, run 43600206275 no runner da dona):** `{gameId, leagueAbbreviation:"cs2", homeTeam, awayTeam, status:"running", score, period, live, ended}`, sem `slug`, sem `last_update` e sem "ping" em texto (o ping é de protocolo e o navegador responde sozinho). | **Verificado em 7 séries CS2 ao vivo:** `gameId` igual ao do evento da Gamma, `homeTeam` = `teams[0]`, mesmo placar e mesmo período; cada jogo é reenviado a cada ~20 s; no fim do mapa os rounds viram `000-000` antes de o placar de mapas subir. Em 2 dos 7 jogos, um time tem outro nome ("Hype Tech" × "ex-Zero Tenacity"; "Team WorldEdit" × "WorldEdit Club"). Valorant e Dota usam a mesma gramática; quem separa é o `gameId`. | idem (canal público documentado, sem autenticação) | nenhuma | 0; volume medido: ~58 mensagens e ~10 KB por minuto (≈ 0,6 MB/h) |
| Identidade cruzada | Gamma Market `gameId` (série) = Event `gameId` | `"1762448"` (string no mercado, número no evento); mercados de mapa têm ids próprios (`236653`, `236654`) | Verificado no evento de referência | — | — | — |

Outras observações:
- **Cache da Gamma:** `cache-control: public, max-age=300` e CORS `*`. Cada URL fica em cache até ~5 min. Exemplos: a consulta por slug ficou em 6-4 por mais de 3 min enquanto `/events/{id}` já mostrava 7-4 e 7-5, e uma leitura da listagem ainda trazia 5-4. Por isso o painel ordena pelo `updatedAt` da fonte (uma leitura mais velha é ignorada) e diz que a consulta pode atrasar até ~5 min. Não há quebra de cache: seria forçar a origem deles.
- **Limites:** nenhum limite documentado para o WS. Gamma `/events` permite 500 requisições a cada 10 s por IP; uma leitura a cada 45 s por página aberta fica muito abaixo disso. Cada leitura tem ~15 KB comprimidos, cerca de 1,2 MB por hora com a página aberta.

## O que foi implementado (PR desta tarefa)
- `src/lib/polymarket/sports-live.ts` (puro): gramática estrita do placar CS2, identidade, orientação pelos times, redutor e rótulo de frescor.
  - Identidade: evento, slug, `gameId` oficial, formato e times contra os rótulos do mercado vinculado.
  - Redutor: ordena pela versão da fonte. Round só quando um lado sobe 1; salto vira lacuna; queda vira correção; fim de mapa e fim da série; limite de 60 linhas.
- `src/lib/polymarket/sports-live-socket.ts`: uma conexão do Sports WS por página.
  - Sem mensagem de inscrição, "pong" ao "ping", watchdog de 20 s.
  - Backoff com jitter até 60 s, no máximo 8 falhas seguidas.
  - Fecha 15 s depois de a aba ficar oculta.
  - Pré-filtro antes do `JSON.parse`; descarta quadros acima de 16 KB.
  - Orçamento de 256 KB ou 1 500 quadros por minuto; acima disso, fecha na visita.
- `src/lib/polymarket/use-sports-live.ts`: leitura da Gamma a cada 45 s com `no-store`, só com a página visível. O WS só é aplicado depois da identidade verificada. Fica em memória, sem React Query (nada vai para o cache persistido de 24 h) e para no fim da série ou com vínculo inválido.
- `src/components/match-live-status.tsx`: painel "Acompanhamento ao vivo" na página da partida, só para partida ao vivo ou já na hora de começar.
  - Estados claros: sem fonte, aguardando, consulta periódica, tempo real, atrasado, erro, encerrada e vínculo que não confere.
  - Log com rolagem automática pausável e botão "N novas".
  - Acessibilidade: `role=log` sem anúncio linha a linha; só o placar é `aria-live=polite`.
  - Testado a 360 px, sem rolagem horizontal, e por teclado.
- `market-data.ts`/`ws-market.ts`: o vínculo leva o `gameId` oficial do mercado da **série** (nunca o de mapa).
- Nada é gravado: sem migration, sem `external_ids`, sem tabela. Rollback: remover a linha que monta `<MatchLiveStatus>` em `match-live-workspace.tsx`.

## Isolamento
O painel é só exibição. Não muda:
- o time escolhido, as probabilidades, a política, os limiares ou os modelos;
- opinions, forecasts, resultados oficiais, a liquidação, o WinRate ou `winner_team_id`.

O `ended` do feed nunca liquida nada, e os eventos esportivos nunca entram no livro CLOB (teste). **Não há ganho de acerto:** o painel não melhora a previsão.

## Para ter "Live Log" de verdade (decisão da dona)
1. **Abates e bomba:** só com contrato GRID (oficial; uso ligado a apostas exige acordo próprio; preço sob consulta) ou PandaScore Live Pro (≥ 1000 €/mês por jogo + contato comercial para uso de previsão). Ambos são custo novo e precisam de autorização (R00). Nada foi contratado.
2. **Contrato real do Sports WS: confirmado** pela captura de 10 min de 14/11 (pedido da dona, antes do merge; modo manual `sports-capture` do `cs2-ml.yml`, só no runner próprio). O que mudou no código por causa dela:
   - **Nomes:** basta um lado reconhecido na ordem do evento; qualquer sinal de ordem trocada é recusado.
   - **Watchdog:** 60 s, porque não chega ping de texto.
   - **Canal manda:** enquanto o canal entrega o jogo (mensagem há menos de 1 min), a leitura REST em cache não o sobrescreve e cai para uma a cada 3 min.
   - **Texto:** `000-000` na tela agora diz "fim de mapa ou sem cobertura".
   - **Testes:** usam as mensagens reais.
   - **Orçamento:** 256 KB ou 1 500 mensagens/min fica ~25× acima do medido.
   - **Reprodução:** `node scripts/research/sports-ws-capture.mjs 600 > sports-ws.json` (Node 22+ ou Bun, só leitura).
