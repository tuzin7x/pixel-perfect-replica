# Dados gratuitos de veto, mapas e jogadores: o que existe, medido (2026-11-14)

Revisão da r6, item 5. Este documento corrige a seção "dependências reais" do relatório da missão de desempenho.

Escopo: só medição e código lido, com SELECTs somente leitura em 14/11 ~20h30Z. Nada foi contratado, ligado ou alterado. Nenhuma recomendação de compra.

## O que já existe

### CitoAPI, coletor gratuito de veto (`runCitoFreeVeto`)
- **Dado:** passos do veto da série (`cito_series_vetoes`: picks e bans, `provider_announced_at`, `known_at`).
- **Vínculo:** `external_ids` (fonte `cito`, entidade `match`), pelo job diário `cito_link` no plano FREE. São 44 dos 268 jogos finalizados nos últimos 7 dias, ~16%. Há 60 vínculos no total.
- **Cobertura:** **0 vetos gravados.**
  - De 10/11 a 14/11 houve 6 execuções: 5 tentativas de veto, todas recusadas como `not_announced`, e 1 leitura de estatística.
- **Momento:** a 1ª tentativa é de 2 a 12 min antes do início; a nova tentativa, de 15 a 45 min depois (`freeVetoDue`).
- **Cota:** contador mensal de 74 → 63 entre 10/11 e 14/11 (vínculo + coletor).
  - Reserva de 30 requisições.
  - Orçamento diário = (restante − 30) ÷ dias até a renovação, entre 1 e 12. Hoje dá 1 a 2 por dia.
- **Uso atual:** só avaliação (R50).

### Liquipedia: mapas e veto por frequência
- **Dado:** resultados por mapa (`liquipedia_map_results`).
  - Os mapas recentes alimentam as variáveis de mapa das famílias ML v2: janela de 90 dias nas variáveis, embargo de 24 h, `known_at` = coleta.
  - O "veto provável por frequência" é só exibição (R09).
- **Vínculo:** nomes da Liquipedia para `team_aliases` / `liquipediaTeamKey`.
- **Cobertura** (274 jogos com previsão `lgbm_v2` em 7 dias, janela de 90 dias):

  | | Os dois times com ≥ 8 mapas | Algum time com 0 mapas |
  |---|---|---|
  | Todos (274) | 127 (46%) | 113 (41%) |
  | S | 3/3 | — |
  | B | 3/4 | — |
  | C | 63/84 (75%) | — |
  | D | 58/183 (32%) | 96/183 |

  O veto por frequência exige ≥ 8 mapas por time (`PROBABLE_VETO_MIN_MAPS`). A tela usa a mesma janela de 90 dias (`MAP_STATS_DAYS`), mas sem o embargo de 24 h do ML, então se qualifica ~46% ou pouco mais.
- **Frescor:** dos 402 mapas jogados nos 7 dias até ontem, só 13 (3%) foram coletados em até 24 h e 148 (37%) em até 72 h.
  - Mediana entre jogar e coletar nos últimos 14 dias: 164,6 h (o backfill puxa a mediana).
  - Com o embargo, os mapas dos últimos dias quase nunca aparecem numa previsão prospectiva.
- **Limites:** ≤ 4 requisições por execução e intervalo ≥ 2 s (R09).
- **Uso atual:** variáveis do ML v2 e sombras de mapas. O veto por frequência nunca entra em modelo.

### FACEIT
- **Dados:**
  - Webhooks (`faceit_match_observations`, desde 11/11): 5 505 observações de ligas ESEA/ECL (EU Entry A/B/C, Advanced, ECL Cups).
  - Identidades de jogador: 477 (`external_ids`).
  - Coleta de forma de jogadores no runner da dona: 14 833 jogos ESEA/ECL, lidos pela ação `faceit` do site.
- **Vínculo com nossos jogos:** 53 observações em 25 jogos (14 do tier C e 11 do D), por `names_time` ou `roster_overlap`. Na semana, os jogos com previsão foram 274: ~9%.
- **Credencial:** o servidor já usa `FACEIT_API_KEY` (só o nome conferido) na verificação dos webhooks e na leitura de pesquisa. **Não falta chave para o que existe.**
- **Valor medido:**
  - Teste retrospectivo pré-registrado: forma dos jogadores no LightGBM v1, −0,0090 de log loss (IC95 −0,019 a +0,001). **Reprovado no critério** (diário de 11/11).
  - Sombra prospectiva `lgbm-players-v1` contra a base: 31 jogos (26 liquidados), todos gravados **antes** da correção do dataset. Na coorte pós-correção há 0 até agora (emenda abaixo).

### OddsPapi
Escopo atual é preço, para fechamento e CLV (R51). Não traz veto.

## Correções do relatório anterior
- **"Veto exige pagamento" estava errado.** O coletor gratuito existe. A cobertura medida é 0 por três razões:
  - **momento:** o veto ainda não estava anunciado de 2 a 12 min antes do início;
  - **orçamento:** 1 a 2 pedidos por dia;
  - **vínculo:** só ~16% dos jogos estão ligados à Cito.

  Além disso, um veto conhecido só perto do início **não pode informar um palpite gravado entre T-3h e T-1h** (p9/p10), em qualquer plano. Abates e bomba ao vivo continuam sem fonte gratuita autorizada (R52); isso não muda.
- **"Faltam credenciais FACEIT" estava errado.** A chave existe no servidor. O limite real é a cobertura: os dados são de ESEA/ECL e ligam ~9% dos nossos jogos da semana. O único teste pré-registrado de valor foi reprovado. **Uma chave a mais não garante estatística útil ao modelo.**
- **CitoAPI Pro:** sem recomendação. Antes de qualquer gasto, a pergunta precisa de uma hipótese de valor incremental e de um experimento (abaixo). Nada foi contratado.

## Experimentos possíveis, custo zero, sempre em sombra (decisão da dona)

| # | Pergunta | Desenho | Métrica | Amostra |
|---|---|---|---|---|
| E1 | O veto sai cedo o bastante para um palpite? | Só medição: com a cota gratuita, ler o veto **depois** do início (quando já existe) e registrar `provider_announced_at` | Fração de vetos anunciados ≥ 1 h antes do início | ~30 vetos (≈ 3 a 4 semanas no ritmo atual). Se ficar perto de 0, veto pré-jogo é inviável em qualquer plano |
| E2 | Mapas ajudam onde existem? | Coorte r6 pós-correção (`post-fix-cohort.ts`), `lgbm_v2` contra o Elo k24, só jogos com os dois times ≥ 8 mapas | Δ log loss pareado, bootstrap B = 20 000, α = 0,025 | ~300 pares (EP do Δ ≈ 0,008; detecta ~−0,015) |
| E3 | Mapas mais frescos mudam algo? | Só medição: em cada previsão, quantos mapas dos 7 dias anteriores ainda não estavam coletados (`known_at` > gravação) | Fração de jogos afetados por tier | 1 semana de previsões |
| E4 | Forma de jogadores tem valor prospectivo? | Pré-registro de 11/11, só linhas pós-correção nos dois braços (emenda) | Δ log loss pareado contra a própria base | 300 pares |

O E1 e o E3 exigem mudanças pequenas de medição, que precisam do sim da dona. O E2 e o E4 só leem o que já é gravado. Nenhum vira palpite, gate ou política sem pré-registro próprio e decisão da dona (R04/R23/R27/R50).
