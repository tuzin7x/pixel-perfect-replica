# Diário de decisões do 7x

Só se acrescenta; nunca se reescreve o passado (`docs/agents/padrao-de-conduta.md`, seção 1).
Formato: data, quem decidiu, decisão, evidência (com n e IC95 e onde reproduzir), alternativa descartada e por quê.

## 2026-11-08: dono / Claude
- **Decisão:** direção de apostas de valor no pré-jogo; o produto é privado; a odd pode entrar numa faixa separada; modo papel até 150 apostas com CLV positivo.
- **Evidência:** nenhum modelo bate o fechamento da Polymarket (log loss 0,56–0,62 contra cerca de 0,49 do mercado; 53–91 jogos pareados); misturar qualquer peso de modelo com o mercado piorou o log loss em todos os modelos testados; a abertura (cerca de 11h e meia antes) foi só um pouco pior que o fechamento (0,508 contra 0,494; 63 jogos). Consultas nesta sessão sobre `shadow_forecasts`, `market_kickoff_snapshots` e `polymarket_odds_ticks`.
- **Descartado:** apostar com os modelos atuais (sem vantagem medida) e o bot ao vivo por enquanto (vantagem por velocidade improvável: a Cito grátis declarava 60 s de atraso e entregou dado com 5 min; os spreads ao vivo da Polymarket eram de 1 a 2 centavos).
- **Incerteza:** amostras pequenas; a diferença para o mercado (cerca de 0,08 de log loss) é grande demais para ser ruído, mas a conclusão vale para *estes* modelos, não para modelos com dados novos.

## 2026-11-09: dono / Claude (higiene de palpites)
- **Decisão 1, portão de amostra nos tiers ML e ensemble:** cada time precisa de pelo menos 5 séries e pelo menos 2 nos últimos 90 dias (mesmo critério do moderado; `engine/sample-gate.ts`). Sem isso, abstenção.
  - **Evidência:** Analista Esportivo, 03–08/11: ML com time abaixo de 5 séries teve 4V–6L; com amostra suficiente, 8V–1L. Corte exploratório, sem correção para testes múltiplos.
  - **Descartado:** manter os palpites de times sem histórico.
- **Decisão 2, versão exibida e usada pelo ML:** campeão; senão, o desafiante LightGBM mais recente. Deixa de ser escolhida pela nota de teste.
  - **Evidência:** Auditor e Cientista Quantitativo apontaram que escolher pela nota de teste a cada retreino diário reaproveita o teste e infla o resultado.
- **Pré-registro dos limiares em vigor:** mudar qualquer um é hipótese nova, testada em dado novo.
  - **Palpites:** validado ≥ 58% com 2+ barras; moderado ≥ 60% com 5 séries e 2 em 90 dias; consenso Elo ≥ 60% + V6 ≥ 65%; filtro de concordância ensemble ≥ 55%; ML ≥ 60%; ensemble ≥ 65%; portão de amostra 5/2.
  - **Apostas:** valor ≥ 3% no ask; spread ≤ 0,10; bancas com odd ≥ 1,50, agressiva com máx(US$ 10; 20% do disponível), controlada com 1/4 de Kelly até 2%.
- **Incerteza:** as regras vêm de amostras pequenas. Serão julgadas prospectivamente por log loss contra o fechamento e por CLV.

## 2026-11-09 (tarde): dono / Claude, a partir das reavaliações dos agentes
O dono pediu que se fizesse tudo o que os agentes indicassem até a nota de execução chegar a 10.
- **Decisão 1, entrada do livro de papel:** o preço vem do livro da Polymarket lido no momento do registro (`live_book`, com o tamanho no ask). Se não houver, vale um tick de no máximo 30 min. A cotação congelada junto com o palpite deixa de ser usada. A migração 0041 recusa livro com mais de 30 min.
  - **Evidência:** Gestor de Banca e Auditor. A cotação congelada tinha de 6 a 17 h quando a entrada foi gravada.
- **Decisão 2, regras para uma entrada contar como aposta (`would_bet`):** valor ≥ 3% no ask, spread ≤ 0,05 e modelo a no máximo 15 pp do preço justo do mercado. Fora disso, a entrada é registrada com `flag` e Kelly 0.
  - **HIPÓTESE POST HOC:** os 15 pp foram escolhidos depois de ver que o bot fez 7V–7L quando discordava do mercado por mais que isso (n = 14, sem correção). Também o 0,05 de spread foi fixado sem teste prévio. As duas regras serão julgadas por CLV em dado novo; nenhuma conta como evidência.
- **Decisão 3, bancas v2 (as v1 ficam arquivadas: sem apostas novas, as abertas liquidam):**
  - **Regras comuns:** só entrada de livro ao vivo com tamanho conhecido e no máximo 30 min de idade; stake nunca acima de tamanho × ask.
  - `agressiva-v2`: máx(US$ 10; 20% do disponível), com no máximo 50% do saldo em jogo.
  - `controlada-v2`: só entradas `would_bet`; 1/4 de Kelly até 2%; teto de 6% do saldo por dia de início (UTC).
  - **Evidência:** Gestor de Banca. Das 5 apostas de cada banca v1, 4 usavam entradas que as regras atuais recusariam, e a agressiva estava com 100% do saldo em jogo. A migração 0042 bloqueia isso no banco.
- **Decisão 4, CLV:**
  - Só conta como evidência a entrada `live_book`, com preço justo registrado e resultado diferente de void. É o mesmo filtro no banner e nas bancas.
  - O contador das 150 usa as entradas `would_bet` válidas.
  - O fechamento exige um tick posterior à entrada e no máximo 30 min antes do início real. Jogo cancelado ou adiado nunca fecha.
  - O CLV do livro de papel é ask → meio do livro (conservador, porque embute meio spread). O do painel admin (`pickClvFromTicks`) é meio → meio (movimento do preço justo). Os rótulos dizem qual é qual.
- **Decisão 5, versão da regra de palpite:** cada registro novo grava `inputs.policyVersion = "p3-2026-11-09"`. As abstenções passam a ser congeladas a partir de T-3h (antes era T-1h), e o ML passa a ser disparado quando o predict tem mais de 55 min.
- **Incerteza:** nada disso cria vantagem. As regras só limpam a medição. A nota de resultado depende de 150 apostas válidas com CLV médio e IC95 > 0. No ritmo atual, de cerca de 3 a 8 por dia, isso leva de 3 a 7 semanas.
- **Ajuste (auditor, rodada 3):** `kelly_stake` passa a ser 0 em toda entrada que não é aposta (`would_bet = false`). Antes, entradas com valor entre 0 e 3% gravavam um Kelly positivo, o que confundia a auditoria. A banca controlada v2 já exigia `would_bet`. O contador do banner passa a mostrar apostas com CLV fechado / 150.

## 2026-11-09 (tarde, rodada 3): dono / Claude, a partir do Cientista Quantitativo
- **Decisão (política p4):** o tier ML passa a usar a PRIMEIRA previsão que a família do ML gravou antes do início, qualquer que seja a versão. Antes usava a da versão exibida, que muda a cada retreino diário. Com isso havia várias chances de passar dos 60%: em 4 de 30 palpites ML, uma previsão LightGBM anterior estava abaixo de 60%.
  - **Evidência:** auditoria do Cientista Quantitativo. Os 4 de 30 são um limite superior, porque incluem versões de outras famílias.
  - **Efeito esperado:** menos palpites ML, e a probabilidade congelada deixa de ficar enviesada para cima. Será julgado prospectivamente pela calibração do grupo "Palpite ML".
- **Avaliação contra o mercado (só avaliação):** o evaluate do ML reporta, por família, `vsMarket`: a diferença de log loss contra o preço sem margem do kickoff, com IC95 pareado. O preço de mercado vai no dataset só para o evaluate; a CLI remove esse dado antes do train e do predict. Odds nunca alimentam o modelo.

## 2026-11-09 (~11h UTC): Cientista Quantitativo (pré-registro, antes de ler o teste)
- **Hipótese:** algum modelo gravado antes do jogo melhora o preço de fechamento da Polymarket quando entra só como correção do mercado: `p = sigmoid(logit(m) + β·(logit(modelo) − logit(m)))`, com `m` = preço justo sem margem (meios do livro normalizados). Versão `market-correction-v1/beta-l2-noint` (`src/lib/engine/market-correction.ts`).
- **Dados:** jogos encerrados com fechamento (último livro negociável com bid e ask nos dois lados, spread ≤ 0,10, até 6 h antes e antes do início) e previsão gravada antes do início. Fixture `scripts/research/fixtures/market-correction-2026-11-09.json` (105 jogos, 05–09/11, md5 das linhas 99a4f4b33dd7136edb05ca32a6b462b9). 13 modelos: elo, v5, v6, v7, glicko, ensemble, map-v1, map-v2, as 4 famílias de ML (versão mais nova antes do início) e a probabilidade do palpite oficial (`pregame_opinions`).
- **Parâmetros declarados agora:** sem intercepto (o lado 1 é arbitrário); probabilidades limitadas a [0,01; 0,99]; L2 `(λ/2)·β²` sobre a soma do log loss, λ escolhido na validação na grade {0,25; 1; 4; 16; 64} (empate → λ maior); divisão cronológica global 60/20/20 (63/21/21 jogos), igual para todos os modelos.
- **Regra β = 0 (EV 0):** β só fica se (a) o ajuste no treino melhorar o log loss da validação contra o mercado, (b) n do ajuste ≥ 30 e (c) no ajuste final (treino + validação) β > 0 com z de Wald ≥ 3,03 (Bonferroni 0,05/13, bilateral). Senão β = 0 e a probabilidade é o próprio mercado.
- **Teste:** lido uma vez. Métrica: Δ log loss (corrigido − mercado) com IC95 por bootstrap pareado (B = 10.000, semente 20261109). n de teste < 30 = "inconclusivo". Diagnóstico secundário sem poder de decisão: o β não filtrado aplicado ao teste.

## 2026-11-09 (~11h UTC): Cientista Quantitativo (resultado do teste lido uma vez)
- **Decisão:** sem vantagem. Nenhum modelo gravado antes do jogo melhora o fechamento da Polymarket como correção do mercado. A faixa de apostas de valor deve usar β = 0, ou seja, devolver o próprio mercado (EV 0) para todos os modelos atuais. `market-correction-v1` fica só como ferramenta de pesquisa e não entra em pick nem em aposta.
- **Evidência:**
  - Amostra: 105 jogos (05–09/11), divisão 63/21/21, teste de 08/11 09:11 a 09/11 09:07 UTC.
  - **β:** todo β̂ saiu negativo no ajuste em treino + validação, de −0,02 a −0,57, sem nenhum significativo (|z| ≤ 1,56). Por isso o portão zerou todos, e o log loss do corrigido ficou igual ao do mercado (0,539 nos jogos com Elo).
  - **Modelo puro contra o mercado no teste:** pior em 13 de 13 modelos (ex.: Elo 0,602 contra 0,539, Δ +0,063 [−0,045; +0,167]; ensemble 0,565, Δ +0,026 [−0,055; +0,099]), mas nenhum IC95 isolado exclui o zero com n = 21.
  - **Reprodução:** `bunx tsx scripts/research/market-correction-study.ts` sobre `scripts/research/fixtures/market-correction-2026-11-09.json` (md5 das linhas 99a4f4b3…). Relatório em `docs/research/market-correction.md`.
- **Descartado:** usar o β̂ cru, porque é negativo e não significativo, e "apostar contra o modelo" seria ajuste a ruído. Também foi descartado reabrir o teste com outra grade ou outra regra: isso seria uma hipótese nova, a testar em dado posterior a 09/11.
- **Incerteza:** n de teste = 21 (7 nos modelos de mapa). Para detectar um ganho de 0,01 de log loss seriam necessários cerca de 800 jogos pareados (estimativa normal). O resultado vale para estes modelos de rating. Informação nova (veto, escalação, forma por mapa as-of) precisa do próprio teste contra o fechamento.

## 2026-11-09 (~12h UTC): dono / Claude, a partir do Cientista Quantitativo (rodada 3)
- **Decisão:** as versões de ML treinadas a partir de agora usam o calibrador fora da amostra (`calib: "oof"`).
  - **Como funciona:** é uma calibração Platt em janela crescente sobre os últimos 40% do histórico, dividida em 4 blocos. Cada bloco é previsto por um modelo treinado só com os jogos anteriores a ele.
  - **Antes:** a calibração era ajustada sobre o modelo treinado em 80% e aplicada ao modelo treinado em 100%.
  - **Versões antigas:** continuam com o calibrador antigo (holdout). A configuração entra no hash, então a versão nova tem nome novo.
- **Por quê:** o calibrador antigo vinha de outro modelo, não do que faz a previsão, e só usava um corte de 20%. O OOF usa mais pontos, todos fora da amostra e sem informação futura (testado em `ml/tests/test_pipeline.py`).
- **Como julgar:** é hipótese nova. Será comparada prospectivamente com as versões holdout da mesma família (ECE e log loss) e contra o mercado (`vsMarket`). Não muda nenhum limiar de palpite.
- **Painel admin:** a tabela por família mostra Δ contra o Elo e Δ contra o mercado, com IC95.

## 2026-11-09 (~12h30 UTC): dono / Claude, a partir do Cientista Quantitativo (rodada 4)
- **Política p5 (pré-registro):** a família exibida do ML fica fixa em `lgbm_v2` (`ML_DISPLAY_FAMILY`) até existir um campeão. Num dia sem versão registrada dessa família, o tier ML se abstém em vez de trocar de família. Isso fecha outra porta de múltiplas chances de passar dos 60%.
- **Orientação:** as previsões de ML são reorientadas pelo `team1_id`/`team2_id` atual do jogo antes de qualquer uso. Quando os times estão trocados, usa-se 1 − p; quando o pareamento não bate, a previsão é descartada. Havia 8 linhas com os times trocados num jogo, sem palpite atingido.
- **Régua contra o mercado no `evaluate`:** usa o mesmo fechamento do estudo e do livro de papel: o último snapshot negociável com bid e ask nos dois lados e spread ≤ 0,10.
- **Treino:**
  - O portão de registro diário usa a VALIDAÇÃO contra o Elo. O teste só é relatado.
  - O teste relatado usa exatamente o que roda em produção: modelo ajustado em treino + validação, com o calibrador OOF.
- **Predict:** o ajuste usa só jogos iniciados até 24 h antes. Assim o `data_cutoff_at` (registro − 24 h) é exatamente o que o modelo viu.
- **Ajuste (Cientista Quantitativo, rodada 5):**
  - O evaluate passa a parear o modelo com o Elo pelo `team1_id`/`team2_id`: quando os times estão trocados, usa 1 − p; quando o pareamento não bate, descarta.
  - A família é julgada pela PRIMEIRA previsão antes do início, a mesma que vira palpite ML (p4), e não mais pela mais nova.
  - `PIPELINE_REV` (r2) entra no hash da versão, para que uma mudança de comportamento gere um nome novo.
  - O corte de 24h do ajuste (`fit_mask`) ganhou teste.

## 2026-11-09 (~13h UTC): dono (autorização permanente "faça o que os agentes pedirem") / Claude, a partir do Cientista Quantitativo (rodada 6)
- **Regra de promoção do ML (pré-registro, ANTES de qualquer família ou versão chegar a 150 pares; hoje o máximo é 104):**
  - A decisão só é tomada nos checkpoints de 150, 300 e 450 jogos pareados com o Elo registrado, sempre sobre exatamente os PRIMEIROS c jogos na ordem em que o resultado ficou conhecido (o maior `settled_at` entre o modelo e o Elo, depois `match_id`). Uma liquidação atrasada entra no fim e nunca refaz um checkpoint.
  - A promoção exige o limite superior unilateral do bootstrap pareado da diferença de log loss < 0 no nível α = 0,025 / (4 famílias × 3 olhadas) = 0,00208, uma correção de Bonferroni.
  - Vale para a família (`family_gate`) e para versões isoladas, e é reconferida no servidor (`promotionGatePassed`).
  - **Antes:** n ≥ 150 e IC95 < 0, avaliado todo dia sobre 4 famílias, sem correção para comparações múltiplas nem para olhadas repetidas.
  - A regra só fica mais rígida; o rollback por degradação não muda.
- **PIPELINE_REV r3:**
  - **Mudança:** as features de mapa (Liquipedia) e VRS dos jogos previstos passam a ter o mesmo embargo de 24 h do Elo, contado a partir do momento da gravação.
  - **Antes:** mapas jogados entre agora − 24 h e agora entravam na previsão, e com isso o `data_cutoff_at` gravado era falso para essas features.
  - **Registro do rev:** o rev fica salvo em `params.rev` de cada versão. O `predict` pula versões de outro rev, para que um comportamento novo nunca rode com um nome antigo. As versões atuais param de prever até o próximo treino registrar versões r3.
- **Dataset:** os liquidados são paginados com desempate por `id` (havia empates de `created_at` de até 24 linhas). Quando o teto de 40 mil linhas é atingido, o processo falha explicitamente em vez de cortar as linhas mais novas.

## 2026-11-09 (~12h45 UTC): Pesquisador semanal (pré-registro, antes de exportar os dados e de ler o teste)
- **Item da fila:** 10 ("Modelo contra o mercado"), na parte que tem dado no banco hoje: **cansaço**, mais um teste do próprio preço (viés favorito/azarão). As outras partes do item ficam bloqueadas por falta de dado, medido agora só com SELECT:
  - `liquipedia_map_vetoes` tem 0 linhas (sem veto real);
  - não há tabela Cito no banco (sem stats por mapa dos titulares);
  - `is_lan` é nulo em todos os torneios com preço (sem LAN/online);
  - as trocas de elenco (VRS) já entram em V7 e nas famílias ML v2, que não bateram o fechamento (`market-correction.md`).
- **Hipótese (`fatigue-market-v1/offset-l2-noint`):** `p = sigmoid(logit(m) + β·x/sd_treino(x))`. `m` é o preço justo sem margem do fechamento, com a mesma definição de `market-correction-study.ts`: último livro negociável, bid e ask nos dois lados, spread ≤ 0,10, até 6 h antes e antes do início real. Um β por variável, sem intercepto e sem centrar.
- **Variáveis (K = 3, ordem fixa):**
  - `rest`: `ln(1 + min(h1, 336)) − ln(1 + min(h2, 336))`, em que `h` é o número de horas desde o início da série anterior do time (status `finished`, início antes do kickoff; sem série em 14 dias → 336).
  - `load48`: nº de séries `finished` do time 1 iniciadas em [kickoff − 48 h, kickoff) menos as do time 2.
  - `mscale`: `logit(m)`. β > 0 quer dizer favorito subprecificado; β < 0, favorito sobreprecificado.
- **Parâmetros:**
  - Probabilidades limitadas a [0,01; 0,99].
  - Penalidade L2 `(λ/2)·β²`, com λ escolhido na validação na grade {0,25; 1; 4; 16; 64}; empate → λ maior.
  - Divisão cronológica global 60/20/20 sobre todos os jogos com fechamento até a exportação.
- **Portão (senão β = 0, que devolve o mercado):** o β só fica se cumprir tudo isto:
  - n de ajuste ≥ 30 e convergência;
  - o ajuste do treino melhora o log loss da validação contra o mercado;
  - no ajuste final (treino + validação), |z| de Wald ≥ 2,394 (Bonferroni bilateral 0,05/3; o sinal é livre).
- **Teste, lido uma vez:** Δ log loss (corrigido − mercado), com IC95 por bootstrap pareado (B = 10.000, semente 20261109). n de teste < 30 = "inconclusivo".
- **Secundário, sem poder de decisão:**
  - o β cru aplicado ao teste;
  - ROI simulado de 1 unidade comprando no ask quando `p/ask − 1 ≥ 3%` e spread ≤ 0,05 (as regras do `would_bet`).
- **Aviso:** a janela de teste se sobrepõe à do `market-correction` (08–09/11), que já foi lida para os modelos de rating. As três variáveis daqui nunca foram olhadas nela.

## 2026-11-09 (~13h UTC): Pesquisador semanal (resultado do teste lido uma vez)
- **Decisão:** sem vantagem. Descanso, carga de 48 h e a escala do próprio preço não corrigem o fechamento da Polymarket. β = 0 nas três, e a faixa de valor continua devolvendo o mercado (EV 0). Nada muda em palpites, portões, modelos ou bancas.
- **Evidência:**
  - Amostra: 105 jogos (05–09/11), divisão 63/21/21, md5 das linhas `9a60bddff08e7061c1308d63699379b3`.
  - **Ajuste em treino + validação:** β̂ e z por variável:
    - `rest`: +0,261 (z 1,01);
    - `load48`: −0,315 (z −1,20);
    - `mscale`: +0,477 (z 1,64).
    Nenhum chegou ao |z| ≥ 2,394 exigido.
  - **Teste:** o corrigido é igual ao mercado (0,539). No diagnóstico com o β cru:
    - `rest`: +0,036 [−0,009; +0,088];
    - `load48`: +0,031 [−0,013; +0,079];
    - `mscale`: −0,005 [−0,053; +0,052].
  - **Reprodução:** `bun scripts/research/fatigue-market-study.ts` sobre `scripts/research/fixtures/fatigue-market-2026-11-09.json`. Relatório em `docs/research/fatigue-market.md`.
- **Descartado:**
  - usar os β crus: os de cansaço pioraram o teste, e o ROI cru foi de −29% a −40% em 9 apostas cada, sem significância;
  - abrir novas variáveis ou outros cortes nesta janela: isso seria hipótese nova, a testar em dado posterior a 09/11 09:06 UTC.
- **Bloqueado por falta de dado (item 10):**
  - veto real (`liquipedia_map_vetoes` = 0);
  - stats por mapa dos titulares (sem tabela Cito no banco);
  - LAN/online (`is_lan` nulo).
- **Incerteza:** n de teste = 21. Para detectar um ganho de 0,01 de log loss seriam necessários cerca de 970 a 1.250 jogos pareados (aproximação normal). 3 testes no total, todos registrados.

## 2026-11-09 (~13h15 UTC): Claude, a partir do Gestor de Banca (reunião de operação)
- **Regra de evidência calculada:** o livro de papel e as bancas mostram o IC95 do CLV médio (bootstrap com semente fixa) e o status da regra "150+ apostas válidas com CLV e IC95 inteiro acima de zero" (`evidenceGate`). Antes, a regra era descrita, mas não calculada. As bancas mostram também o IC95 do ROI por aposta.
- **Contador único:** o texto das bancas passa a usar as apostas válidas com CLV para a meta de 150, o mesmo número do banner. Antes, usava as liquidadas das duas bancas somadas, o que contava o mesmo jogo duas vezes.
- **Regra de parada visível:** uma queda de 20% ou mais desde o pico mostra um aviso, e a leitura daquela banca deixa de valer como evidência até o Auditor revisar. A controlada mostra o "apostado hoje / teto de 6%". Só exibição; as regras das bancas não mudam.
- **Motivo das recusas:** o painel conta, em 7 dias, por que cada candidata não virou aposta (odd < 1,50, liquidez < US$ 10, spread, divergência, valor < 3%, preço antigo).
- **Jobs:** o fechamento do papel lê só os últimos 7 dias, do mais novo para o mais antigo, e a colocação nas bancas lê só as últimas 6 h. Assim, entradas que nunca fecham ou nunca podem ser apostadas não enchem a página de 300 e não travam as novas em silêncio.
- **Correção do ritmo (só acréscimo):** a estimativa anterior de "3 a 8 apostas `would_bet` por dia, de 3 a 7 semanas até 150" está errada. Medido: cerca de 1 por dia, IC muito largo, o que dá meses. Registrado também o CLV retrospectivo de "todo palpite no ask": −5,0% [−7,6%; −2,6%] (n = 38), quase todo explicado pelo meio-spread pago na entrada.
- **Decisão do dono, não aplicada:** usar EV 0 (β = 0) na controlada. O Gestor recomenda uma banca nova `controlada-v3` que use a probabilidade do mercado, e que na prática não aposta enquanto não houver informação validada. Recomenda também manter o `would_bet` do modelo no livro de papel como hipótese pré-registrada.

## 2026-11-09 (~13h30 UTC): Claude, a partir do Caçador de Bugs e do Auditor (reunião de operação)
- **Liquidação com kickoff mudado:**
  - **Regra:** quando o horário mudou além da tolerância, o palpite agora espera também com o jogo `live` e só é anulado (`kickoff_changed`) com o jogo `finished`.
  - **Antes:** só esperava com `upcoming`/`postponed`.
  - **Motivo:** um "running" falso da PandaScore anulou para sempre o palpite ML 3a0368d1 (jogo hoje `postponed` para 10/11, nunca começou). Um jogo ao vivo não pode ser liquidado de qualquer forma, então esperar não custa nada.
  - **Alcance:** vale para palpites, sombras e papel, que usam a mesma função. A dona aprovou de forma permanente seguir os agentes.
- **Log dos jobs:** o valor `skipped` foi acrescentado ao enum `sync_status` (migração 0047). Antes, a liquidação que perdia a corrida tentava gravar `skipped`, o banco recusava, e a linha virava um falso erro "worker encerrado". O job de pesquisa ganhou a mesma confirmação do lease depois do insert.
- **Correção do diário (só acréscimo):** a Decisão 5 desta manhã diz que o ML é disparado quando o predict tem mais de 55 min. O código e o AGENTS.md usam 50 min (`ML_STALE_MS`), valor ajustado no mesmo dia sem entrada própria. Vale 50 min.
- **Voids antigos:** 13 palpites de jogos terminados foram anulados pela regra antiga (deslize de até 3 h só para frente, antes de 08/11 19:55). Pela regra atual seriam 8V–5L. Como o resultado é preenchido uma vez só, eles ficam como estão, e a regra nova vale daqui para frente.

## 2026-11-09 (~13h35 UTC): força-tarefa "empatar ou ganhar do mercado" (Cientista Quantitativo, Analista de Apostas, pesquisa de ferramentas)
- **Dinâmica de preço (`docs/research/market-dynamics.md`):** pré-registro às 13:05, com 13 testes e Bonferroni. Nenhuma hipótese passou: entrar cedo, viés do fechamento, tendência, maker, liquidez. O preço já está certo de 6 a 12 h antes; quem entra como taker só paga o spread. EV 0 continua.
- **Pesquisa de ferramentas (resultado verificado nas fontes citadas):**
  - **Taxa:** a Polymarket cobra de quem toma liquidez em esportes `0,05·p·(1−p)` por share, cerca de 2,5% a p = 0,5. Até hoje o livro de papel e as bancas não descontavam essa taxa; a correção é feita nesta data (exibição líquida; as regras v2 não mudam).
  - **Acesso no Brasil:** a Polymarket e a Kalshi foram bloqueadas pela Anatel (abril de 2026), e a Polymarket marca o Brasil como "close-only". Daqui elas servem só como preço de referência; execução legal só em casas `.bet.br`.
  - **Casas como referência:** em CS2 de topo, a Polymarket é tão apertada quanto a Pinnacle ou mais. Comparar casas "sharp" com casas "soft" só rende nas soft, e essas limitam quem ganha.
- **Decisões da dona (pendentes; recomendação dos agentes):**
  - banca `controlada-v3` com β = 0, EV líquido da taxa e entrada reavaliada até T-10 min;
  - `agressiva-v2` reetiquetada como "controle: custo de apostar sem vantagem";
  - chave grátis da OddsPapi (250 req/mês, CS2 com Pinnacle, Polymarket e bet365) para testar "sharp contra soft" e mapear as casas `.bet.br`;
  - Kalshi como segunda bolsa, só leitura;
  - detector de escalação pela Liquipedia (`list=recentchanges`), que exige aprovação porque hoje elenco da Liquipedia é só pesquisa administrativa;
  - sombra `close-calib-v1/b1.75`.

## 2026-11-09 (~13h30 UTC): Claude, a partir do Analista de Apostas (PRÉ-REGISTRO, antes de qualquer resultado)
Escrito antes de existir qualquer linha `late_window`, `line_move` ou de profundidade no banco (migrações 0055/0056 ainda não aplicadas). Nada aqui muda palpites, o livro `pregame_opinions` ou as regras das bancas `agressiva-v2`/`controlada-v2`.
- **H1, entrada tardia (`entry_policy = 'late_window'`):**
  - **Regra:** cada palpite oficial ganha, além da entrada `first_sight`, no máximo uma entrada de papel gravada na primeira execução do job em que o início real (`matches.scheduled_at`) está entre T−90 e T−30 min. Margem operacional: o gravador só tenta até T−33 min, porque o banco confere a janela na hora do insert.
  - **Mesmas regras de entrada:** ask executável do livro ao vivo (ou tick de até 30 min), spread ≤ 0,10, EV = p/ask − 1 ≥ 3%, spread ≤ 0,05 e |modelo − justo do mercado| ≤ 15 pp para `would_bet`.
  - **Hipótese:** entrar mais perto do jogo tem CLV médio maior que `first_sight` (o preço já absorveu a notícia e falta menos tempo até o fechamento).
  - **Métrica:** diferença pareada de CLV (ask → meio do fechamento) por palpite entre as duas políticas, nas entradas que contam como evidência. IC95 por bootstrap pareado, B = 2.000, semente 20261109.
  - **Critério:** só se lê com ≥ 150 pares. Melhora se o IC95 inteiro estiver acima de zero; senão, "sem diferença".
  - **Status:** série de comparação. Nunca entra no contador das 150 (que segue `first_sight`), e as bancas nunca apostam nela (filtro em `placeBankBets` e trigger `bank_bet_not_first_sight`).
- **H2, trava de movimento de linha:**
  - **Medida:** `line_move` = meio do livro do lado escolhido na entrada − meio do lado escolhido na gravação do palpite.
  - **Referência:** o `inputs.referenceQuote` congelado com o palpite, quando executável. Sem ele, o último tick negociável com a mesma orientação até 30 min antes de `recorded_at`. Sem referência, `line_move` fica nulo e a trava não se aplica.
  - **Limiar:** `line_move ≤ −0,02` (2 pp ou mais contra o palpite) marca `flag = 'line_against'` e `would_bet = false`. Ordem das travas: spread, divergência e depois linha.
  - **Escopo:** a trava marca só entradas `late_window`. Em `first_sight` o `line_move` é gravado, mas não marca. Marcar ali mudaria quais entradas a `controlada-v2` aposta (ela só aposta `would_bet`), e isso seria mudança de regra de banca, que é decisão do dono e exige id novo.
  - **Hipótese:** entradas com a linha contra têm CLV médio pior que as demais.
  - **Leitura:** com ≥ 30 entradas marcadas e IC95 por bootstrap da diferença de médias.
- **Regra única de valor:** EV = p × odd − 1 ≥ 3% na odd executável, o que equivale a odd ≥ `minOddsFor(p)` = 1,03/p. Aposenta a fórmula de mesa 1/(p − 0,03), que divergia perto do limite (p = 0,60: 1,717 contra 1,754). O livro de papel já usava EV ≥ 3%, então nada muda nele. O card mostra a odd mínima.
  - **Pendente:** a linha 12 de `.claude/agents/analista-apostas.md` ainda traz a fórmula antiga. É arquivo de configuração de agente, então não foi editado aqui; fica para o dono.
- **Taxa da Polymarket:**
  - **Fonte:** mercados de esporte com `feeType: sports_fees_v2` cobram de quem toma liquidez 0,05 × p × (1 − p) por share (docs.polymarket.com/trading/fees), 2,5% do valor em p = 0,5.
  - **Exibição:** passamos a mostrar, ao lado das versões brutas, o edge líquido `p/(ask + taxa) − 1`, o P&L/ROI líquidos e o CLV líquido `justo/(ask + taxa) − 1`.
  - **Sem mudança de regra:** o `would_bet` e as bancas v2 seguem brutos.
  - **Pré-registro:** qualquer banca ou regra de entrada NOVA usa o edge LÍQUIDO da taxa.
  - **Aviso exibido:** a Polymarket é bloqueada para apostar no Brasil (Anatel, 04/2026). Aqui ela é só preço de referência.
- **Profundidade:** os ticks passam a gravar o tamanho no melhor ask e os shares acumulados até ask + 1 c e + 2 c, nos dois lados (0056). É só medição, sem regra.
- **Descartado:**
  - aplicar a trava de linha em `first_sight`: muda a `controlada-v2`;
  - mudar o `would_bet` para o edge líquido: muda a `controlada-v2` e quebra a série das 150 no meio;
  - criar banca nova: decisão do dono.

## 2026-11-09 (~14h UTC): Claude, a partir do Auditor (integridade dos registros)
- **Gatilho dos palpites (migração 0050):** o `guard_pregame_opinion` passa a ler o jogo em `matches` em vez de confiar no que a aplicação manda.
  - **Inserção:** o horário, o status (`upcoming`/`postponed`) e os times vêm do banco, e o `scheduled_at` gravado é o do banco no instante do registro.
  - **Liquidação:** `void` só com o jogo cancelado, com os times trocados ou com o jogo terminado e o horário movido além da tolerância de 6 h. É o espelho exato de `pickSettlementDecision` com a regra nova de hoje (espera também com `live`). `won`/`lost` só com o jogo `finished`, com o `winner_team_id` igual ao do jogo, os mesmos times e o horário aceito. Pendente não vira abstenção, e o `settled_at` passa a ser o relógio do servidor.
  - **Conferência antes da regra:** nenhum dos 19 pendentes atuais seria recusado (todos esperam). Entre os já liquidados (travados, a regra não volta neles), 21 anulações seriam recusadas hoje: 12 de jogos terminados com deslize ≤ 6 h (regra antiga de 3 h só para frente) e 9 de jogos `postponed` (antes do `kickoff_pending`). Todos os 137 V/D batem com o vencedor oficial.
  - **Código:** uma recusa do gatilho (23514) deixa o palpite pendente para a próxima rodada, sem abortar os outros (`guardRefused`).
- **Papel e bancas (migração 0057, sobre os corpos da 0055; o rascunho 0051 foi removido):** o gatilho recalcula o CLV (`fechamento/ask − 1`, ±1e-6) e confere a janela do fechamento: estritamente depois da entrada (o código passou de `>=` para `>`), antes do início real e no máximo 30 min antes dele, gravado com o jogo `live`/`finished`. Recalcula também o `unit_pnl` e o P&L das bancas (±0,01, porque o código arredonda os centavos para baixo, e não para o mais próximo), e exige o mesmo resultado do registro ligado. As linhas atuais passam sem exceção.
- **Segunda cadeia de selos, dos resultados (migração 0052, `ledger_outcome_digests`):** linhas `id|resultado|vencedor|settled_at` dos palpites liquidados em D, seladas em D+2 no `sealLedgerDays`, e exibidas em `/auditoria`. A cadeia dos palpites não muda.
- **Âncora fora do banco:** o workflow diário `ledger-anchor.yml` recalcula cada selo a partir do texto público e só acrescenta linhas a `ledger/anchor.csv` e a `ledger/outcome-anchor.csv`, na branch `ledger-anchor`, nunca em main. Um selo já ancorado que mude faz a execução falhar. Enquanto `/api/public/ledger-chain` não estiver publicado, ele encadeia sozinho os textos dos palpites; conferido hoje: os 5 elos (03 a 07/11) batem com o banco.
- **Admin:** o WinRate por regime de regra (`inputs.policyVersion` ≥ p5), com IC95 de Wilson, aparece ao lado do total no painel de calibração. O "Vigia de dados" foi para o topo do painel.

## 2026-11-09 (~13h40 UTC): Cientista Quantitativo (itens da própria avaliação, nota 8/10 em modelos preditivos)
- **Política p6 (`PICK_POLICY_VERSION = "p6-2026-11-09"`, o mesmo valor da mudança de `inputs.redFlags`):**
  - **Mudança:** o número Elo dos palpites `model`/`moderate`/`consensus` passa a ser o da linha sombra do campeão `elo-series-v1/k24` gravada antes do palpite, orientada pelos ids dos times. Sem essa linha, vale a previsão registrada mais nova (a fonte antiga). Função pura `engine/champion-elo.ts`, chamada dentro de `computePregameInsights` (Painel e gravador continuam na mesma função). A fonte fica congelada em `inputs.eloSource` (`kind`, versão, `p1` cru, horário).
  - **Ordem:** `shadow_registro` passou a rodar antes de `registro` em `settleOfficialRecords`. Antes, a sombra era gravada depois do palpite na mesma execução, e em 35 dos 59 palpites `model` com sombra ela veio depois.
  - **Inalterado:** a validação (`prospectiveEloValidated`, lida da linha `predictions`), os limiares (58% / 60% / consenso 60% + V6 65%), o portão de concordância, a evidência "as-of" (continua na hora da previsão registrada, mais conservadora) e o arredondamento a 3 casas de `assessPregame`. O `probability1` gravado é o número da sombra arredondado a 0,001; o cru fica em `inputs.eloSource.p1`.
  - **Efeito medido retrospectivamente** (só SELECT; `pregame_opinions` × `shadow_forecasts`, todos os palpites Elo com sombra; consulta no fim desta entrada):
    - `model`: n = 59; |Δ| médio 1,3 pp, máximo 6,1 pp; 4 cruzariam 58%, 5 cruzariam 60%, e 2 trocariam de lado;
    - `moderate`: n = 1, que cairia abaixo de 60%;
    - `consensus`: n = 11, nenhuma mudança de faixa nem de lado.
    Por isso p6 muda alguns palpites (o lado sai do número). Isso é esperado: o palpite passa a ser exatamente o que o campeão avaliado previu.
  - **Descartado:** fazer o palpite esperar pela sombra (mais um adiamento). Com a ordem nova, os dois saem na mesma execução, e o fallback cobre jogos `postponed`, que a sombra não grava.
- **/modelos (`engine/lab-board.ts`):**
  - só jogos pareados com o Elo oficial (orientação conferida);
  - acerto com Wilson IC95;
  - Δ log loss contra o Elo e contra o fechamento do mercado (último `market_kickoff_snapshots` negociável antes do início, sem margem), com bootstrap pareado (semente fixa);
  - "melhor que o oficial" só com ≥ 150 pares e IC de Bonferroni a 1 − 0,05/k, com k = 7 desafiantes (99,29%).
  - Retrato de hoje (SQL, ponto): Elo 0,629 contra mercado 0,502 em 98 jogos; nenhum desafiante abaixo do mercado (ensemble 0,586 × 0,491 e glicko 0,578 × 0,491, ambos n = 59).
  - Ajuste do Designer: versão escondida no celular, "Situação" como 2ª coluna, banner do mercado no topo e linhas de 44 px.
- **Banner MarketReality:** o booleano `botBeatsMarket` (estimativa pontual) saiu. Entrou Δ log loss bot − mercado com IC95 por bootstrap pareado (`engine/paired-bootstrap.ts`), e o veredito vem do intervalo, com mínimo de 30 jogos. O fechamento agora exige snapshot negociável observado antes do início (antes, valia o último de qualquer tipo).
  - Achado ao medir: com 43 palpites em só 4 dias, o bootstrap por dia deu um IC mais ESTREITO (+0,091 a +0,158) que o por palpite (+0,040 a +0,213). Poucos grupos subestimam a variância. Por isso o agrupamento por dia só vale com ≥ 10 dias distintos (`MIN_CLUSTERS`), regra declarada antes de qualquer veredito. Abaixo disso, reamostra palpites e mostra `clustered: false`.
  - Hoje: bot 0,541 × mercado 0,416, Δ +0,126 (IC95 +0,040 a +0,213), n = 43, ou seja, o mercado é melhor. Reprodução: a consulta de `market-reality.functions.ts` em SQL, mais `marketScoreboard` sobre as 43 linhas.
- **Auditoria de anulações:**
  - `shadow_forecasts.settle_reason`, que o gatilho já deixa preencher uma vez, passa a gravar `motivo|seen_scheduled_at=…|seen_status=…`; o placar agrupa pelo motivo (`voidReasonKey`).
  - `pregame_opinions` não tinha campo livre preenchível, então entrou a migração 0065: coluna `void_detail jsonb`, nula no insert, preenchível uma vez e só junto com `outcome = 'void'`, congelada depois. O resto do gatilho ficou igual.
  - Até a 0065 ser aplicada, o código repete a anulação sem o campo (`void-audit.server.ts`), para a liquidação nunca parar.
- **Coletor Cito (fila, item 11): não construído.**
  - A cota FREE tem 79 de 500 restantes, e o próprio app pausa chamadas automáticas abaixo de 100.
  - Veto e stats por mapa dependem da Cito Pro.
  - O código diz para não persistir payload da Cito até a licença permitir.
  - O que falta e a especificação (tabelas, embargo por `fetched_at` + 24 h, veto provável em vez do veto do jogo) foram para `docs/research/queue.md`.
- **Incerteza:**
  - p6 não tem efeito medido em acerto: muda poucos palpites, e não há n para medir.
  - Os IC do /modelos e do banner são de amostras de 22 a 98 jogos, todas inconclusivas contra o Elo e piores que o mercado.
  - Testes feitos nesta entrada: nenhum teste de hipótese novo de modelo, só reporte.
- **Impacto no lucro:** nenhum direto. O banner e o /modelos agora não podem declarar vantagem por estimativa pontual, e o palpite Elo passa a ser medido com o mesmo número do campeão.
- **Consulta do efeito p6:** `pregame_opinions o join shadow_forecasts s on s.match_id=o.match_id and s.model_version='elo-series-v1/k24' where o.basis in ('model','moderate','consensus')`, comparando `inputs->>'probability1'` com `team1_prob` orientado por `team1_id`.

## 2026-11-09 (~13h30 UTC): Claude, a partir do Analista Esportivo e do Engenheiro de Dados
- **Decisão:** evidência esportiva nova, **só exibição e registro**. Nada muda em qual time é o palpite, nos portões ou nos limiares. A política passa a `p6-2026-11-09` só porque o registro ganhou um campo.
- **Bandeiras vermelhas** (`engine/red-flags.ts`, `red-flags-v1`, com testes). Calculadas até o momento da gravação (nunca depois do kickoff) e gravadas em `inputs.redFlags`. Aparecem como chips sem números no card (só antes do início) e com fonte e data na página da partida. As regras:
  - elenco com menos de 5 jogadores na última observação PandaScore (sem observação = "não encontrado", também alerta);
  - mais de uma escalação distinta (≥ 5 jogadores) em 14 dias, contando a escalação em vigor quando a janela abre;
  - outro jogo do mesmo time (qualquer status, menos cancelado) mais perto do que dura uma série. Um jogo anterior conta a duração DELE, porque pode estar em andamento; um jogo posterior conta a duração DESTE (BO1 2 h, BO3 5 h, BO5 8 h);
  - fase decisiva pelo `matchImportance`.
  Quando o histórico de elenco vem truncado ou a agenda falha, o resultado é "não encontrado", nunca alerta inventado.
- **Descanso e carga exibidos** (`withRecentAgenda`): somam os jogos AGENDADOS de `matches` (status ≠ cancelado) em [kickoff − 24 h, kickoff), sem placar, ao histórico as-of. Caso Honvéd: o descanso exibido passa de 71,8 h para 1,5 h antes da BO1 das 19:30. Features de modelos registrados (`prediction-jobs.server.ts`, sombras, ML) não mudam.
- **Cobertura por partida** (`cs2-coverage-v3`):
  - mapas da Liquipedia por time nos 90 dias até o kickoff (`loadLiquipediaKeyOf`);
  - observação de elenco por time;
  - LAN/online por partida (PandaScore `is_lan`, senão o `|type=` do infobox da Liquipedia).
  Antes eram contagens globais e o rótulo errado "PandaScore (plano atual sem mapas)". `snapshotPregameAnalyses` grava também um retrato em T−3h (`cs2-intel-pregame-v2-t3h`), sem migração. O painel de cobertura do admin ignora essa versão.
- **Liquipedia, causa confirmada no código e no banco:**
  - Banco: `liquipedia_map_pages` tinha 243 S, 132 A, 152 B e **0 C**. A última página B foi descoberta em 06/11. Havia 0 páginas não lidas, e só 5 nomes em `liquipedia_tournament_links`.
  - Código: a descoberta rodava em toda execução (`!dueCount` sempre verdadeiro). As leituras de S e A gastavam 2 de 3 requisições, e a guarda `requests >= max−1` cortava B, C e a busca 1b.
  - Correção:
    - a descoberta roda só pelo timer de 6 h, que conta só páginas raiz;
    - lê uma categoria por execução, em rodízio S → A → B → C pela hora UTC (`discoveryTierIndex`);
    - a busca 1b cobre S/A/B/C/D com `pickLinkCandidates`. Ordem: nunca buscados primeiro, depois torneios com mercado Polymarket, depois o tier, depois o mais recente. Um C/D sem mercado e sem vínculo é rebuscado depois de 7 dias, não 12 h. A lista de jogos é lida paginada (antes parava em 1.000);
    - o orçamento sobe de 3 para 4 requisições por execução (+1, o máximo permitido), com o mesmo portão de ≥ 2 s e Retry-After.
- **Também na Liquipedia:**
  - o parser `lp-match2-maps-v4` lê o `bestof` do Matchlist/Bracket pai. Se não houver, usa o número de slots de mapa, só quando bate com o placar. Os 5.942 mapas tinham `best_of` nulo, e nada consome esse campo;
  - `parseMapVeto` aceita variantes de nome e de chave;
  - a falha ao gravar vetos deixou de ser descartada em silêncio e vira `issue`;
  - o resultado `liquipediaMaps`, `valveArchive` e `teamAliases` passa a ser gravado em `data_sync_logs.details`, com as amostras cortadas em 600 caracteres, e as falhas viram `issues` (`sync-enrichment-log.ts`).
- **LAN/online:** a migração `0060_liquipedia_event_type.sql` (coluna `event_type` em `liquipedia_map_pages`) é preenchida a partir de páginas que o coletor já baixa, sem requisição extra. Até o orquestrador aplicar a migração, o coletor registra uma `issue` e segue.
- **Não feito:**
  - Veto real pelas páginas `Match:` (fila, item 8). O formato real do veto não foi visto (a amostra `vetoSample` era descartada, e agora fica no log). O ID das páginas `Match:` depende do id do bracket, que não foi verificado. E as 4 requisições já estão divididas entre descoberta, busca e conteúdo. Retomar com a amostra gravada no log.
- **Incerteza:** nenhuma afirmação de vantagem. É contexto descritivo. Antes de qualquer uso como variável, precisa de hipótese pré-registrada e teste contra o fechamento.

## 2026-11-09 (~13h40 UTC): Engenheiro de Dados (itens da avaliação de integrações, nota 6/10)
- **Decisão:** seis correções de encanamento de dados, sem mudar nenhuma regra de palpite, modelo, portão ou banca.
  1. Jogos `postponed` com remarcação confirmada (`scheduleState` "rescheduled", a regra do `schedule-board.ts`, reusada em `pregameMarketFixture`) recebem ticks, snapshot de kickoff (migração 0072 no trigger), entrada de papel e elenco de véspera. A entrada de papel exige que o horário novo esteja dentro da tolerância do palpite (`kickoffDriftAccepted`, 6 h); fora dela o palpite seria anulado de qualquer forma, e uma rodada posterior ainda faz a entrada se o horário voltar.
  2. Início atrasado: ticks continuam até o horário planejado + 4 h enquanto o jogo segue `upcoming`/`postponed` (migração 0070 no trigger; ticks atrasados entram um a um, para um jogo que virou `live` no meio não derrubar o lote). O fechamento do papel e o CLV do ledger usam só ticks antes do início REAL (`scheduled_at` = `begin_at` quando `live`/`finished`); o CLV do histórico admin ganhou esse filtro.
  3. Observabilidade: `valveArchive`, `teamAliases` e `polymarketAliases` em `data_sync_logs.details`, falhas viram `issues`; `data_sources.liquipedia.last_sync_at` atualizado quando a coleta de mapas fez requisições; `faceit` passa a `connected` quando a descoberta FACEIT consulta a API.
  4. Rótulos da Polymarket diferentes dos nossos (ex.: "RoundsGG" = "ROUNDS"): `team_aliases` com source `polymarket` (migração 0073) só por co_match (>= 2 séries coincidentes em ±36 h; ambiguidade nunca vincula), consultado pelo linker antes do rótulo normalizado.
  5. Elencos de véspera: snapshot < 24 h para quem joga nas próximas 24 h (antes, 5 dias para todos) e espera de 12 h depois de resposta sem elenco válido.
  6. Histórico de horário: `fixture_schedule_changes` (migração 0071; só admin, append-only, `observed_at` do servidor).
- **Evidência (SELECT no banco de produção, 2026-11-09 ~13h30 UTC):**
  - 47 jogos `postponed` futuros, todos com `fetched_at` < 30 min (remarcação confirmada); 17 nas próximas 48 h, 11 com palpite registrado, só 6 com algum tick (gravados antes de virar `postponed`).
  - Dos 84 jogos com ticks que já começaram: 12 começaram > 30 min depois do planejado e 16 têm o último tick > 30 min antes do início real, ou seja, sem fechamento válido pela regra `CLOSE_MAX_GAP_MS`. Mediana do atraso: 7,8 min.
  - Rótulos Polymarket de jogos desde 01/11 (Gamma, 200 eventos abertos e fechados): 163 chaves; só "roundsgg" sem time nosso e "xcity" ambígua (2 times). ROUNDS tem 3 séries Polymarket nesta janela (DINERO 05/11, SINQU 09/11, Prestige 10/11), todas com o mesmo par nas nossas partidas.
  - Consultas: `select ... from matches where status='postponed' and scheduled_at > now()`; `with x as (select match_id, max(scheduled_at) planned, max(observed_at) last_tick from polymarket_odds_ticks group by 1) ...` (ambas no relatório da tarefa).
- **Incerteza:** a contagem de atrasos usa só jogos que tiveram ticks (n = 84, 4 dias); a fração real pode ser outra. O ganho em fechamentos válidos (até 16/84) só se confirma depois das migrações aplicadas e de alguns dias de dados.
- **O que pode estar errado:** se a PandaScore demorar a marcar `live`, ticks entre o início real e a marcação existem na tabela; todos os leitores de fechamento os excluem pelo início real, mas um leitor novo que usar só `observed_at < ticks.scheduled_at` ficaria conservador (sem vazamento). Se a PandaScore não preencher `begin_at`, o "início real" volta a ser o planejado e os ticks atrasados não entram no fechamento (conservador).
- **Como verificar:** depois de aplicar 0070-0073, medir em 7 dias a fração de entradas de papel de jogos iniciados com `closing_fair` preenchido (hoje sem fechamento para atrasos > 30 min) e conferir `team_aliases where source='polymarket'` (esperado: "RoundsGG" -> ROUNDS).
- **Impacto no lucro:** nenhum direto. Aumenta a amostra válida de CLV (mais fechamentos e jogos remarcados medidos), que é a régua do contador de 150 apostas.
- **Descartado:** trigger no banco em `matches` para o histórico de horário (pegaria toda escrita, mas a tarefa pede a escrita no upsert e um trigger novo em `matches` arrisca os gatilhos de vencedor); semear aliases Polymarket por nome curto (risco de vincular o time errado).
- **Não feito:** profundidade do livro nos ticks (agente de apostas) e Liquipedia (agente esportivo).

## 2026-11-09 (~14h15 UTC): Claude, Engenheiro de Desempenho (implementação da avaliação de hoje + alerta de recursos do Lovable)
- **Contexto:** o Lovable avisou "Cloud instance needs attention" (749 mil requisições/semana). Prioridade: reduzir carga no banco sem mudar nenhum resultado. Medições abaixo; consultas ao banco interrompidas depois do alerta.
- **Realtime (`use-cs2-database-realtime.ts`):** o canal só fica aberto com a aba visível (solto após 60 s oculta; ao voltar, reassina e atualiza todas as tabelas) e as invalidações saem no máximo 1 vez a cada 15 s (antes: debounce de 700 ms, e a aba oculta recarregava tudo a cada mudança). Publicação do banco intacta. **Não feito:** filtro por status/horário em `matches`, porque o filtro do Supabase vale para a linha nova (um jogo que vira `finished` sairia do filtro e a tela não saberia) e não pude testar a sintaxe de timestamp sem carga extra.
- **`finishedHistory` com cursor (keyset):** mesmas 20.000 linhas, mesma ordem (conferido na API real: idênticas, 57 grupos de empate). Página 20 da variante V6 (a do Painel, `consensusProbabilities`): 138,6 ms / 7.718 buffers -> 3,4 ms / 362 buffers. Era a consulta de maior tempo total em `pg_stat_statements` (24.186 + 17.936 chamadas, ~37-42 ms de média).
- **Migração 0080 (índices; não aplicada por mim):** `matches (id) WHERE is_lan IS NOT NULL` (contagem `lanRows`: 2.868 chamadas, 135 ms de média, seq scan) e `data_sync_logs (started_at DESC)` (leitura do status do reconciliador: 953 ms, seq scan + sort). Plano conferido numa réplica local (PGlite, mesma forma de dados): os dois passam a usar os índices, inclusive a contagem por partida.
- **Dossiê:** cache de 60 s para 180 s (o `refetchInterval` do Painel), em memória e na tabela; notícias continuam fora do cache. A gravação na tabela (upsert de 414 ms de média, 5,4 s no máximo) saiu do caminho da resposta (`waitUntil`; sem contexto de Worker continua com await). O gravador de palpites não usa esse cache, então o ledger não muda; a tela pode mostrar um dossiê até 3 min antigo em vez de 1 min.
- **Página da partida:** espaço reservado para o card da Polymarket enquanto a cotação carrega (era o deslocamento principal: as abas desciam 252 px). CLS medido antes: 0,06 (desktop) e 0,125 (celular). Depois: as abas ficam na mesma posição desde a primeira amostra; o CLS completo depois não foi medido (sessão local caiu). Se não houver cotação utilizável (~7% dos jogos abertos), o espaço some e há um deslocamento para cima.
- **Logos:** miniatura `thumb_` da PandaScore (12 logos: 1.035 KB -> 271 KB, todas 200 OK), com volta para a original em erro.
- **Recharts sob demanda em `/bot-winrate`:** chunk da rota 465,6 KB (121 KB gz) -> 85 KB (22,1 KB gz); JS estático da rota 285 -> 186 KB gz. O gráfico baixa depois (99 KB gz). `ml-ledger-card.tsx` não é importado em lugar nenhum, então não foi mexido.
- **Não feito:** `ml_runs.started_at` com o início real. `maybeDispatchMl` usa esse campo para decidir se o predict está velho (50 min); antecipá-lo mudaria a cadência de disparo. Precisaria de um campo separado e de mudança no workflow.
- **Jobs (verificado, sem mudança):** os passos de sombra do job de pesquisa já saem cedo quando não há jogos na janela ou nada novo a gravar. Um atalho global "sem jogos em 48 h" quase nunca valeria (28 jogos nas próximas 24 h na medição) e arriscaria pular fechamento e liquidação.

## 2026-11-09 (~15h UTC): Claude (dona: "faz o que achar melhor"), cache dos dossiês
- **Decisão:** NÃO pré-aquecer o `pregame_insight_cache` pelo job.
- **Motivo:**
  - Hoje cada partida é recalculada sob demanda cerca de 41 vezes por dia (~1,7/h, medido pelo Desempenho).
  - Um aquecedor no job de 5 min recalcularia cerca de 12 vezes por hora por partida: mais carga num banco free que hoje está saturado ("Cloud instance needs attention").
  - Com o TTL de 180 s, a gravação do cache via `waitUntil`, a paginação por cursor, os índices da 0080 e o Realtime limitado (aba oculta solta o canal; invalidação no máximo a cada 15 s), o cálculo sob demanda continua mais barato.
- **Como verificar:** comparar `pg_stat_statements` 24 h depois do deploy (`list_changes`, histórico do V6, `lanRows`) e se o aviso de recursos do Lovable some.

## 2026-11-09 (~15h20 UTC): Claude, Engenheiro de Desempenho (incidente: banco saturado, `select 1` com 504)
- **Decisão:** estabilizar sem perder dado nem função: ler menos e uma vez, enfileirar os jobs pesados e espaçar o que é redundante. Nenhum modelo, limiar, portão, palpite, liquidação ou dado append-only mudou.
- **Evidência usada (2 consultas curtas, mais os números do coordenador):**
  - `pg_class.reltuples`: `liquipedia_map_results` 5.942, `matches` 32.966, `team_aliases` 433, `shadow_forecasts` 2.994; `pg_roles`: `authenticated` com `statement_timeout=8s`, `service_role` sem valor próprio.
  - `data_sync_logs`, 6 h: `scheduled_live` 95 execuções (8,3 s de média), liquidação 59, pesquisa 57, `scheduled_history_cs2` 14,3 s de média com o arquivo já no limite; erros de 293 a 2.153 s (workers mortos, `model_agents` reaped em 20 min).
- **Feito (antes -> depois, estimado pelo código):**
  1. Dossiê (`computePregameInsights`, Painel + gravador a cada sync): mapas da Liquipedia (OFFSET, ~3-6 páginas por chamada), aliases, nomes de times e `count(exact)` de `player_statistics` passam a ser lidos 1 vez a cada 12-15 min por isolate (`dossier-memo.server.ts`); por chamada de 40 jogos, ~50 -> ~37 consultas e 0 leituras de mapas com o memo quente. Só exibição/cobertura; mapas novos aparecem até ~12 min depois. Leituras do Painel com timeout de 6 s (`DOSSIER_READ_TIMEOUT_MS`); o gravador não tem timeout.
  2. Página da partida (`getMatchMapStats`): mapas e vetos de 90 dias de TODOS os times (OFFSET, a cada visita; 1,8 mil x 132 ms) -> mesma janela compartilhada, mesmas linhas.
  3. Job de pesquisa: V6, V7 e lab liam o histórico 3 x 20 páginas -> 1 x 22 páginas por execução (`shadowRunContext`, recorte exato provado em teste); map v1 e v2: 2 leituras OFFSET por id -> 1 leitura por cursor de id (mesma ordem). Sombras (inclusive o campeão, que roda em toda sync) não leem as 20 páginas quando nenhum jogo pendente é elegível (antes, um BO2 pendente disparava a leitura em toda execução).
  4. Fila global de jobs pesados (`engine/job-queue.ts`, insert-then-recheck): liquidação (nunca cede) > sync completo > pesquisa > arquivos/elencos/ML/FACEIT/backfill/agentes. Quem perde grava `skipped` "fila: <job> em andamento" e o próximo tick faz o trabalho. O sync ao vivo não entra na fila pesada; os jobs do feed passam a ter insert-then-recheck (GitHub + gerenciado juntos não rodam os dois).
  5. Arquivos 2026/era CS2 já no limite: ~14-25 s de liquidação/registro/bot por tick -> 1 consulta indexada e saída (sem linha de log; o cursor e o rodízio continuam iguais).
  6. ML: dataset completo 2x por predict e 3x por train -> 1x por execução + refresh leve de versões/próximos jogos/registrados (`part: "versions"`, merge com jq). A leitura completa pega a vaga da fila (503 + retry de 20 s). O predict usa o histórico lido no começo da execução (minutos antes), como se tivesse rodado minutos antes.
  7. `model_agents`: 1 requisição com 5 agentes (estourou 20 min às 14:15) -> chamadas com orçamento de 20 s e cursor por agente; o workflow chama até o ciclo fechar; um agente cujo worker morreu é pulado uma vez e volta no ciclo seguinte; a linha mais nova carrega o último resultado de cada agente (painéis admin intactos). Lease de 20 -> 3 min.
  8. Cliente (aba do Painel visível, membro): ~9,8 -> ~6,1 requisições/min. `matches` com join (7,7 mil x 90 ms): 30 s -> 90 s de polling (o Realtime invalida em até 15 s); recém-encerrados 45 -> 120 s (e agora no Realtime); `data_sources` 60 -> 180 s; notificações 60 -> 120 s; mudanças em `matches` não recarregam mais os dossiês (o `fetched_at` dos jogos ao vivo muda a cada sync; o intervalo de 3 min = TTL do cache já traz palpites novos); Elo da página da partida 3 -> 10 min; landing 30 -> 120 s (cache do servidor 30 -> 120 s); logs do admin 30 -> 60 s.
  9. Workflows: FACEIT 10 -> 20 min, roster-backfill 30 -> 60 min (o GitHub já pulava a maioria: 2 execuções FACEIT em 6 h). Nenhum job desligado.
  10. Migração 0090: índice `data_sync_logs_running_started` (já criado no banco pelo coordenador). A proposta de baixar o `statement_timeout` de `authenticated` de 8 para 5 s foi descartada pelo coordenador: na Small não é necessária e transformaria leituras legítimas de 5 a 8 s em erro.
- **Não feito e por quê:** `UPDATE matches.fetched_at` (72 mil) é a frescura que o `schedule-board` usa para "ao vivo" vs "em verificação": mexer muda a tela; o histórico do dossiê por time (48 mil x 14 ms) não tem memo exato (depende do `now`); deduplicar resultados de `computePregameInsights` entre passos do mesmo job mudaria o `now` de um palpite; `loadLiquipediaKeyOf` lê no máximo 1.000 aliases por causa do teto do PostgREST (433 hoje; mudar alteraria resultados dos modelos de mapa e do ML).
- **O que pode estar errado:** o memo dos mapas só é exato quando cobre a janela pedida (senão lê direto); se o Lovable rodar migrações dentro de transação, o `CREATE INDEX` (sem CONCURRENTLY) é no-op porque o índice já existe; se um usuário tiver leitura legítima de 5-8 s, ela passa a falhar.
- **Como verificar:** 24 h depois, `pg_stat_statements` (`WHERE total_exec_time > 60000 LIMIT 15`): chamadas a `liquipedia_map_results` e ao select de `matches` com `tournament` devem cair >= 50%; `data_sync_logs` com `error_message like 'fila:%'` mostra quem cedeu; `model_agents` sem `error` de 20 min.
- **Impacto no lucro:** nenhum direto; protege a liquidação, o registro de palpites e as entradas de papel (CLV) que dependem do banco responder.

## 2026-11-09 (~15h50 UTC): Claude, a partir do Engenheiro de Dados (rodada 2)
- Os passos do job de pesquisa gravam a causa do erro (`code` + `message`, `stepErrorText`). Antes, o log mostrava só "erro: falha", porque o erro do banco não é um `Error`. A leitura dos selos também passa a incluir o código.
- Convenção: toda migração que muda colunas termina com `NOTIFY pgrst, 'reload schema';`. Hoje houve `PGRST204` ("coluna event_type não encontrada") até o PostgREST recarregar o cache de schema. O recarregamento também foi feito manualmente no banco às 15h45.

## 2026-11-09 (~16h45 UTC): Claude, Analista Esportivo rodada 2 (nota 4/10) + extra do Engenheiro de Dados
- **Decisão:** 4 correções de cobertura, todas só exibição/coleta. Nenhum lado, portão, limiar, modelo ou palpite muda.
- **Evidência (3 consultas curtas; a 1ª falhou por nome de coluna):**
  - `scheduled_rosters`, 24 h: 23 execuções, todas `success`, nenhuma `skipped`; só a das 15:07 registrou `liquipediaMaps` (4 requisições, 4 tipos de evento, 1 vínculo); intervalos de 60 a 135 min. Em 24 h: 45 `scheduled_full`, 24 `scheduled_history_cs2`, 23 rosters (rodízio do `full` gerenciado a cada ~15 min). A fila pesada não está pulando a coleta: o gargalo é o rodízio arquivo/elencos, mais o tempo que sobrava depois de elencos e Valve.
  - `liquipedia_tournament_links`: 4 títulos, todos com "/"; só 1 com `event_type`. Páginas: 331 raízes e 355 subpáginas sem tipo, 5 + 3 com tipo.
  - Extra: log `roster_kickoff` das 15:07 com `pendingBefore: 39`, `attempted: 8` (limite fixo 8, ~7 h para zerar).
- **Feito:**
  1. LAN/online: o 1º pedido de conteúdo de cada coleta (o mesmo `titles=` múltiplo, mesmo gate de 2 s, dentro das 4 requisições) começa pelas páginas vinculadas sem tipo e pelos seus pais/ancestrais com ano (`eventTypeQueue`; nova tentativa 12 h, 72 h após `missing`); completa com a fila normal. Ancestral ou vínculo ainda não guardado entra na fila. O dossiê usa o tipo da própria página, senão do `parent_title`, senão do ancestral com ano mais próximo (`venueTypeOf`). Não usei `title.split("/")[0]`: na Liquipedia a raiz também tem "/" ("BLAST/Premier/2026/Fall"); o 1º segmento ("BLAST") é o hub da série.
  2. Cadência: elencos (com a coleta Liquipedia) ganham do arquivo quando a última execução que chegou à Liquipedia tem >= 40 min, e ganham também de um `full` com < 40 min quando passa de 55 min (`managedFullRotation`, `lastRostersMapsAt`). Uma execução `skipped` não conta, então o tick seguinte já tenta de novo. A Liquipedia passou a rodar antes do arquivo Valve, e os elencos de véspera param 12 s antes do prazo. O gate e o teto de 4 requisições não mudaram.
  3. Veto provável por frequência (`probableVeto`, `activeMapPool`): com >= 8 mapas em 90 dias, os mapas do pool ativo com 0 jogos ("provável ban") e os 2 mais jogados ("provável escolha"), com n e período, no `MapStatsPanel`, sempre com "inferido por frequência, não é veto". O pool vem dos dados (>= 3% dos mapas, top 7; mesma regra do map-v2); com menos de 200 mapas, usa a lista padrão. A cobertura agora diz "veto real não encontrado; tendência por frequência".
  4. Elenco de véspera: primeiro os times que jogam nas próximas 24 h sem NENHUMA observação, depois as renovações (`kickoffNeverObserved`). Padrão de 8 para 40 times por execução, buscados pelo endpoint de lista `/csgo/teams?filter[id]=` (50 por requisição, ou seja, 1 requisição para 40 times; não há contador de cota no código, só a parada em 401/403/429) e gravados 4 por vez. A espera de 12 h após resposta vazia continua; time ausente da resposta conta como vazio, como na importação ativa. Teste: fila de 39 times zera em 1 execução e a seguinte fica com `pendingBefore: 0`.
- **O que pode estar errado:** se a gravação de 40 times demorar mais do que o prazo (22 s menos 12 s), o resto fica para a execução seguinte (2 execuções no pior caso esperado). A preferência por elencos pode atrasar um `full` em até 15 min (nunca além de 40 min; o sync ao vivo continua a cada minuto). O pool padrão é o mesmo do map-v2 e pode estar defasado quando há poucos dados.
- **Como verificar:** `roster_kickoff.details`: `pendingBefore` perto de 0, `pandascoreRequests` 1, `neverObservedFirst`; `scheduled_rosters.details->liquipediaMaps->requests` > 0 pelo menos 1 vez por hora; `eventTypeQueued` > 0 até os vínculos terem tipo; a cobertura LAN/online deve sair de 0%.

## 2026-11-09 (~16h50 UTC): Claude, Analista de Apostas (rodada 2) + Designer (selo de valor único)
Nenhum palpite, regra das bancas v2, `would_bet` gravado ou dado append-only mudou.
- **Decisão 1, referência do `line_move` (correção pré-registrada ANTES de haver dados):** a referência continua sendo a `referenceQuote` do palpite ou o último tick executável (spread ≤ 0,10) até 30 min ANTES do palpite; quando não existe, passa a ser o PRIMEIRO livro executável DEPOIS do palpite (o tick mais cedo ou, para `late_window`, o meio da entrada `first_sight` do mesmo palpite, o que vier antes), sempre observado estritamente antes da entrada que está sendo gravada (`refFromTicks`, `firstSightRef`). `line_ref_at` posterior ao palpite é aceito; posterior à entrada, nunca (`paperRow` ignora).
  - **Evidência (1 consulta):** `value_bets_paper` tinha 24 linhas, só 1 com `line_move` (`first_sight`, `live_book`) e 0 de 4 `late_window` com referência. Nos 4 `late_window`, o palpite foi gravado 2 s depois do primeiro tick do mercado (ainda não negociável) e o primeiro tick executável veio 1,5 a 24 h depois. Nenhuma linha existente é reinterpretada (append-only; a mudança vale só para entradas novas).
  - **Gatilho:** `guard_value_bet_paper` (0057) não restringe `line_ref_at`/`line_ref_mid` no INSERT (só congela no UPDATE) e a trava `line_against` do `late_window` passa a ter referência para disparar, como pré-registrado na 0055. Sem migração.
  - **Consequência esperada:** a trava de linha do `late_window` (série de comparação) começa a valer de fato; o `first_sight` quase sempre continua sem referência (a entrada costuma ser o primeiro livro executável).
- **Decisão 2, série líquida só de exibição:** `wouldBetNet` (edge líquido da taxa ≥ 3% + as mesmas travas de spread, divergência e, só no `late_window`, linha) é calculado na leitura a partir das colunas gravadas (sem coluna nova). `paperClvSummary().net` traz o contador líquido rumo a 150 e o CLV líquido com IC95; `paperCutReasons` separa `betsNet`/`lowEdgeNet`. Mostrado no `BankrollsPanel` e no `MarketRealityBanner` com o rótulo "regra líquida da taxa (só referência; as bancas v2 seguem a bruta)".
  - **Descartado:** trocar a regra das bancas v2 (mudar regra exige banca nova).
- **Decisão 3, liquidez e linha no selo de valor:** `pickOddsView` passa a trazer `askUsd` (tamanho no melhor ask × ask, do MESMO livro ao vivo de onde vem a odd do card: `QuoteResult.askSize`, que é a origem das colunas `team*_ask_size` dos ticks) e `lineMove` desde o primeiro tick executável do mercado (`getLineOpenings`, leitura com service role de `polymarket_odds_ticks` só do meio de abertura, memo por isolate 6 h / 10 min). Sem tamanho: "liquidez desconhecida"; abaixo de US$ 10 (stake mínima da agressiva) o chip fica amarelo. Só exibição: nunca escolhe lado, tier ou portão.
- **Decisão 4 (Designer), um selo de valor só:** card do Painel, destaque do Painel e página da partida usam `pickValueView` + `ValueBadge`; o destaque e a página deixam de calcular "% × odd" bruto sem trava (Grêmio x Zetta mostrava "@1,10 · sem valor", "spread largo" e "EV −18%" ao mesmo tempo). Sem palpite gravado com probabilidade (ex.: ML ainda não gravado), o destaque mostra só "@odd"/"sem odd".
- **O que pode estar errado:** a referência para frente mede movimento desde a abertura negociável, não desde o palpite; se o mercado abriu muito depois do palpite, o `line_move` mistura informação posterior ao palpite (aceito: ainda é anterior à entrada). A leitura de abertura usa só os 12 primeiros ticks negociáveis por jogo.
- **Como verificar:** depois de 24 h, `SELECT entry_policy, count(*), count(line_move) FROM value_bets_paper WHERE recorded_at > '2026-11-09T17:00Z' GROUP BY 1 LIMIT 5`: `late_window` deve ter `line_move` na maioria.

## 2026-11-09 (noite): dona / Claude, Cito Pro pronta e pré-registro dos testes
- **Decisão:** a integração CitoAPI Pro fica pronta e desligada (`CITO_PRO_ENABLED`; passo a passo em `docs/integrations/cito-pro.md`).
  - **Já roda no plano grátis:** o vínculo de séries, autorizado pela dona. Lê o calendário no máximo 1 vez por dia, grava só o id da série em `external_ids` e para abaixo de 20 requisições restantes.
  - **Guarda de veto (Engenheiro de Dados):** o `/matches/upcoming` traz `vetoStatus: "complete"` dias antes, com só "pick", time nulo e mapa repetido (22 de 22 itens observados hoje). Um veto só entra com:
    - série ao vivo ou encerrada, ou horário de anúncio explícito;
    - time em todo ban e pick;
    - mapas sem repetição;
    - pelo menos um ban e um pick.
  - **Data de conhecimento do veto:** é o relógio do servidor no momento em que nós o vimos (`known_at`), nunca o horário declarado pelo provedor.
- **Nenhum palpite, filtro, limiar ou banca muda.** Os três testes abaixo foram declarados antes de existir qualquer dado e só rodam quando a amostra mínima existir.
- **Regras comuns aos três testes:**
  - **Referência:** o fechamento da Polymarket (última cotação negociável antes do início REAL, sem margem, como em `market-scoreboard.ts`).
  - **Ajuste e janela:** o ajuste é `logit(p) = logit(p_fechamento) + β·x`. O β é estimado em janela crescente só com jogos anteriores (walk-forward); vale 0 nos primeiros 50 jogos, que ficam fora da avaliação.
  - **Métrica principal:** Δ log loss (ajustado − fechamento), pareado por jogo.
  - **Intervalo:** IC por bootstrap pareado (`paired-bootstrap.ts`, semente fixa, clusters por dia com 10 ou mais dias). Com Bonferroni para 3 testes, o intervalo é de 98,33% (α = 0,05/3).
  - **Resultado:** "melhora" só se o intervalo inteiro ficar abaixo de 0.
  - **Métrica secundária:** CLV da entrada simulada no ask do livro na hora em que o dado ficou conhecido, contra o fechamento, líquido da taxa da Polymarket. Com o mesmo intervalo.
  - **Olhadas:** uma só, no n mínimo, sem decisões antecipadas.
  - **Prazo:** se o n mínimo não chegar até 2027-03-01, o resultado é "inconclusivo".
  - **Dados permitidos:** só o que tinha `known_at`/`fetched_at` antes do instante do ajuste. Estatística por mapa só via `citoLinesAsOf` (24 h de embargo).
- **(a) Veto conhecido antes do jogo contra o fechamento.**
  - **Hipótese:** o fechamento não precifica todo o veto conhecido antes do início.
  - **x:** soma, nos mapas que sobraram (picks e decider), da diferença de força por mapa do time 1 contra o time 2. A força vem do `map-v2` registrado: o offset por mapa, até a data, com embargo de 24 h.
  - **Amostra:** jogos com veto aceito, `known_at` pelo menos 5 min antes do início real e cotação de fechamento posterior a `known_at`.
  - **n mínimo:** 150 jogos.
  - **Se passar:** vira a trilha de papel sombra nova `veto-papel-v1` (entrada no momento do veto). Nunca vira palpite.
  - **Risco declarado:** a Cito costuma publicar o veto só perto ou depois do início, então o n pode não chegar.
- **(b) Forma por mapa até a data contra o fechamento.**
  - **Hipótese:** a forma recente dos jogadores, reconstruída das linhas por mapa da Cito, traz informação que o fechamento não tem.
  - **x:** média do `rating` dos 5 jogadores da última escalação observada de cada time antes de `t`, contando até 20 mapas por jogador nos 90 dias anteriores; time 1 menos time 2.
  - **Cobertura exigida:** cada jogador com 5 mapas ou mais, e pelo menos 3 jogadores cobertos por time. Senão, o jogo fica fora.
  - **n mínimo:** 300 jogos.
  - **Se passar:** vira a trilha sombra `cito-forma-papel-v1`.
- **(c) Odds de outras casas: sharp contra soft.**
  - **Hipótese:** a casa tradicional mais afiada antecipa o fechamento da Polymarket.
  - **Medidas:**
    - Δ log loss da casa (sem margem, último preço antes do início) contra o fechamento da Polymarket;
    - quando a casa difere 3 pp ou mais do meio da Polymarket no instante `t`, o movimento médio da Polymarket até o fechamento na direção da casa.
  - **n mínimo:** 150 jogos.
  - **Se passar:** vira a trilha `sharp-linha-papel-v1`.
  - **Bloqueio declarado:** a Cito documenta as odds de CS2 como `provider: prediction_market` (provavelmente a própria Polymarket). Só contam linhas com `isTraditionalBook(provider)`; sem elas, o teste fica bloqueado e não roda.
- **Descartado:**
  - usar `lineup-stats`, porque é agregado na data da consulta;
  - usar o veto do placeholder;
  - pôr qualquer dado da Cito no Elo, no ML ou nos portões.
- **Incerteza:** a semântica exata do `timestamp` do webhook, o formato do decider e a existência de um horário de anúncio do veto precisam ser confirmados com dado real (lista em `docs/integrations/cito-pro.md`, seção 8).

## 2026-11-09 (noite): Claude, Cientista Quantitativo, Quant rodada 2 (implementação da própria revisão; dona deu permissão total)
Nenhum palpite, tier, portão, limiar, regra de banca/ledger ou linha append-only muda. Tudo abaixo é avaliação, exibição ou regra de promoção de modelo em teste.
- **Decisão 1, um fechamento só (`engine/market-close.ts`, `closingFromTicks`):** banner dos membros, /modelos e o `vsMarket` do ML usam o MESMO preço: o último tick negociável de `polymarket_odds_ticks` estritamente antes do início REAL (`matches.scheduled_at`) e no máximo 30 min antes dele (mesma janela do fechamento do livro de papel), com os dois lados bid ≤ ask e spread ≤ 0,10, sem margem (meios normalizados). Sem tick válido, vale o snapshot `market_kickoff_snapshots` como reserva rotulada "T-30" (`snapshot_t30`), nunca chamado de fechamento. Leitura com service role só das partidas necessárias, janela por partida (índice `(match_id, observed_at)`), páginas com desempate por id e erro explícito no teto (`market-close.server.ts`). O comentário de `ml-platform.server.ts` que dizia "mesmo fechamento do estudo e do livro de papel" estava errado e foi corrigido.
  - **Evidência (2 SELECTs curtos, `query_database`, ~17h50 UTC):** das 102 partidas com palpite oficial liquidado, 41 têm fechamento por tick, 6 só o snapshot T-30 (antes eram 45 só por snapshot). Nas 39 com os dois: tick a 11,4 min do início real em média, snapshot a 35,4 min; diferença média |Δp| 1,5 pp, máxima 11 pp.
  - **Descartado:** janela de 6 h do estudo `market-correction-study.ts` (um preço de 5 h antes não é fechamento); usar o tick sem limite de idade.
- **Decisão 2, promoção do ML só por família e só da revisão atual:** o histórico da família conta só versões com `params.rev == PIPELINE_REV` (o registro do dataset passa a trazer `params`; sem `params` não conta, falha fechada), então os checkpoints 150/300/450 recomeçam na primeira previsão r3. O `gate` leva `rev` e o servidor confere `target.params.rev == gate.rev` (`familyPromotionAllowed`).
- **Decisão 3, promoção por versão desligada** (`evaluate` em `pipeline.py`; `planMlDecision` no servidor): era uma segunda olhada sem correção e, no servidor, aposentava o campeão antes de promover outro. Fica só a família, só sem campeão; o rollback de campeão significativamente pior continua.
- **Decisão 4, `family_gate` com B = 20 000** (era 2 000: no quantil 1 − 0,000521 sobrava ~1 reamostra na cauda). Bootstrap vetorizado em blocos; o servidor exige `B >= 20 000` (`PROMOTION_MIN_B`). Teste com sementes 1 e 2: |Δ hiAdj| ≈ 0,001 contra largura do IC95 ≈ 0,039 e mesma decisão; 23 testes Python em ~1,3 s.
- **Decisão 5, `researchDisplayGate`:** o map-v2 só aparece com n ≥ 100 E o IC95 do bootstrap pareado (clusters por dia) inteiro abaixo de 0, como o /modelos; pares com os times trocados são virados (1 − p, resultado negado), não descartados.
- **Decisão 6, EV exibido:** o número principal do selo passa a ser o "EV de mercado" = justo sem margem ÷ (ask + taxa por share) − 1 (quase sempre negativo: meio spread + taxa); o EV do modelo fica secundário, rotulado "modelo, não validado (β=0)". "spread largo" esconde os dois; "diverge do mercado" esconde só o do modelo. A Banca Controlada (`controlada-v2`) ganhou o selo "sem vantagem validada". Regras de banca e ledger intactas (mudança de regra = banca nova; não criei controlada-v3).
- **Decisão 7, sombra `market-correction-v1/beta0` (pré-registrada aqui, antes de qualquer linha):** `MARKET_SHADOW_PARAMS` = β 0, α 0, tick negociável ≤ 30 min antes da gravação e antes do início, spread ≤ 0,10, janela T-24h até o início, modelo de entrada do termo β = `elo-series-v1/k24` gravado antes. Uma linha por partida (passo `shadow_mercado` logo depois de `odds_serie`), com p do time 1, versão, Δ vs mercado e as 3 parcelas do logit de maior peso em `inputs`. Entra em `SHADOW_CHALLENGERS` (placar pareado automático), mas `isMarketReference`: nunca promovida, fora da conta de Bonferroni, fora dos "votos" da página da partida, nunca palpite/portão/stake. Mudar β = versão nova, só depois de um teste pré-registrado (`gateBeta`) passar contra o fechamento.
  - **Hipótese/uso:** com β = 0 a linha É o mercado na primeira vista; o Δ log loss dela contra o fechamento mede quanto o preço melhora até o início (o custo de entrar cedo), e contra o Elo mostra o tamanho da distância modelo × mercado. Nenhum resultado foi lido para definir esses parâmetros.
- **Decisão 8, /modelos:** leitura só do campeão + desafiantes registrados (settled/pending), paginação com desempate por id e erro visível no teto em vez de cortar em silêncio; a página mostra a mensagem do erro.
- **Incerteza:** o n de fechamentos por tick ainda é pequeno (41 jogos); nada aqui muda o veredito "sem vantagem" do banner.
- **O que pode estar errado:** (1) o filtro `or` por janela usa valores entre aspas no PostgREST; testado só no formato da string (unitário), não contra o banco; se falhar, o banner e o /modelos mostram erro (não números errados). (2) O palpite ML ainda escolhe a primeira previsão da família sem filtrar revisão (`firstFamilyForecast`); por ~26 h em torno de cada troca de revisão o palpite e o registro da família podem usar previsões diferentes do mesmo jogo. Corrigir exige nova política (pN), não feito aqui. (3) A sombra de mercado grava quando aparece o primeiro livro válido a partir de T-24h; jogos com mercado aberto só perto do início ficam com preço quase de fechamento.
- **Proteção:** no dataset do ML, falha na leitura do fechamento deixa `marketClose` vazio com `marketCloseError` (só avaliação; nunca bloqueia treino/previsão).
- **Como verificar:** em 24 h, `SELECT count(*) FROM shadow_forecasts WHERE model_version = 'market-correction-v1/beta0' LIMIT 1` > 0 e o passo `shadow_mercado` no log do job de pesquisa sem erro; o banner deve mostrar "último tick negociável antes do início real em N jogos"; o painel de ML do admin deve mostrar `vsMarket.sources`.
- **Impacto no lucro:** nenhum direto (EV 0 por construção). Indireto: uma régua só, o fim de uma via de promoção sem correção e o EV exibido honesto reduzem a chance de apostar em vantagem falsa.
## 2026-11-09 (~18h UTC): Claude, Auditor rodada 2 (integridade do banco, selo v2, divulgação)
- **Migrações novas (a aplicar nesta ordem: 0110, 0111, 0112, 0113; nenhuma aplicada por este agente):**
  - **0110, `guard_shadow_forecast` (UPDATE):** `settled` só com o jogo `finished`, o `winner_team_id` derivado igual ao gravado, os mesmos times (qualquer orientação) e o horário aceito (`kickoffDriftAccepted`, 6 h, gravado antes dos dois inícios). `void` só com `settle_reason` não vazio e nos casos em que `shadowSettlementDecision` anula: gravado no início ou depois, jogo cancelado, times trocados, ou terminado com o horário movido além da tolerância.
  - **0110, `protect_prediction`:** o gatilho passa a cobrir INSERT. `created_at` vira o relógio do servidor, `is_pre_match` sai de `matches.scheduled_at` naquele instante e as colunas de resultado nascem vazias. No preenchimento único, os quatro campos vão juntos, só com o vencedor oficial do jogo `finished`, o snapshot com os mesmos times na mesma ordem e o horário aceito (espelho de `verifyForecastIntegrity`), e brier/log loss iguais aos da probabilidade congelada (EPS 1e-15, ±1e-9). `resolved_at` vira o relógio do servidor.
  - **0111, `guard_value_bet_paper` (INSERT):** recalcula a entrada a partir do palpite ligado e das colunas do livro e recusa (23514) o que não bater:
    - `model_p` = lado escolhido de `inputs.probability1` (vale para todas as bases; ML e ensemble gravam o número deles ali), ±1e-9; `basis` igual à do palpite;
    - fonte `live_book`/`odds_tick`; `bid <= ask`; spread ≤ 0,10;
    - `edge = model_p/ask − 1` (±1e-6);
    - `flag` = primeiro de spread > 0,05, sem preço justo ou |p − justo| > 0,15, `late_window` com linha ≤ −2 pp. Aceita a leitura com os limites deslocados em ±1e-9, porque double e numeric divergem exatamente na borda (ex.: 0,65 − 0,5 dá 0,15000000000000002 em JS);
    - `would_bet = edge >= 0,03 e sem flag`; `kelly = would_bet ? min(0,02; ¼·edge/(1/ask − 1)) : 0` (±1e-6);
    - `line_move` = meio na entrada − `line_ref_mid`, com a referência presente só junto e anterior à entrada.
  - **Divergência documentada, o TS vale:** o pedido era "would_bet só com `live_book`". O `paperRow` aplica a mesma regra às entradas `odds_tick`. Essas linhas nunca contam como evidência (`countsAsEvidence` exige `live_book`) e nenhuma banca as aposta (`guard_bank_bet` exige `live_book` com tamanho). Mudar isso seria mudar a regra do livro, não o gatilho.
  - **0112, cadeia de selos v2 (`ledger_digests_v2`):** cada linha da v1 ganha `|sha256(JSON canônico de inputs)` (chaves ordenadas em todos os níveis), com gênese `7x-ledger-genesis-v2` e início em 2026-11-08 (`LEDGER_V2_START`, o primeiro dia que a v1 não tinha selado: a última v1 é 07/11). A v1 continua igual. `sealLedgerDays` sela as três cadeias e devolve `palpites/resultados/v2` (`v2_pendente` enquanto a 0112 não existir, sem quebrar as outras). O texto público fica em `/api/public/ledger/<dia>?v=2`, `/api/public/ledger-chain` ganha `picksV2`, `scripts/ledger-anchor.ts` ancora em `ledger/anchor-v2.csv` e `/auditoria` mostra a terceira tabela.
  - **0113, TRUNCATE:** `REVOKE TRUNCATE` de `service_role`/`authenticated`/`anon` e gatilho `BEFORE TRUNCATE` (por comando, sempre erro) em 17 tabelas só de acréscimo: palpites, papel, bancas, sombras, previsões, as três cadeias de selos, snapshots, ticks, arena (palpites e Coins), mudanças de horário e as 4 `cito_*`. O gatilho também dispara em `TRUNCATE matches CASCADE`.
- **Divulgação:** o card do WinRate (landing e /auth) e o Bot WinRate (abaixo do banner do mercado) dizem que o WinRate público inclui os palpites preliminares de 03/11 e que o placar contra o mercado conta só palpites de modelo gravado com odd, com o n de cada população (`population-note.ts`; `PublicBotStats.population`).
  - **Hoje (SQL):** 139 resolvidos no WinRate público. Desses, 37 são preliminares/exploratórios de 03/11 (24 V), e os 102 restantes são de modelo gravado.
- **Conferência antes da regra (só SELECT, produção, 2026-11-09 ~17h40 UTC):**
  - **Sombras:** 2.021 `settled` passam todas. 271 `kickoff_changed` são anulações antigas, e 267 delas seriam recusadas hoje: 162 de jogos terminados com deslize ≤ 6 h (regra antiga de 3 h) e 105 de jogos `postponed`/`live` (anuladas antes do `kickoff_pending`). As outras 4 (terminados com deslize > 6 h) passam. São preenchimento único, então o gatilho não volta nelas. Dos 154 pendentes já iniciados, todos esperam.
  - **Previsões:** 261 linhas, todas `is_pre_match` e gravadas antes do início. Os 169 resolvidos batem em vencedor, times, horário, brier e log loss. Os 10 pendentes de jogos terminados têm os times trocados e o TS também os pula.
  - **Papel:** desde 16h UTC, 0 de 7 linhas seriam recusadas. Antes disso, 12 de 24 seriam, pelas regras antigas (6 `pick_quote`, Kelly sem aposta, sem flags). O gatilho é só de INSERT.
- **Teste de comportamento:** Postgres 16 local, `scripts/db-guards/run.sh`, com esquema mínimo das colunas de produção e linhas de papel geradas pelo `paperRow` real, mais cópias adulteradas. Resultado: 63 de 63 cenários ok.
- **Descartado:**
  - reescrever a cadeia v1 para incluir os inputs: quebraria a âncora externa;
  - re-liquidar as 267 anulações antigas das sombras: o preenchimento é único e o placar pareado é simétrico;
  - exigir `live_book` para `would_bet` no gatilho: muda a regra do TS.
- **Incerteza:** a v2 depende de o JSON vindo do PostgREST ser lido igual pelo selador e pela rota pública (os dois usam o mesmo `JSON.parse` + `canonicalJson`). Quem recalcula fora precisa dos `inputs`, que não são públicos. A v2 prova imutabilidade, não o conteúdo.
- **Impacto no lucro:** nenhum direto. O banco passa a recusar números de entrada, resultados de sombras e previsões que não saiam da regra, e o TRUNCATE de um livro inteiro.
## 2026-11-09 (~17h45 UTC): Gestor de Banca rodada 2 — controlada-v3 pré-registrada
Escrito ANTES do código e de qualquer aposta da banca nova (dona: "implementar tudo que os revisores pedirem"). Nenhum palpite, `would_bet` gravado, regra de `agressiva-v2`/`controlada-v2` ou linha append-only muda. Mudar qualquer item abaixo exige banca nova (`controlada-v4`) e migração nova.
- **Banca `controlada-v3` (US$ 50 fictícios, sem recarga):**
  - **Candidatas:** só entradas `first_sight` de `value_bets_paper` (palpite oficial), `entry_source = live_book`, `entry_ask_size` conhecido, livro observado no máximo 30 min antes da aposta, jogo `upcoming` antes do início. No máximo 1 aposta por jogo (`match_id`) na banca.
  - **Preço do mercado `m`:** justo sem margem do MESMO livro ao vivo da entrada, com os dois lados: spread do lado escolhido (`entry_ask − entry_bid`) ≤ 0,05, spread do outro lado (`entry_opp_ask − entry_opp_bid`, colunas novas da migração 0130) ≤ 0,05, soma dos meios ≥ 0,98; `m = meio_escolhido / (meio_escolhido + meio_outro)`, e tem de bater com o `market_fair` gravado (±1e-6). Entradas sem o outro lado (todas as anteriores à 0130) nunca são apostadas.
  - **Probabilidade:** `p = sigmoid(logit(m) + Σ β_k·x_k)`, β congelado na versão `beta0`: nenhuma variável, todos os β = 0, logo `p = m`. O gatilho exige `beta_version = 'beta0'` e `p = m`. Um β ≠ 0 só entra depois de um teste pré-registrado aprovado contra o fechamento e com banca nova.
  - **Aposta:** só se o edge LÍQUIDO da taxa da Polymarket `p / (ask + 0,05·ask·(1−ask)) − 1 ≥ 3%`, odd 1/ask ≥ 1,50.
  - **Stake:** 1/4 de Kelly sobre a odd líquida `o = 1/(ask + taxa)`: `f = 0,25·(p·o − 1)/(o − 1)`, teto de 2% do disponível; soma do dia (jogos com início no mesmo dia UTC) ≤ 6% do saldo; nunca acima de `size × ask`; mínimo US$ 0,50; centavos arredondados para baixo.
  - **P&L e saldo:** líquidos da taxa: ganho = `stake·(1/(ask + taxa) − 1)`, perda = −stake, void = 0 (o gatilho confere ±0,01).
  - **Parada:** se a queda máxima desde o pico (caminho do saldo liquidado, ordem de liquidação) chegar a 20%, o GATILHO recusa toda aposta nova da banca (`bank_bet_stop_drawdown`), de forma permanente; a banca só volta como banca nova, depois do Auditor. As abertas continuam liquidando.
  - **Contador próprio:** 150 apostas da v3 que contam como evidência (livro ao vivo, `market_fair` gravado, não void) com fechamento; métrica = CLV LÍQUIDO `fechamento / (ask + taxa) − 1`; regra = n ≥ 150 e IC95 (bootstrap da média, B = 2.000, semente 20261109) inteiro acima de 0. Não soma com o contador das outras bancas.
  - **Consequência esperada, declarada antes:** com `beta0` a banca NUNCA aposta. Prova: `m ≤ meio/0,98 ≤ ask/0,98 ≈ 1,0204·ask`, logo edge líquido ≤ 2,04% < 3%. É o nulo honesto ("sem informação validada, não aposta") e a estrutura pronta para o primeiro β aprovado. Zero apostas NÃO é falha.
- **Correção do diário (só acréscimo):** a recomendação de 13h35 "entrada reavaliada até T−10 min" está errada. Qualquer janela de reavaliação termina em **T−35 min**: o fechamento válido (0057) precisa de tick estritamente depois da entrada e no máximo 30 min antes do início real, e o job de pesquisa roda a cada 5 min; uma entrada depois de T−30 nunca teria CLV. A `controlada-v3` usa só `first_sight` (sem reavaliação); uma janela de reavaliação seria série/banca nova, pré-registrada.
- **`agressiva-v2` reetiquetada (só rótulo e apresentação; id e regra iguais):** "Controle: custo de apostar todo palpite sem vantagem". Mostra o CLV das próprias apostas, o ROI líquido da taxa primeiro e não tem regra de parada (é o controle; parar o controle esconderia o custo).
- **Regra de dinheiro real:** `evidenceGate` passa a usar a série LÍQUIDA da taxa (`paperClvSummary().net`); a série bruta continua visível com o rótulo "não decide". Mesmo passando, apostar de verdade exige validar contra uma casa `.bet.br` (a Polymarket é bloqueada no Brasil).
- **IC95 do ROI:** bootstrap pareado por aposta da RAZÃO Σpnl/Σstake (B = 2.000, semente 20261109), no lugar da média sem peso do retorno por aposta (que dava a uma aposta de US$ 0,50 o mesmo peso de uma de US$ 10).
- **Pior caso por banca:** o painel mostra a queda desde o pico se todas as abertas perderem (`(pico − (saldo − em jogo)) / pico`).
- **Kelly legado:** toda leitura de `kelly_stake` passa a filtrar `would_bet = true`. Evidência: `SELECT entry_policy, would_bet, count(*) FILTER (WHERE kelly_stake > 0) FROM value_bets_paper GROUP BY 1, 2` deu 3 linhas `first_sight` com `would_bet = false` e Kelly > 0 (gravadas antes da regra "Kelly 0 fora de aposta").
- **Descartado:** dar à `controlada-v2` uma parada no gatilho (mudaria a regra registrada dela; fica só o aviso de exibição) e usar o `model_p` dos palpites como `p` da v3 (nenhum modelo bate o fechamento; seria apostar o erro do modelo).
- **Como verificar:** depois da 0130 aplicada, `SELECT count(*) FROM bank_bets WHERE bank = 'controlada-v3'` deve continuar 0 enquanto `beta0`; um insert manual com edge líquido < 3% deve falhar com `bank_bet_no_net_value`.
## 2026-11-09 (~18h UTC): Claude, Engenheiro de Desempenho (Desempenho rodada 2)
- **Decisão:** três mudanças de leitura e de layout. Nenhum número, palpite, portão, limiar ou registro muda.
- **1. Página da partida:**
  - O dossiê é pedido sem notícias (`getPregameInsights({matchIds:[id]})`), pelos dois caches. As notícias vêm de `getMatchNews` (`findFreshCS2Context` + `newsAlerts`) numa consulta à parte e só são acrescentadas na tela.
  - Antes, `includeNews` furava os dois caches e esperava a busca externa.
  - Espaço reservado (CLS): o "Analisando…" do celular tem 95 px, a altura de um palpite sem selo (Skippar: 60 px; palpite com odd e selo: 141 px). Entre 06 e 09/11, 80 de 125 jogos tiveram palpite.
  - O aviso bot × mercado reserva 157 px no celular (antes 66 px).
  - O aviso de boas-vindas só abre depois das fontes (no máximo 3 s). O refluxo do texto dele sozinho dava CLS de 0,11 a 0,14 na primeira página de cada visita.
- **2. Elo no servidor (`getMatchElo`):**
  - O navegador baixava 5 páginas OFFSET (5.000 jogos, 346 KB) e rodava `buildEloReport`.
  - Agora o servidor monta o relatório uma vez a cada 5 min para todos (cache compartilhado) e devolve só a fatia do jogo: 1,4 KB.
  - `eloReportQuery` (admin e /historico) passa a usar `pageByKickoff`.
- **3. Cache compartilhado (`shared-cache.server.ts`, migração 0120 `shared_cache`, só service role):**
  - Níveis: memória por isolate, depois a tabela.
  - Regras: chamado depois da autenticação; TTL contado da hora do cálculo; dedupe em voo; gravação em `waitUntil`; JSON acima de 512 KB nunca gravado (o banco tem limite de 640 KB); qualquer falha da tabela = calcula direto.
  - Aplicado a: `getBotWinrateDashboard` (60 s, que agora só carrega na aba "Apostas com odds"), `getPregameOpinionHistory` (30 s; o flag de admin entra na chave; busca e intervalo de datas não usam o cache), `getBankrolls` (60 s), `getValveRanking` (6 h) e o Elo do item 2.
  - Independência do usuário conferida em `pg_policies`: SELECT `true` para `authenticated` em `pregame_opinions`, `bot_picks`, `bot_pick_reviews`, `predictions`, `bot_catalog_signals`, `matches`, `teams` e `tournaments`. `bot_winrate_metrics` é SECURITY INVOKER e não usa `auth.uid`.
- **Evidência (scripts em `/tmp/claude-0/-home-user-pixel-perfect-replica/1261eb4d-ade3-5e3c-bace-310eaf985842/scratchpad/r13/`):**
  - **Dossiê no site no ar** (`dossier-nonews.cjs`): o mesmo pedido da página com e sem `includeNews`, 3 jogos x 2 repetições.
    - Dossiê: 2,4-6,2 s (mediana 5,4 s) -> 0,18-2,2 s (mediana 0,54 s).
    - Palpite visível no desktop: mediana 7,3 s -> 2,4 s.
    - Mesmo texto no quadro do palpite nos 3 jogos (com palpite e Skippar).
  - **Elo** (`bytes.cjs`, `elo-compare.ts`):
    - Antes, no ar: 5 pedidos REST, 346 KB, 223-500 ms cada, em série.
    - Depois, local: 1 função, 1,4 KB; 12-18 ms com cache quente, ~1,0 s a frio.
    - Conferido no banco real com a sessão de membro: 5.000/5.000 ids iguais e 55/55 previsões idênticas.
    - O texto da aba Modelo é idêntico no ar e no local em 6 jogos (3 com previsão registrada, 2 preliminares, 1 exploratório: 41,7% x 58,3%, Elo 1399/1457, 4.283 séries, 2.469 avaliações).
  - **CLS no celular** (`cls-local.cjs`: Pixel 5, CPU 4x, fontes atrasadas 2,5 s, respostas reais do site no ar reproduzidas; mesmo script antes e depois, 3 repetições):
    - Partida: 0,187-0,270 -> 0,016-0,030.
    - `/bot-winrate`: 0,168-0,195 -> 0,005.
    - No ar antes (`mpage.cjs`, 4G): partida 0,144-0,244 e `/bot-winrate` 0,164-0,194.
  - **Funções no ar antes** (`fntimes.cjs`, n=3 por página): histórico de palpites 0,8-1,6 s, Bot WinRate 0,78-1,7 s (carregado até na aba padrão), bancas 0,1-1,3 s, ranking Valve 0,66-0,79 s.
  - **Depois, local, cache quente:** histórico de palpites 78-320 ms (inclui o `has_role`), Bot WinRate 8-10 ms, Valve 18-144 ms.
  - **Referência da leitura de tabela:** o select de `pregame_insight_cache` tem média de 83,5 ms (n=257, `pg_stat_statements`).
- **Incerteza:**
  - O nível da tabela não foi exercitado de ponta a ponta: o servidor local não tem a chave de service role. Foi coberto por testes com um banco falso.
  - Os ganhos entre isolates no ar só aparecem depois do deploy e da migração 0120.
  - Os tempos locais (dev) não são os de produção.
- **O que pode estar errado:**
  - Um dossiê em cache pode ter até 180 s, igual ao Painel.
  - O histórico de palpites e o Bot WinRate podem mostrar um acerto ou uma liquidação até 30 ou 60 s depois.
  - O "Skippar" no celular encolhe 35 px depois de carregar (antes, o palpite crescia 43-89 px).
  - Sem a migração 0120, a tabela falha e tudo cai no cache de memória (comportamento seguro, testado).
- **Como verificar depois do deploy:**
  - Rodar de novo `mpage.cjs` (CLS < 0,1 no celular) e `fntimes.cjs`.
  - `SELECT key, computed_at, octet_length(payload::text) FROM shared_cache ORDER BY computed_at DESC LIMIT 20`.
  - `pg_stat_statements` de `matches` com `select=id,team1_id,...` (as páginas do Elo) deve cair.
- **Impacto no lucro:** nenhum direto. O palpite aparece ~5 s antes na página da partida, que é onde se decide a aposta, e o banco pequeno tem menos carga.

## 2026-11-09 (~19h UTC): Claude — rubrica de avaliação v1 congelada (pedido da dona)
- A dona pediu ciclo contínuo auditoria → correção → reavaliação com critérios objetivos, fixos e verificáveis definidos antes de cada rodada, proibindo manipular notas, flexibilizar critérios ou mudar a metodologia para chegar a 10; se faltar dado, infraestrutura ou vantagem estatística, a nota fica abaixo de 10 com o impedimento documentado.
- Correção de metodologia: nas rodadas 1 e 2 eu instruí os revisores que "falta de amostra / não bater o mercado não tira nota se o mecanismo está certo". Isso era um critério mais brando; deixa de valer. As notas das rodadas 1–3 (dadas sob aquela instrução) não são comparáveis com as da v1 e não entram no relatório final como notas válidas.
- Nova regra: `docs/agents/rubrica-avaliacao.md` v1 — 10 critérios binários por área (nota = soma, evidência reproduzível obrigatória), critérios de resultado reprovam enquanto não cumpridos, avaliador independente de quem implementou, ≥ 3 sondagens novas por rodada, rubrica congelada (mudança só em nova versão registrada aqui, nunca para facilitar critério reprovado).
- Quant (rodada 3, sob o critério antigo) achou defeito ativo: o palpite ML (`mlForecastsFor`) pega a primeira previsão da família sem filtrar `params.rev`, enquanto a promoção conta só a revisão atual (9 de 15 jogos das próximas 30 h tinham a primeira previsão de versão sem rev). Correção em andamento (nova política de palpite, pré-registrada antes do código).

## 2026-11-09 (~19h30 UTC): Claude — REGRA SUPREMA registrada (pedido da dona)
- Zero custo + supremacia quantitativa + performance extrema, agora a primeira regra do AGENTS.md para todos os agentes. Remoções destrutivas/irreversíveis e mudanças críticas em produção passam a exigir aprovação da dona (substitui, para esses casos, a permissão geral anterior); deploys e correções não destrutivas seguem autônomos.
- Ordem pedida pela dona: primeiro terminar a rodada v1 da rubrica e as correções em andamento (ML por revisão, Auditor v1, Designer v1); depois iniciar a nova fase (exploração do ecossistema gratuito, simplificação, latência, modelos), com implementação real, testes e benchmarks.
## 2026-11-09: política de palpite p7 pré-registrada — palpite ML só da revisão atual
Quem: Claude, a partir do Cientista Quantitativo (defeito ativo; item (2) de "O que pode estar errado" da rodada 2). Registrado ANTES do código.
- **Regra (p7, `PICK_POLICY_VERSION = "p7-2026-11-09"`):** a previsão ML usada como palpite é a PRIMEIRA gravada antes do início por uma versão da família exibida cuja `params.rev` é igual à `params.rev` da versão exibida (`currentRevVersions`, espelho de `version_current` em `ml/cs2ml/pipeline.py`). Versão exibida sem `params.rev` = não há palpite ML (falha fechada). Empate de horário continua resolvido pela ordem alfabética da versão.
- **Versão exibida (`mlDisplayVersion`):** o campeão continua prioritário; sem campeão, só desafiantes da família `lgbm_v2` com `params.rev` preenchida entram, e vale o mais novo deles (a revisão mais nova é a do desafiante mais recente que tem revisão). Sem nenhum, o tier ML se abstém.
- **Votos de modelos ML na página da partida:** só versões da revisão da versão exibida (pré-r3 não vota).
- **Append-only:** palpites já gravados em `pregame_opinions` nunca mudam; p7 vale só para registros novos (`inputs.policyVersion`), e o registro passa a guardar `inputs.mlRev`.
- **Evidência (SELECT leve, `query_database`, ~19h UTC):** dos 15 jogos `upcoming` das próximas 30 h com previsão `lgbm-v2-*`, 9 tinham a primeira previsão vinda de uma versão sem `params.rev` (pré-r3, sem o embargo de 24 h dos mapas/VRS); os 15 têm previsão de `lgbm-v2-20261109-ab89e37c` (r3, o desafiante mais novo). A promoção da família (`_evaluate_families`) já excluía essas previsões; o palpite não.
- **Efeito esperado:** nos jogos em que a primeira previsão era pré-r3, o palpite ML passa a vir da primeira previsão r3 (pode cruzar ou deixar de cruzar 60%). Sem n para medir acerto; a mudança é de integridade (o palpite usa a mesma população que a avaliação).
- **Descartado:** manter `firstFamilyForecast` sobre todas as versões da família (palpite e avaliação com populações diferentes); usar a previsão mais nova (reabre chances de cruzar 60%, p4).
## 2026-11-09 (~19h UTC): Claude, Auditor v1 — correções
- **Migrações novas (a aplicar nesta ordem: 0140, 0141; nenhuma aplicada por este agente):**
  - **0140, privilégios das 17 tabelas só de acréscimo (lista = 0113):**
    - sem DELETE para `service_role`, `authenticated` e `anon`;
    - `authenticated` só com SELECT; `anon` sem nenhum privilégio;
    - sem UPDATE do service role nas 10 tabelas sem coluna de preenchimento único: as três cadeias de selos, snapshots, ticks, `arena_coin_grants`, `fixture_schedule_changes` e 3 `cito_*`.
  - **Divergência do pedido:** `cito_webhook_events` mantém UPDATE. `processCitoWebhook` preenche uma vez `processing_status`/`linked_match_id`/`error_code` (o gatilho da 0100 guarda). As outras 6 que mantêm UPDATE também têm resultado preenchido depois: palpites, papel, bancas, sombras, previsões e arena.
  - **Conferência antes (só SELECT, produção):**
    - grants: o `service_role` tinha DELETE em 16 das 17 tabelas e UPDATE em todas, menos `ledger_digests_v2`;
    - `authenticated` tinha INSERT em `arena_picks`;
    - nenhum `.delete()` no código;
    - todos os `.upsert()` nessas tabelas usam `ignoreDuplicates: true`, ou seja, ON CONFLICT DO NOTHING, que só precisa de INSERT (testado: DO UPDATE é recusado);
    - `arena_coin_grants` só é escrita por `admin_grant_coins` (SECURITY DEFINER, dono postgres), e nenhuma outra função faz UPDATE/DELETE nelas.
  - **D3, arena:** nenhum caminho do navegador insere, atualiza ou apaga em `arena_picks`. `placeArenaPick` usa `supabaseAdmin` e a liquidação roda no servidor. Saem o INSERT do `authenticated` e a política "Own arena picks insert". As políticas mortas "Admins insert/update/delete" de `predictions` (0000, sem o privilégio correspondente) saem também.
  - **0141, D2:** `guard_value_bet_paper_opp` passa a exigir `entry_opp_ask/bid` no INSERT quando há `market_fair`. O resto do corpo é idêntico ao da 0130, o que o teste confere.
    - Vale para `live_book` e também `odds_tick`. Decisão pelo código: o `paperRow` só tem fair quando os dois lados são executáveis e então grava o outro lado, nas duas fontes.
    - Em produção, as 25 linhas `live_book` com fair e sem o outro lado são de antes da 0130 (até 18:32 UTC). A regra é só de INSERT.
- **D1, bancas:** o regex `SKIP` engolia recusas de regra. Agora só três corridas reais ficam em silêncio: chave duplicada, `bank_bet_over_available_balance` e `bank_bet_one_per_fixture`.
  - Qualquer outra recusa do gatilho ou CHECK (23514) é contada por banca e motivo no passo `bancas` (`0/0 recusas: agressiva-v2 bank_bet_stale_entry=1`). Também vai para `issues` no log da pesquisa, e o job fica `partial`.
  - A controlada-v3 com beta0 nunca tenta apostar, porque p = m ≤ meio/0,98 ≤ ask/0,98 e o edge líquido fica < 2,1% < 3%. O teste cobre isso numa grade de livros. Se o banco recusar `bank_bet_no_net_value`, é divergência TS/SQL e aparece.
- **D4, `mercado` "erro: falha":** o log de 14:52 UTC é anterior ao commit 6d6a3e0 (15:40), que já trocou o texto por `stepErrorText`.
  - Agora o executor de passo é `runResearchStep`, exportado e testado com um erro PostgREST em objeto.
  - O mesmo "falha" sem causa também saiu das `issues` da liquidação, das subetapas do sync de rosters/live e de `recordScheduleChanges`, via `src/lib/error-text.ts`.
- **Testes:**
  - `auditor-v1-migrations.test.ts`: a lista bate com a 0113 e o AGENTS.md, e falha se faltar uma tabela (conferido tirando `cito_odds_observations`). Também varre o código atrás de escritas indevidas e confere que o corpo da 0141 é o da 0130 mais a regra.
  - `bankrolls-refusals.test.ts`: 6 de 8 falham no código antigo, entre eles "expected 0 to deeply equal {placed: 0, refused: {agressiva-v2 bank_bet_stale_entry: 1}}".
  - Comportamento em Postgres 16 (PGlite, `scripts/db-guards/run-pglite.ts`, mesmos arquivos do `run.sh` mais `30_grants.sql`): 128 de 128 cenários ok, e `verify-append-only-grants.sql` volta 0 linhas. Sem 0140/0141, 32 cenários falham.
- **Depois de aplicar:** rodar `scripts/db-guards/verify-append-only-grants.sql` como dono. Tem que voltar 0 linhas; hoje volta 31.
- **Impacto no lucro:** nenhum direto. Um livro não pode mais ser apagado nem reescrito pelo privilégio, e uma aposta recusada pelo banco deixa de sumir em silêncio.
## 2026-11-09 (~19h15 UTC): Claude, Caçador de Bugs v1 — correções
- **1. Elencos parados desde 15:07 UTC (média):**
  - **Bug:** todo `scheduled_rosters` de 16:37 a 18:52 (7 de 7) terminou `skipped` "fila: pesquisa em andamento"; o `scheduled_history_cs2` das 15:37 também.
  - **Causa:** a rotação gerenciada chama os slots :07/:22/:37/:52, os mesmos minutos em que a pesquisa (a cada 5 min, 1,8-2,8 s nesses slots, prioridade 20) começa; elencos (prioridade 10) chegavam 0,13-0,83 s depois e cediam sempre. A rotação ignora as linhas `skipped` e volta a escolher elencos, que voltavam a colidir.
  - **Correção:** um job da fila com orçamento, bloqueado SÓ por um job curto de prioridade maior (`SHORT_HEAVY_JOBS` = pesquisa; `queueWaitWorthy`), mantém a linha `running` e reconfere a cada 1,5 s por até 10 s, deixando 12 s para o trabalho (`queueWaitBudgetMs`); atrás de liquidação, completa, mesma prioridade ou grupo do feed nada muda. Sem orçamento (chamada inline do GitHub) não espera. A pesquisa não cede; nenhuma execução simultânea nova (o elenco começa depois que a pesquisa fecha).
  - **Alternativa descartada:** a pesquisa ceder a vez (aging) — ela tem passos com janela (snapshot de kickoff, ticks de 5 min na última hora) e não sabe quando o slot do elenco chega.
  - **Testes:** `src/lib/engine/job-queue-wait.test.ts` (as 7 colisões reais) e `src/lib/job-queue-wait.server.test.ts` (sequência real das 18:52); com o código antigo o teste principal sai `run:false`.
  - **Verificação pós-deploy:** `SELECT status, started_at FROM data_sync_logs WHERE job_type='scheduled_rosters' ORDER BY started_at DESC LIMIT 5` deve mostrar `success` na hora seguinte.
- **2. Página de partida encerrada mostrava "Skippar" para palpite registrado (média):**
  - **Bug:** /partidas/1b4bd1c3 (ensemble, won, p1 0,742), 5aedb1bd e a2cbca63 (ensemble, lost) mostravam "7X BOT Skippar" (Playwright, sessão de membro, 390 px).
  - **Causa:** o dossiê só é pedido com `pregamePickEligible` ou ao vivo; com o jogo `finished`, `insight` fica vazio, o "Analisando…" some e o quadro cai em "Skippar".
  - **Correção:** para `finished`/`cancelled`, o quadro lê a linha do jogo em `pregame_opinions` (RLS de membro) e mostra o palpite congelado com `frozenBotPickFromOpinion` + `ledgerPickVisual`, a mesma fonte do Painel, com o resultado ("acertou"/"errou"); sem palpite: "Sem palpite registrado", "Palpite anulado" ou "Sem palpite (o bot se absteve)", nunca "Skippar" (`src/lib/closed-match-pick.ts`). Não recalcula nada.
  - **Painel:** a lista "Encerradas" não mostra palpite (nem "Skippar"), então não tem o mesmo erro.
  - **Teste:** `src/components/match-live-workspace-closed.test.tsx` renderiza a página real; o código antigo mostra `["7x BotSkippar","7x BotSkippar"]`.
- **3. Regressão do lease da pesquisa (commit 2de13e9):** `src/lib/scheduled-research-lease.test.ts` (duas linhas running: a mais nova fecha `skipped` sem rodar passo; empate pelo menor id). Falha com o arquivo de `2de13e9^` (`git archive`: 'success' em vez de 'skipped') e passa em 2de13e9 e no atual.
- **Impacto no lucro:** nenhum direto. Elencos de kickoff e mapas da Liquipedia voltam a ser coletados de hora em hora (evidência e sinais de risco), e a página da partida deixa de esconder o palpite contado depois do jogo.
## 2026-11-09 (~19h30 UTC): Gestor de Banca v1 — correções
Correções pedidas pela avaliação do Gestor de Banca (critério 1, D1-D5). Nenhuma regra de banca, palpite, `would_bet`, linha append-only ou migração muda; nada foi escrito no banco (só SELECTs leves de esquema e contagem).
- **Critério 1 / D2: teste de comportamento versionado de `guard_bank_bet`.**
  - `scripts/db-guards/30_bank_bets.sql`: um caso por tentativa de violação, com rótulo `bank:<erro esperado>:<variante>`. O `expect_err` confere que o comando falha COM AQUELE erro (mensagem ou nome da restrição), não com qualquer erro. Casos `bank:ok:*` provam que a regra não recusa tudo.
  - Cobre: banca arquivada (v1 x2), depois do início (começado; sem horário), preço diferente da entrada de papel (preço, jogo, time, entrada inexistente), entrada não `first_sight`, odd < 1,50 (1,43 e 1,49), livro > 30 min, fonte `odds_tick`/`pick_quote`, tamanho desconhecido, stake acima da profundidade (e stake nulo), mínimo US$ 10 da agressiva, mínimo US$ 0,50 da v3, saldo disponível (e o dinheiro em jogo conta), exposição de 50%, `would_bet` da controlada-v2, Kelly 2% da v2, 1/4 de Kelly da v3, teto de 6% por dia na v2 e na v3 (e outro dia UTC não conta), uma aposta por jogo na v3, livro da v3 (sem o outro lado, spread largo de cada lado, soma dos meios < 0,98), probabilidade da v3 (p ≠ m, market_p ≠ m, beta ≠ beta0, p ausente), edge líquido < 3% com beta0, colunas de probabilidade fora da v3, parada de 20% (19,8% ainda aposta; 21,8% bloqueia), DELETE (aberta e liquidada), resultado só uma vez (resultado, P&L e `settled_at`), resultado diferente do papel (papel pendente, ganhou x perdeu, void x perdeu), P&L errado (v2 líquido recusado, v3 bruto recusado), resultado parcial, resultado no INSERT, colunas congeladas, banca desconhecida (check), e as regras do lado oposto do papel (0130).
  - **Por que há um livro sintético:** com `beta0` (p = m) e um livro honesto, `m ≤ ask/(soma dos meios) ≤ ask/0,98 < 1,03 × (ask + taxa)`, então `bank_bet_no_net_value` sempre dispara antes e as checagens de Kelly, uma por jogo e teto diário da v3 são inalcançáveis. Elas são exercitadas com um livro cruzado (bid 0,60 > ask 0,50), inserido como fixture com o gatilho do papel desligado; o gatilho real do papel (0111, `value_bet_paper_not_executable`) nunca aceitaria esse livro.
  - `run.sh` (Postgres local) aplica 0110-0113 e **0130** (lista em `migrations.list`) e roda o arquivo novo. `run-pglite.mjs` roda os mesmos arquivos em PGlite para máquinas sem superusuário Postgres. O PGlite NÃO virou dependência (≈ 27 MB; REGRA SUPREMA): instala-se fora do repositório e o caminho vai em `PGLITE_DIR` (instruções no cabeçalho). Resultado: 148 casos, 0 falhas.
  - `src/lib/db-guards/bank-guard-coverage.test.ts` (vitest) lê a migração mais recente que define `guard_bank_bet` e falha se algum `RAISE` tiver menos casos rotulados do que pontos de `RAISE` com aquele erro, ou se `migrations.list` não incluir essa migração. Uma migração nova com regra nova (ex.: 0140/0141 do Auditor) quebra esse teste até ganhar caso em `30_bank_bets.sql` e entrar na lista: é o comportamento pedido.
- **D1: a série líquida decide no `MarketRealityBanner`.** O texto "Regra de evidência" agora é o da série líquida da taxa da Polymarket (`paper.gate` = portão da série líquida, `marketRealityPaper` puro em `src/lib/market-reality-paper.ts`). A série bruta aparece como "Mesma regra na série bruta … (não decide)" (`paper.grossGate`), igual ao `BankrollsPanel` e ao `bankroll.functions.ts`. A chave de cache passou para `market_reality:v3` e a da consulta para `market_reality_v5`, para nenhum isolate ou navegador servir o significado antigo. Só textos e dados mudaram; o layout do banner não.
- **Critério 3:** `bankrolls-v3.test.ts` confere `ci.lo ≤ Σpnl/Σstake ≤ ci.hi` em 30 carteiras aleatórias (semente fixa, 10-99 apostas, stakes US$ 0,50-20, odds 1,49-3,33, com void).
- **D3:** "Apostado hoje … (teto de 6%)" sai só para bancas com `dailyCap` declarado em `BANKS` (controlada-v2 e controlada-v3, as duas em que o gatilho impõe o teto), via `bankToday`. A arquivada controlada-v1 não mostra mais. Um teste confere que a lista de `dailyCap` é exatamente a lista `NEW.bank IN (...)` do teto diário na migração do gatilho.
- **D4:** `loadBankrolls` lê `bank_bets` e as duas leituras de `value_bets_paper` em páginas de 1.000, ordenadas com desempate por `id`, e falha com erro visível no teto (`pageBankrolls`, mesma regra do `pageStrict`). As leituras por lista de ids (jogos, entradas) vão em blocos de 200 e falham em erro, sem banca vazia em silêncio. Hoje há 13 apostas e 36 entradas de papel; o `.limit(5000)` antigo ainda não cortava nada, mas a API devolve no máximo 1.000 linhas por resposta por padrão.
- **D5: limitação aceita, regra NÃO alterada.** O teto de 6% por dia (v2 e v3) soma os stakes pelo `scheduled_at` ATUAL dos jogos, no gatilho e no painel. Se um jogo é remarcado para outro dia UTC depois da aposta, o stake dele muda de dia. Isso pode liberar espaço no dia original ou estourar o novo dia, sem que nenhuma aposta já feita seja tocada. Congelar o dia do stake na aposta muda a regra do gatilho, e isso exige banca nova (ex.: `controlada-v4`) e migração nova; por isso fica documentado, não corrigido. Efeito máximo: um dia pode passar de 6% do saldo pelo stake de jogos remarcados para ele (cada aposta continua limitada por Kelly ≤ 2%). Como verificar: `SELECT b.bank, b.recorded_at, m.scheduled_at FROM bank_bets b JOIN fixture_schedule_changes c ON c.match_id = b.match_id AND c.observed_at > b.recorded_at JOIN matches m ON m.id = b.match_id` lista as apostas cujo jogo mudou de horário depois da aposta.
- **Corpo testado = corpo no ar:** `md5(prosrc)` de `guard_bank_bet` em produção (2026-11-09 ~19h20 UTC) é `d6fef654ef69b3e891de4fb505059cad` (7.880 caracteres). É exatamente o corpo da 0130 sem as linhas de comentário. Os gatilhos `bank_bets_guard` / `value_bets_paper_opp_guard` e as restrições de `bank_bets` do esquema local foram copiados de `pg_get_triggerdef` / `pg_get_constraintdef` de produção.
- **Incerteza:** o PGlite é Postgres 17 e produção roda outra versão. As regras usam só SQL/PL/pgSQL padrão.

## 2026-11-09 (~20h UTC): Engenheiro de Dados v1 — correções
Quem: Claude, a partir da avaliação v1 (rubrica `docs/agents/rubrica-avaliacao.md`, Engenheiro de Dados, critérios 4 e 6). Migração NÃO aplicada: fica para a dona aplicar (mudança em produção).
- **Critério 6 (proveniência), decisão:** migração `0150_entity_provenance_columns.sql`, só de metadados, em 12 tabelas de entidade. `source_id` entra como `ADD COLUMN ... NOT NULL DEFAULT '<fonte>'` (constante guardada no catálogo, `attmissingval`: sem reescrita, sem varredura, sem UPDATE, então os gatilhos append-only não disparam e as linhas antigas leem a fonte, que é única por tabela); `source_url`/`fetched_at` que variam por linha entram nulos e os gravadores preenchem daqui em diante (`fetched_at` ganha `DEFAULT now()` em comando separado, que só vale para INSERT novo). Sem GENERATED, ALTER TYPE, índice, constraint ou UPDATE; `lock_timeout = 5s`.
  - Tabelas e tamanho (`pg_total_relation_size`, produção, ~19h40 UTC): liquipedia_map_results 3984 kB (+source_id), valve_ranking_entries 2968 kB (+source_id 'valve'), polymarket_odds_ticks 2416 kB (+source_id), faceit_player_snapshots 1064 kB (+source_id, +fetched_at), pandascore_roster_observations 352 kB (+source_id, +fetched_at), market_kickoff_snapshots 120 kB (+as três), fixture_schedule_changes 64 kB (+as três), liquipedia_map_vetoes 32 kB (+source_id, +source_url), faceit_webhook_events 32 kB (+source_id), faceit_team_snapshots 24 kB (+source_id, +fetched_at), match_maps 24 kB (+source_url), map_pool_periods 16 kB (+fetched_at). As 4 últimas fora da lista da avaliação foram achadas pela consulta em `information_schema.columns`; `market_kickoff_snapshots` também não tinha `source_id` (só `source`).
  - Equivalente das linhas antigas (também em `COMMENT ON COLUMN`): market_kickoff_snapshots `market_url`/`observed_at`; fixture_schedule_changes `matches.source_url`/`observed_at`; elencos PandaScore e snapshots FACEIT `observed_at` (mesmo instante); vetos `liquipedia_map_results.source_url` da mesma página (tabela vazia).
  - Prova de que é só metadado: `PGLITE_DIR=<pasta fora do repo com @electric-sql/pglite@0.2.17> bun scripts/db-guards/provenance-0150.ts` (PostgreSQL 16.4 em memória, 12 tabelas com linhas antigas e gatilho que levanta erro em UPDATE): `relfilenode` igual antes/depois nas 12, `atthasmissing = true` com o valor da fonte, `fetched_at`/`source_url` NULL nas linhas antigas, `DEFAULT now()` só em linha nova, nenhum gatilho disparou → "OK: 0150 só de metadados". Produção é PostgreSQL 17.11 (`select version()`), mesma regra (PG >= 11).
  - Gravadores: `liquipedia-maps.server.ts` (resultados e vetos), `valve-archive.server.ts`, `odds-ticks.server.ts` (`fetched_at` já vem do gatilho), `market-snapshots.server.ts`, `schedule-changes.server.ts` + `engine/schedule-changes.ts` (URL e hora do PandaScore vindas de `pandascore.server.ts`/`pandascore-live.server.ts`), `engine/pandascore-rosters.server.ts`, `engine/enrichment-jobs.server.ts` (FACEIT), `faceit-webhook.server.ts`. Todos via `writeWithNewColumns` (`provenance-write.ts`): com a migração pendente o PostgREST responde PGRST204 e a mesma escrita é refeita uma vez sem as colunas novas, então nenhum coletor para antes da dona aplicar. `match_maps` e `map_pool_periods` não têm gravador (0 linhas).
  - Teste: `src/lib/provenance-schema.test.ts` reconstrói o esquema a partir de `drizzle/migrations` (`migration-columns.ts`), lista as 26 tabelas de entidade e classifica as outras 45 com motivo (71 no total); falha se uma entidade perde uma das três colunas ou se surge tabela sem classificação. Sem a 0150 ele falha (verificado movendo o arquivo: 4 falhas, faltas nas 12 tabelas); também confere que a 0150 só tem os comandos permitidos.
  - Não-entidade por decisão (registrado no teste): `liquipedia_map_pages` (fila de coleta; proveniência por página em `page_id`/`revision_id`/`last_fetched_at`), `liquipedia_tournament_links`, aliases e revisões de identidade, uploads locais AWPy, caches, logs, ledgers. `ai_verified_identity_links`/`ai_team_feature_observations` existem só na migração 0008_ai_temporal_provenance, não em produção.
- **Critério 4 (X-CITY 137357 × Xcity 139437), conclusão: NÃO comprovado; nenhum vínculo proposto.** Evidência (SELECT leve no banco, ~19h50 UTC):
  - 137357 X-CITY (RU): 23 jogos de 09/2025 a 28/10/2026 (Winline, GLuck Yungstar, Exort, Moscow Cyber Games EU, Stake Ranked, CCT Europe Contenders #10); 0 linhas em `rosters` e em `pandascore_roster_observations`; nenhum snapshot Liquipedia de elenco. A Liquipedia (`liquipedia_map_results`) tem "x-city" nos mesmos eventos (Moscow Cyber Games/2026/Europe, Stake Ranked/Episode 6) — é a mesma equipe que a PandaScore 137357 — mas sem elenco.
  - 139437 Xcity: 9 jogos de 19/10 a 06/11 (ESEA Advanced Europe S59) e Al Ahli em 16/11 (`postponed`); elenco PandaScore (05/11) ATLAS, mda, qu1ckk, tuzon (RU); VRS 07/09, 05/10 e 02/11: "Xcity" ATLAS, gag, mda, qu1ck, tuzon (posições 327 → 312 → 285).
  - Indícios de mesma organização, não suficientes: o VRS não lista nenhum "X-CITY" separado apesar dos jogos de 137357 em torneios que contam para o VRS; os calendários não se cruzam (X-CITY 24–28/10 no CCT, Xcity 19/10–06/11 na ESEA, nenhum dia em comum); ambos russos. Nada disso compara elencos, e a regra de identidade (`engine/team-identity.ts`) diz que ambiguidade nunca vincula; o nome normalizado "xcity" casa com os dois times (também ambíguo na Polymarket, entrada das ~13h40).
  - Fontes que decidiriam e não estavam disponíveis nesta sessão: PandaScore `/csgo/teams?filter[id]=137357,139437` (a chave não é injetada pelo proxy aqui: HTTP 401 "Invalid credentials"); Liquipedia pelo gate (precisa da chave de serviço do banco, que esta sessão não tem; HTML ou acesso fora do gate é proibido).
  - Teste pré-registrado para a próxima rodada: se a resposta da PandaScore para 137357 trouxer ≥ 3 dos jogadores de 139437 (por id PandaScore), é a mesma organização; se trouxer elenco disjunto, são homônimos. Mesmo comprovado, unir os dois times muda `external_ids`/`matches` existentes (UPDATE), o que não é append-only e exige aprovação da dona; o único passo append-only seria `team_aliases` para o rótulo Liquipedia "x-city".
  - **Critério 4 da v1 continua reprovado:** os dois têm jogo nos últimos 30 dias (X-CITY até 27/11) ou próximos 7 dias e o mesmo nome normalizado. Se forem homônimos, a correção do critério (excluir homônimos verificados) só pode vir numa rubrica v2, nunca nesta rodada.
- **Incerteza / o que pode estar errado:** o fallback de escrita aceita PGRST204 sem nome de coluna na mensagem; outra coluna inexistente sem mensagem também seria refeita sem as colunas novas (e falharia de novo, com o erro original visível). A classificação entidade/não-entidade é julgamento; o teste a deixa explícita para revisão.
- **Impacto no lucro:** nenhum direto; proveniência auditável das séries de preço (ticks e snapshot de kickoff) que medem CLV.

## 2026-11-09 (~22h UTC): Claude, Caçador de Bugs v2 — correções

- **Decisão 1 (tela de erro):** a tela raiz de erro (`src/routes/__root.tsx`) passa a mostrar código + mensagem com `errorText`. Evidência: `/partidas/not-a-uuid` no site publicado mostrava o texto literal "[object Object]" (Playwright, sessão de membro, 1366 e 390 px); causa: o supabase-js devolve o erro do PostgREST como objeto simples (`{code, message}`), não `Error`, e a tela fazia `String(error)`. Vale para qualquer loader que relance um erro do banco (ex.: 57014 nos incidentes de hoje). Teste: `src/components/root-error-screen.test.tsx` (2 falhas no código antigo).
- **Decisão 2 (link de partida malformado):** `matchQuery` responde "não encontrada" (null) para id que não é uuid, sem consultar o banco (antes: HTTP 400, 22P02, e a página inteira caía na tela de erro). Teste: `src/lib/match-query-id.test.ts` (2 falhas no código antigo). Alternativa descartada: tratar 22P02 depois da consulta (gasta uma ida ao banco para um link que nunca pode existir).
- **Decisão 3 (teste frágil):** `src/lib/cron-oidc.server.test.ts` agora usa o JWKS de teste em todos os casos. Evidência: com `vitest --sequence.shuffle` o caso "accepts" falhava nas sementes 3 e 2026 (2 de 5 execuções embaralhadas da suíte): o caso "rejects" buscava o JWKS real do GitHub (HTTP 200, 279 ms), o módulo guardava essas chaves por 1 h e a chave de teste não era achada; sem rede, o token adulterado era recusado só porque o fetch falhava, sem exercitar a assinatura. Depois: 10 sementes verdes e um caso que prova que só o fetch simulado é chamado.
- **Pede decisão da dona (não alterado, é regra de liquidação + gatilho):** 10 linhas de `predictions` de jogos terminados nunca resolvem porque o provedor trocou time 1 ↔ time 2 (mesmo par; `verifyForecastIntegrity` e `protect_prediction` tratam troca de posição como `team_reassigned`), contra 179 resolvidas (~5%). As sombras e os palpites já aceitam a troca (`pickSettlementDecision`). SQL: `predictions p JOIN matches m` com `p.resolved_at IS NULL AND m.status='finished'` e `inputs_snapshot->>'team1Id' = m.team2_id`.
- **Incerteza / o que pode estar errado:** a frequência do teste frágil vem de 5 execuções embaralhadas (n pequeno); na ordem padrão do vitest ele passava. O "[object Object]" foi visto só na rota de partida; as demais rotas usam o mesmo componente, mas não forcei erro de banco nelas.
- **Como verificar:** após o deploy, abrir `/partidas/not-a-uuid` (deve mostrar "Partida não encontrada"); `bunx vitest run --sequence.shuffle --sequence.seed=3`.
- **Impacto no lucro:** nenhum direto (CLV/ROI inalterados); erro de banco legível na hora de decidir e CI que não falha por ordem/rede.

## 2026-11-09 (~20h UTC): Claude, Designer v1 — correções (rubrica v1 deu 1/10; dona autorizou implementar)

- **Decisão:** corrigir os 10 critérios da rubrica do Designer sem mudar número, palpite nem regra. Só forma.
- **O que mudou (por critério):**
  - **1 e 2 (axe sério/crítico, contraste AA):** o nome acessível passa a conter o texto visível (sino, logo, Coins, perfil, "Palpitar", "Seu palpite"): saiu o `aria-label` e entrou texto `sr-only`. Sem `opacity-70` no contador dos filtros nem na lista em atualização. Links dentro de texto ficam sublinhados. Regiões com rolagem horizontal ganham `tabIndex=0` + `role="region"` + nome.
  - **3 (toque ≥ 44 px a 360 px):** `Button`, `Input`, `Select` e abas do shadcn ficam com 44 px no celular e compactos no `sm:`; logo, Coins, sino, perfil, "Verificar", "dados", filtros de período, resumos (`summary`) e links soltos idem.
  - **4 (rolagem horizontal):** resumo das bancas com uma banca por linha no celular (era uma linha `nowrap` de 594 px). `/odds-cs2` tinha 370 px (grade sem coluna explícita).
  - **5 (estados de erro):** componente único `QueryErrorNotice` ("Não foi possível carregar …" + motivo em pt-BR + "Tentar de novo") em Bot WinRate (resumo e lista), placar contra o mercado, nota de populações, modelo de mapas, votos dos modelos, forma dos jogadores, palpites ML, classificação da Arena, Painel (WinRate, anel, modelos ativos, ranking Valve, últimos resultados), auditoria (3 cadeias), landing, laboratório, meus palpites e novidades. `friendlyErrorMessage` troca "Invariant failed", "Failed to fetch", timeout, 401/403/5xx por texto pt-BR.
  - **6 (pt-BR):** "Dashboard" → "Painel", "Updates" → "Novidades", "Histórico & Backtest" → "Histórico e testes" (página: "Histórico e teste retroativo"), "Prediction Arena" → "Arena de Palpites", "Leaderboard" → "Classificação", "My Bets" removido, "Live" → "Ao vivo", "Pro Terminal" → "Terminal Pro". Ficam como nomes do produto definidos pela dona: "Bot WinRate", "WinRate", "7x Bot", "Coins", "Skippar".
  - **7 (hierarquia do card):** time do palpite e % em 16px/800; hora em 14px/600; "Palpitar" em 14px/600.
  - **8 (≤ 4 chips a 360 px):** `ValueBadge` agrupa os mesmos textos em até 3 chips (EV de mercado ou "spread largo" com a faixa "odd 1,60–2,20" dentro; EV do modelo ou "diverge do mercado"; liquidez + linha). Status (REAGENDADA etc.) e formato (BO3) viram texto da linha de metadados (`StatusText`). Time sem logo mostra um escudo neutro, não duas iniciais numa caixa.
  - **9 (tokens):** `text-emerald-500`/`emerald-400`/`amber-400` soltos trocados por `text-success`/`text-warning`. Nenhuma cor hex/rgb/hsl nova.
  - **10 (defeitos):** banner âmbar do Painel vira uma linha expansível em qualquer tela (P5); sino e barra lateral mostram o mesmo número (`unreadBadgeLabel`, exato até 99) (P4). Achado extra: o link "Painel" do estado vazio de Meus Palpites apontava para `/` e os nomes dos destaques eram cortados em 5 letras no celular (a coluna "Qualificado" some abaixo de 448 px de card).
- **Evidência** (scripts em `/tmp/claude-0/-home-user-pixel-perfect-replica/1261eb4d-ade3-5e3c-bace-310eaf985842/scratchpad/axe/`: `rubl.cjs` = `rub.cjs` do avaliador apontado para o build local, `small.cjs`, `errprobe.cjs`, `cardshot.cjs`; saídas `outbase-*.json` = commit 826dde1, `outfinal-*.json` = este commit). Build local `NITRO_PRESET=node-server bun run build`, conta de membro de teste, e as funções de servidor que precisam da chave de serviço respondidas pelo site no ar (mesmo usuário), para o código novo renderizar com os dados reais.
  - axe sério/crítico, 6 páginas, 360 px: 38 nós (Painel 21, partida 3, Bot WinRate 10, /modelos 3, /auditoria 1) → **0**. 1440 px: 44 → **0**. O site publicado (`out-360.json`/`out-1440.json` do avaliador) dava os mesmos 38 e 44.
  - Alvos < 44 px a 360 px: landing 3, Painel 7, partida 16, Bot WinRate 40, /modelos 3, /auditoria 22 → **0 nas seis**.
  - Largura de rolagem a 360 px: Painel 594 → 360; `/odds-cs2` 370 → 360; as 17 rotas medidas (as 6 da rubrica + meus-palpites, arena, ranking, partidas-anteriores, odds-cs2, historico, updates, notificacoes, configuracoes, comunidade, auth) ficam em 360.
  - Chips por card a 360 px (40 cards do Painel): máximo 6 → **3**. Teste do pior caso (todos os selos): 9 → 4.
  - Hierarquia (estilos computados): antes a hora era o texto mais pesado em 40/40 cards (16px/700; palpite 12px/800, % 11px/700); depois, nos 19 cards com palpite, o topo é o time (16px/800) e a % (16px/800), hora 14px/600.
  - Erro forçado (funções respondendo 500): antes "0V · 0D" e "Invariant failed"; depois nenhum dos dois em Bot WinRate, /modelos, Painel e landing, com 1 a 5 avisos e botão "Tentar de novo".
  - Testes novos que falham no commit 826dde1 (11 de 18 casos, conferido numa cópia do HEAD por `git archive`): `match-card-chips.test.tsx`, `accessible-names.test.tsx`, `bot-winrate-summary.test.tsx`, `ptbr-copy.test.ts`.
- **Alternativa descartada:** trocar "Bot WinRate"/"Coins" por termos em português (são nomes definidos pela dona no AGENTS.md; a sonda do avaliador conta "Bot" e "Coins", e "ROUNDS", que é nome de time). Esconder o EV do modelo no celular (sumiria informação do card).
- **Incerteza:** medido em build local, não no site publicado; só tema escuro (o site não tem tema claro); os dados mudam a cada minuto, então o conjunto de cards do antes e do depois não é idêntico. O card do Painel ficou ~10 px mais alto em média (214 → 224 px) e o primeiro jogo desce ~74 px no celular (1.291 → 1.365 px; bancas em 3 linhas).
- **O que pode estar errado:** o agrupamento em 3 chips deixa o chip do livro mais longo (quebra em 2 linhas em telas de 360 px); `Button`/`Input` de 44 px no celular mudam a altura de formulários fora das seis páginas da rubrica (11 rotas extras medidas sem rolagem horizontal, não revisadas uma a uma no visual).
- **Fora:** `/configuracoes` (2 chaves de 36×20 px) e `/arena` (rádios `sr-only` de 1×1 px, artefato da sonda) não estão na lista da rubrica e ficaram como estão; páginas de admin não foram medidas (conta de membro).
- **Como verificar depois do deploy:** `node rub.cjs 360` e `node rub.cjs 1440` contra o site publicado: axe sério/crítico 0, `small` 0 a 360 px, `sw` 360, chips ≤ 4.
- **Impacto no lucro:** nenhum direto no CLV/ROI. O palpite e a % passam a ser o texto mais forte do card e os erros de leitura deixam de parecer "0 vitórias".
## 2026-11-09 (~19h45 UTC): Analista Esportivo v1 — fonte e data visíveis em todo fato do dossiê
- **Decisão:** todo fato do dossiê pré-jogo (Análise pré-jogo, Cobertura, Agenda, Bandeiras, Local, Importância, Notícias, forma, tendências de 30/90 dias, H2H, VRS, Fundamentos e o Resumo da partida) mostra "fonte · data" pelo mesmo componente (`FactSource`, marcado com `data-fact`). Critérios 4, 5 e 6 da rubrica v1 e defeito D3.
- **Mudanças:**
  - Carga de 48 h ao lado do descanso: mesma janela do `load48h` do ensemble (`series-lab.ts`). Conta séries encerradas ou agendadas (nunca canceladas) nas 48 h antes do início. A agenda lida passou de 24 h para 48 h; o descanso continua com a agenda de 24 h (`withRecentAgenda(..., LOAD_WINDOW_MS)` só para a carga). A seção "Agenda real" aparece em todo dossiê, não só quando havia jogo nos 30 dias.
  - "Fase decisiva" e "Importância da partida": "PandaScore · fase e tier · lido em <`matches.fetched_at`>" (`importanceReadAt` em `redFlags`). Bandeiras congeladas antes disto, e checagens sem observação própria, mostram "dados até <asOf>".
  - "Modelo validado": "7x Intelligence · <versão> · <hora do registro>". Usa a linha sombra campeã quando ela é a fonte do número (p6), senão a previsão registrada. Sem modelo, nenhuma versão ou data é inventada.
  - LAN/online com a data da leitura: `fetched_at` da partida (PandaScore) ou `last_fetched_at` da página da Liquipedia que deu o tipo (`venuePageOf`).
  - Resumo "3V-2D nas últimas 5 · última: …" com a data da última série; H2H com o corte de 24 h; VRS com a edição (`dossier-facts.ts`).
  - Veto provável: o rótulo "Inferido por frequência, não é veto" aparece também quando a amostra é pequena (antes só no ramo elegível).
- **D3 (causa):** `coverage-panel.tsx` fazia `new Date("2026-11-02").toLocaleDateString(..., {timeZone:"America/Sao_Paulo"})`. A meia-noite UTC virava 21h de 01/11 em BRT. Consulta: `select published_on, count(*) from valve_ranking_entries group by 1 order by 1 desc limit 3` → 2026-11-02 (376 linhas).
  - O mesmo erro existia em `formatDateTime` ("01 de nov., 21:00") e em `dayKey` (devolvia 2026-11-01).
  - Agora uma data sem hora é data civil, sem fuso: `isCivilDate`, novo `formatDate` (dd/mm/aaaa), e `formatDateTime`/`dayKey` tratam esse caso.
  - O dossiê mostrava "Valve VRS: … · 2026-11-02" cru; agora mostra 02/11/2026, também nas linhas de evidência do motor.
- **Evidência:**
  - `src/components/pregame-insight-facts.test.tsx` monta um dossiê de exemplo com os motores reais e conta os fatos sem fonte e data: 0.
  - No código antigo o mesmo teste acha 23 (21 fatos sem fonte/data e 2 ausentes: "Carga 48 h" e "Descanso:"). O teste D3 falha no código antigo com "Valve VRS · 01/11/2026".
  - Os testes novos de `format`, `dossier-facts`, `competitive-context`, `red-flags`, `evidence-coverage`, `liquipedia-tournaments` e `map-stats-panel` falham todos no código antigo. O teste do veto falha por conteúdo mesmo exportando o componente antigo: sem rótulo no ramo de amostra pequena.
- **Mantido de propósito:** `COVERAGE_VERSION` continua `cs2-coverage-v3`. As regras de status e o % de cobertura não mudaram; só os textos de fonte/data e o detalhe do descanso. `RED_FLAGS_VERSION` também não mudou: o estado de cada checagem é o mesmo, só a data de `decisive_stage` foi preenchida.
- **Descartado:** um selo "fonte desconhecida" genérico. Esconderia a data real de leitura que já existe no banco.
- **Incerteza:**
  - Por até 180 s depois do deploy, dossiês do cache antigo não trazem `computedAt`/`fixtureReadAt` e usam a hora das bandeiras como "verificado em".
  - `fetched_at` é a última leitura da partida, não a hora em que a fase mudou.
  - A carga de 48 h conta séries agendadas que podem ter sido remarcadas.
- **Impacto no lucro:** nenhum direto (só exibição; nada muda palpite, filtro, limiar ou banca). Deixa auditável de onde veio cada fato antes da aposta.
## 2026-11-09 (~22h15 UTC): Claude, Analista Esportivo v1 — vínculo de torneios na Liquipedia e LAN/online
- **D2 (médio), vínculo errado:** "CCT Europe Series #13 2026" estava ligado a `CCT/2026/Europe/Series 2`.
  - **Causa:** `pickTournamentTitle` descartava palavras de 1 caractere ("2") e tratava "#13" como palavra que nunca casa; sobravam 4 de 5 palavras (0,8), no limiar.
  - **Correção:** os números de edição (`editionNumbers`: todo número solto de 1 a 3 dígitos; ano e dígito colado em nome, como "Dust2" ou "United21", não contam) têm de ser o mesmo conjunto no nome e no título. Sem candidato com o número, não liga.
  - **Outras regras que a simulação nos títulos guardados pediu:** título com ano precisa do ano do nome (título sem ano só vale para nome numerado: "Stake Ranked/Episode 5", "NODWIN Gaming/Clutch Series/14"); classificatória e evento principal não se misturam; as palavras de um lado têm de estar contidas no outro (a regra de 80% ligava "Europe Cup #3" a "North America/Cup 3"); empate entre duas páginas não liga.
  - **Busca:** nome numerado busca `intitle:<edição>` com o ano como palavra comum, porque essas ligas costumam não ter o ano no título; os demais seguem com `intitle:<ano>`.
- **Vínculos já gravados (SELECT, 22h UTC):** 16 linhas, 5 com título, 2 erradas pela mesma causa: `CCT Europe Series #13 2026` → `Series 2` e `CCT South America Series 8 2026` → `Series 3`.
  - **Sem migração e sem DELETE:** todo leitor confere o vínculo com a regra atual (`linkStillValid`). O dossiê ignora o inválido e mostra "não encontrado"; o coletor busca de novo e regrava a linha, e o título antigo fica no log do sync (`liquipediaMaps.relinked`). A tabela é um cache de vínculo regravado por upsert desde a 0035, não um histórico.
  - O `Series 8` certo já está nos resultados guardados da busca anterior: é religado sem pedido (`localTournamentLinks`), como toda liga numerada cuja página já está em `liquipedia_map_pages`.
- **Critério 3 (LAN/online ≥ 95% dos jogos das próximas 24 h):**
  - **Medição (SELECT, 22h UTC):** 25 jogos em 8 torneios; `matches.is_lan` nulo nos 25 (e nas 34.354 partidas do banco). Pela Liquipedia, só os 6 jogos dos dois vínculos errados tinham tipo, ou seja, 0 de 25 honestos.
  - **Causa 1, PandaScore:** o adaptador lia `match.is_lan`, campo que a API não tem. O campo oficial é `type` do torneio embutido em cada partida (`offline`, `online`, `online/offline` ou nulo; referência de `/matches/upcoming` e changelog 2.58.0). Agora `pandaIsLan` grava `is_lan` a partir dele, no mesmo sync, sem pedido novo; híbrido ou ausente fica nulo e cai na Liquipedia.
  - **Causa 2, Liquipedia:** dos 288 torneios dos últimos 180 dias, 272 nunca foram buscados (101 deles S/A/B/C), e um torneio com jogo amanhã esperava nessa fila; o infobox era lido na ordem da busca. Agora quem joga nas próximas 48 h é buscado primeiro, do jogo mais próximo ao mais distante (`pickLinkCandidates`; nova tentativa em 12 h mesmo para C/D sem mercado), e suas páginas abrem o primeiro lote de conteúdo (`linkedForEventType`).
  - **Orçamento:** continua em 4 pedidos por coleta, com o mesmo gate de 2 s. Não proponho aumento: dos 10 torneios das próximas 48 h, 7 precisam de busca, e 3 buscas por coleta (uma por hora) dão conta em 3 coletas.
  - **Estimativa, só com o que já está no banco:** 7 de 25 (28%): NODWIN Clutch Series 14 (4 jogos, página já guardada) e CCT South America Series 8 (3 jogos, título nos resultados guardados).
  - **Os outros 18 jogos** (CCT Europe #13 e #14, ESEA Advanced Europe S59, United21 S58, Elisa Open Suomi S14, European Pro League S10) dependem de a busca por edição achar a página. Não conferi: seria gastar pedidos na Liquipedia fora do gate.
  - **Honestidade:** o critério segue não comprovado. Só fecha se o PandaScore preencher `type` nos torneios C/D, o que a documentação permite ser nulo e só dá para medir depois do deploy. Pela Liquipedia sozinha o garantido é 28%.
  - **Transição:** 5 torneios buscados pela regra antiga nas últimas 3 h esperam as 12 h normais antes da nova busca (até ~09h37 UTC de 10/11).
- **Como verificar depois do deploy (1 sync do feed e 1 coleta de elencos):**
  - `SELECT count(*) AS jogos, count(*) FILTER (WHERE is_lan IS NOT NULL) AS pandascore FROM matches WHERE scheduled_at >= now() AND scheduled_at < now() + interval '24 hours' AND status IN ('upcoming','postponed','live');`
  - `scheduled_rosters.details->liquipediaMaps`: `linkedLocal`, `relinked` (com o título antigo) e `upcomingUnlinked` (torneios das próximas 48 h ainda sem vínculo válido).
- **Testes (13 novos falham no código antigo, conferido trocando os 3 arquivos pelos de HEAD):**
  - `liquipedia-tournament-links.test.ts`: "#13" e "#14" contra Series 1 a 12 (antes: `'CCT/2026/Europe/Series 2'` em vez de `null`), casos positivos, ligas sem ano, ordem das próximas 48 h.
  - `liquipedia-maps.links.test.ts`: coleta inteira com provedor simulado: religa o #13, liga o NODWIN sem pedido, lê primeiro as páginas de quem joga antes e fica em 4 pedidos.
  - `pandascore.test.ts`: `type` do torneio vira `is_lan` (antes: `null`).
- **Impacto no lucro:** nenhum direto. LAN/online é contexto do dossiê e cobertura; não entra em modelo, portão nem stake.

## 2026-11-10 (~03h UTC): Claude — economia de tokens e orçamento do GitHub Actions (pedido da dona)

- **Pedido da dona:** "otimize mais os agentes e todo o mecanismo do site, você está gastando muitos tokens à toa e esgotando minha sessão do Claude".
- **Achado (evidência):** desde 2026-11-09 22:17 UTC todo workflow do GitHub Actions falha em 3-7 s sem receber máquina (`runner_id: 0`, sem passos, sem log; ML run 77 em diante, sync, elencos, FACEIT). Repositório privado, 1.363 execuções em 8 dias (840 de CI). Conclusão mais provável, não confirmada na tela de cobrança: os 2.000 minutos gratuitos do mês acabaram. Efeito: ML sem predict desde 21:23 UTC, âncora externa dos selos, verificação FACEIT, importação de elencos e agentes de modelo parados. O feed, a liquidação e a pesquisa seguem (agendador gerenciado).
- **Decisão (sem custo):**
  - Workflows: CI uma vez por merge (push em main; antes PR + push); sync do GitHub vira reserva (full e arquivo 2026 a cada 12 h, arquivo geral diário; o agendador gerenciado é o principal); FACEIT, elencos e agentes a cada 12 h, sem gatilho de push; novidades 1 vez por dia; ML predict a cada 2 h (era de hora em hora, 2 min cobrados por execução), treino 1 vez por dia, pytest só no treino. Pior caso agendado: de 22.260 para 1.410 min/mês (`src/lib/actions-budget.test.ts`, teto 1.450; falha no código antigo).
  - App: disparo reserva do ML só com previsão há mais de 130 min, no máximo a cada 120 min (`ML_STALE_MS`, `ML_DISPATCH_COOLDOWN_MS`; era 50/45); alerta de ML parado passa de 70 min para 3 h.
  - Tokens: `AGENTS.md` de 58,6 KB para 8,5 KB (regras curtas; texto integral em `docs/regras/regras-detalhadas.md`, seções R00-R50); regra "Economia de tokens" (sem frotas de agentes, diário e regras só por grep, rubrica por script em `scripts/rubrica/`, PRs em lote); rotina Vigia de 12 para 2 disparos por dia; Caçador de Bugs de diário para terça e sexta.
- **Incerteza / o que pode estar errado:** a causa "cota esgotada" é inferência (a API não mostra a cobrança). Se for outra coisa (pagamento, bloqueio da conta), os cortes não resolvem. Predict a cada 2 h deixa a previsão de ML até ~2 h mais velha; o palpite de ML usa a primeira previsão da família antes do início, então menos jogos podem ter previsão a tempo.
- **Pendente de decisão da dona:** como voltar a ter Actions antes da virada do mês (tornar o repositório público = minutos ilimitados; runner próprio no PC dela; pagar; ou esperar). Sem isso o ML e a âncora ficam parados.
- **Como verificar:** `bunx vitest run src/lib/actions-budget.test.ts src/lib/scheduled-research.test.ts`; em GitHub → Settings → Billing, o uso de Actions do mês.
- **Impacto no lucro:** indireto. Sem ML não há palpite de ML novo nem pontos novos para a comparação das famílias; a medição de CLV das bancas segue.

## 2026-11-10 (~03h10 UTC): Claude — Designer v1 medido por script no site publicado (build de #169)
- Sonda `scripts/rubrica/designer.cjs` (360 e 1440 px, conta de membro), sem agente: axe sério/crítico 0 nas 6 páginas (critérios 1 e 2); alvos < 44 px a 360 px: 0 (3); largura de rolagem 360 px (4); nos 19 cards com palpite, time e % são o texto mais pesado, 16px/800 contra hora 14px/600 (7); no máximo 3 chips por card a 360 px, 4 a 1440 px (8); 0 erros de console/5xx.
- **Critério 6 reprova na leitura estrita:** a sonda ainda encontra "Bot" e "Coins" (nomes do produto definidos pela dona) e "ROUNDS" (nome de time). Só passa se a dona quiser traduzir os nomes; não mudei o critério.
- Critérios 5 e 9 foram implementados com teste, mas ainda sem conferência independente; 10 depende dela. Nota medida até aqui: 6 critérios aprovados de 10 (era 1).
- Também corrigido: `PopulationNote` usava a chave `market_reality_v3` e o banner `v5`, o que chamava `getMarketReality` duas vezes por visita ao Bot WinRate (achado D5 do Desempenho).

## 2026-11-10 (~03h45 UTC): Claude — Desempenho v1, primeiras correções (dona: "pode fazer tudo aí")
- **Critério 2 (palpite da partida em até 2,5 s):** a caixa do palpite esperava o dossiê inteiro (~5 s no celular). Agora o palpite já gravado em `pregame_opinions` (uma linha indexada, leitura do próprio usuário) aparece na hora (`useRecordedOpenPick`, `recordedOpenPick`) e o dossiê, que mostra o mesmo palpite congelado (R18), assume quando chega. Jogo sem palpite gravado continua esperando o dossiê.
- **Critério 5 (agregados em até 400 ms):** `sharedCached` ganhou `staleMs` (servir o valor vencido na hora e recalcular em segundo plano): placar contra o mercado e /modelos 30 min, bancas e painel do Bot WinRate 10 min, histórico de palpites 5 min. Antes, quase toda visita depois de um período sem acesso esperava 0,5-1,2 s pelo recálculo. Custo: depois de um período sem visitas, a primeira visita vê um agregado de até esse tempo atrás e a seguinte já vê o novo.
- **Âncora dos selos:** rodada manual de `scripts/ledger-anchor.ts` (dia 08/11, 3 cadeias conferidas, só acréscimos) enviada ao branch `ledger-anchor`, porque o workflow diário não roda sem minutos do Actions.
- **Conferência por consulta (sem agente), 03:40 UTC:** privilégios das tabelas append-only: 0 divergências (Auditor 5); 0 palpites pontuados gravados depois do início e 0 V/D com vencedor errado (Auditor 2); 0 sombras liquidadas gravadas depois do início em 30 dias (Quant 1). Quant 7 (sombra beta0 em >= 90% dos jogos com mercado em 24 h): 6 de 37, mas a sombra só começou às 18:52 UTC de 09/11; mede-se de novo depois das 19h UTC de 10/11. CLV oficial do papel: n = 6, média -0,8% (impedimento de amostra continua).
- **Não feito (fica aberto):** critérios 1 e 4 do Desempenho (LCP do Painel e TBT), consulta do Realtime em 43% do tempo do banco (critério 9), /arena travando no emblema 3D; notícias e mapas do Analista Esportivo; previsões do Elo com times trocados (10 linhas; mexe no gatilho `protect_prediction`).
- **Como verificar:** depois do deploy, `scripts/rubrica/desempenho-paginas.cjs` e `desempenho-agregados.cjs`.

## 2026-11-10 (~04h10 UTC): Claude — Desempenho v1, medição pós-deploy e correções 2
- **Medição no site publicado** (`scripts/rubrica/desempenho-paginas.cjs`, celular, 4G, CPU 4x, cache frio, mediana de 3, build de #171): Painel LCP 6,1 s e TBT 1,2 s; partida: palpite 5,7 s, LCP 7,7 s, TBT 0,5 s; CLS 0,02 e 0,00; JS 351-357 KB. **Critérios 1, 2 e 4 continuam reprovados.** O palpite antecipado (#171) não mudou a carga fria: o tempo vai em baixar e executar ~350 KB de JS (FCP 2,2 s) e em 3 leituras em sequência (sessão, partida, palpite), não no dossiê. Ele só ajuda quando o dossiê está lento.
- **Impedimento documentado (critérios 1, 2, 4):** o site é uma aplicação autenticada que guarda a sessão no navegador, então o servidor não consegue montar a página com dados; chegar a 2,5 s nesse perfil exige renderizar no servidor com sessão em cookie ou um casco bem mais leve. É mudança estrutural de autenticação (crítica), não feita sem aprovação da dona. Em visita repetida o cache persistido já mostra o Painel sem esperar a rede.
- **Critério 9 (Realtime 43% do tempo do banco), causa encontrada:** `matches` tinha 235 mil escritas em 8 dias; a importação em lote do PandaScore regravava todas as linhas de cada página, inclusive as páginas de arquivo de jogos encerrados há meses, e cada escrita de tabela publicada é decodificada pelo Realtime. Correção: jogo já encerrado e idêntico em todas as colunas importadas não é regravado (`closedRowUnchanged`, `providers/match-upsert-skip.ts`); jogos abertos continuam sendo gravados sempre (o `fetched_at` deles é evidência de agenda). Medir de novo por diferença de `pg_stat_statements` em 1 h depois do deploy.
- **/arena (D4):** o emblema 3D da dona só é usado com WebGL acelerado por hardware (`hasFastWebgl`, `failIfMajorPerformanceCaveat`); sem placa de vídeo cai no emblema em CSS. A tarefa única de 9-12 s era o renderizador por software.
- **Como verificar:** `SELECT n_tup_upd FROM pg_stat_user_tables WHERE relname='matches'` em dois instantes (deve cair de ~1.200/h para dezenas/h fora de jogos ao vivo); sonda de páginas em `/arena`.

## 2026-11-10 (~10h40 UTC): Claude — pré-registro: viés favorito-azarão no fechamento da Polymarket (antes de ver qualquer resultado)
- **Por quê:** nenhum modelo nosso bate o fechamento em ~90 jogos; falta poder estatístico e uma correção que parta do preço do mercado. O histórico público da Polymarket dá milhares de mercados de CS2 já resolvidos, sem custo.
- **Dados:** eventos fechados da série 10310 (Gamma), só o mercado de vencedor da série (`moneyline`), resolvido 1/0 (50-50 fora). Fechamento por negócios (Data API v2 `/trades`, só o lado tomador): média ponderada por tamanho da probabilidade do resultado 1 nos negócios de [T-60 min, T), T = `gameStartTime`. Amostra primária: mercados com >= 3 negócios na janela.
- **Hipótese H1:** o preço tem viés favorito-azarão, ou seja, p* = sigmoid(b x logit(m)) com b != 1 prevê melhor que m. Ajuste de b nos primeiros 70% dos mercados em ordem de T; teste nos últimos 30%, lido uma vez: delta de log loss (p* - m), bootstrap pareado por dia, 20 000 reamostragens, semente fixa. **Passa só se o limite superior do IC95 for < 0.**
- **Secundários (só relatados, não decidem):** intercepto, BO1 x BO3, janelas de 30 e 180 min, mínimo de 1 e 5 negócios, tabela de calibração em 10 faixas, vantagem líquida da taxa por faixa.
- **Decisão pré-definida:** se passar, registrar uma NOVA versão sombra `market-correction-v1/fl-<b>` (prospectiva, só avaliação; banca só por decisão da dona). Se não passar, registrar o resultado negativo e não mexer em nada.
- **Limitação conhecida de antemão:** preço de negócio oscila entre compra e venda (ruído em m), o que puxa b para baixo; o fechamento por negócios não é o mesmo objeto que o nosso fechamento por livro (`closingFromTicks`).

## 2026-11-10 (~11h UTC): Claude — resultado do teste favorito-azarão (pré-registro das 10h40)
- **Resultado:** não passou. n = 1.428 mercados (26/09 a 09/11), b = 1,176 no treino; no teste (429 mercados, 17 dias) delta de log loss = -0,0014, IC95 [-0,0062; +0,0038]. Pela regra pré-definida, nada muda (sem versão sombra nova, sem banca nova).
- **Pista, não prova:** b ficou entre 1,14 e 1,32 nas 8 variantes e favoritos de 0,70-0,90 ganharam 3,7-4,6 pontos acima do preço na amostra inteira (descritivo; ~1,5-1,9 erros-padrão por faixa; preço de negócio, não ask).
- **Próximo teste pré-registrado:** b congelado em 1,176, mesmos critérios, só em mercados com início depois de 2026-11-10, quando houver >= 1.000 novos. Relatório: `docs/research/polymarket-favorito-azarao.md`; dados guardados em `docs/research/data/` (a API só serve os ~2.000 eventos fechados mais recentes).
- **Impacto no lucro:** nenhum por enquanto. Evita apostar em um viés que ainda não se distingue de acaso.

## 2026-11-10 (~11h10 UTC): Claude — veto pela Liquipedia: fonte sem dado para CS2 (medido)
- A pesquisa de fontes gratuitas tinha deixado "Liquipedia match2 {{MapVeto}}" como candidata. O coletor e o parser já existem desde a migração 0029 (`parseMapVeto`, `liquipedia_map_vetoes`) e o parser lê o formato clássico (conferido com um modelo de partida sintético: 6 ações lidas).
- **Medição em produção:** 7.301 mapas coletados de páginas S/A/B/C e **0 vetos** gravados. O diagnóstico `vetoSample` dos logs mostra que a única ocorrência de "veto" nas páginas reais é em títulos de entrevistas; as páginas de CS2 não trazem `|mapveto=` no wikitexto.
- **Conclusão:** essa fonte não entrega veto de CS2. O veto continua disponível só por fonte paga (CitoAPI Pro) ou por site cujo termo de uso proíbe coleta. Impedimento mantido para o critério de veto do Analista Esportivo; nada a implementar.

## 2026-11-10 (~12h20 UTC): Claude — agentes HTTP no agendador gerenciado (dona: "faz tudo que é possível de graça")
- **Problema:** verificação FACEIT, importação de elencos e agentes de modelo rodavam SÓ pelo GitHub Actions e pararam com os minutos (09/11 22:17 UTC).
- **Decisão:** novo endpoint `/api/public/jobs/agents` (mesma autenticação dos outros jobs gerenciados), chamado a cada 20 min pelo pg_cron do projeto; cada chamada roda UM agente, o mais atrasado em relação ao próprio intervalo (FACEIT 60 min, elencos 3 h, agentes 4 h; `nextManagedAgent`, `managed-agents.server.ts`). O código de cada agente é o mesmo (movido das rotas para `faceit-auto-verify.server.ts` e `roster-backfill.server.ts`), com a mesma linha de log, lease e fila de jobs pesados; a importação de elencos ganhou um orçamento de 22 s no modo gerenciado (trabalha depois do 202).
- Os três workflows do GitHub ficaram sem agenda (só execução manual): -240 min/mês no pior caso.
- **Como verificar:** `SELECT job_type, status, max(started_at) FROM data_sync_logs WHERE job_type IN ('faceit_auto_verify_job','roster_backfill_job','model_agents') AND started_at > now() - interval '6 hours' GROUP BY 1,2`.
- **O que pode estar errado:** se um agente passar da janela pós-resposta do Worker, a linha fica `running` até ser recolhida; a importação de elencos foi limitada por isso, a verificação FACEIT (6 checagens) e os agentes de modelo (20 s) já cabiam.

## 2026-11-10 (~12h40 UTC): Claude — pré-registro: o Elo acrescenta algo ao fechamento da Polymarket? (antes de ver qualquer resultado)
- **Por quê:** com ~90 jogos, misturar modelo no preço só piorou. O histórico público dá ~1.400 fechamentos; cruzados com os nossos jogos, dá poder para ver se sobra informação do Elo que o mercado não usou.
- **Dados:** fechamentos por negócios (janela de 60 min, >= 3 negócios; arquivo de `docs/research/data/`) ligados aos nossos jogos terminados por nome normalizado dos dois times (qualquer ordem) e início a até 6 h, só quando a ligação é única; mercado cujo vencedor diverge do nosso placar é contado e excluído. Modelo: Elo de série K24 walk-forward com embargo de 24 h (`walkV4`, `V4_BASELINE`, o mesmo do Elo oficial), previsão do instante do início.
- **Protocolo:** o já registrado em `market-correction-v1/beta-l2-noint` (`engine/market-correction.ts`), sem mudar nada: divisão cronológica 60/20/20, lambda escolhido na validação, beta refeito em treino + validação, gate (ganho na validação, n >= 30, beta > 0, z >= 3,03), teste lido uma vez com bootstrap pareado.
- **Passa só se** o gate mantiver beta > 0 E o delta de log loss (corrigido - mercado) no teste tiver IC95 inteiro abaixo de 0.
- **Decisão pré-definida:** se passar, propor à dona uma nova versão sombra prospectiva com esse beta (nunca palpite nem banca por conta própria). Se não passar, registrar o negativo; nada muda.
- **Limitações de antemão:** Elo retrospectivo (não é a previsão gravada); preço de negócio, não livro; ligação por nome perde jogos com nome diferente.

## 2026-11-10 (~12h50 UTC): Claude — resultado: o Elo não acrescenta nada ao fechamento (pré-registro das 12h40)
- 1.345 mercados ligados aos nossos jogos (0 divergências de vencedor). Gate: beta = 0 (z = 0,06; não melhorou na validação). Teste (269): mercado 0,5755, Elo 0,6314 (delta +0,056, IC95 [+0,025; +0,087]), corrigido +0,0001 [-0,0001; +0,0002]. **Não passa; nada muda.**
- Conclusão para a fila de pesquisa: rating só de resultados não bate o fechamento, com amostra 15 vezes maior que a prospectiva. Prioridade passa a ser informação que o mercado demora a usar e o momento da entrada (abertura x fechamento). Relatório: `docs/research/elo-vs-fechamento-polymarket.md`.

## 2026-11-10 (~12h55 UTC): Claude — pré-registro: o movimento do preço antes do jogo continua até o fechamento? (antes de ver qualquer resultado)
- **Por quê:** os dois testes anteriores mostram que o fechamento é difícil de bater. Sobra a pergunta do momento da entrada: se o preço que se moveu entre a véspera e as horas antes do jogo continua na mesma direção até o fechamento, entrar no meio dá CLV positivo.
- **Dados:** os mesmos mercados resolvidos da Polymarket, com três janelas separadas de negócios: cedo [T-24 h, T-6 h), meio [T-6 h, T-1 h) e fim [T-1 h, T); só mercados com >= 3 negócios em cada janela. d1 = logit(meio) - logit(cedo); d2 = logit(fim) - logit(meio).
- **H2 (continuação):** a inclinação de d2 sobre d1 é positiva. Ajuste nos primeiros 70% (ordem de T). **Teste primário nos últimos 30%, lido uma vez:** nos mercados com |d1| >= 0,10, comprar no meio o lado para o qual o preço andou; ganho = (preço do fim - preço do meio) desse lado, em pontos de probabilidade; bootstrap por dia, 20 000, semente fixa. **Passa só se o limite inferior do IC95 for > 0,0125** (a maior taxa por ação da Polymarket; o spread não é observável nesses dados).
- **Regra contra artefato, fixada antes:** uma inclinação NEGATIVA (reversão) não conta como evidência, porque o ruído do preço de negócio na janela do meio entra com sinal + em d1 e - em d2 e fabrica reversão. Só continuação (que o ruído desfavorece) é aceita.
- **Decisão pré-definida:** se passar, propor à dona uma nova política de entrada no livro de PAPEL (prospectiva, com ask real); nunca banca nem palpite por conta própria. Se não passar, registrar o negativo.

## 2026-11-10 (~13h UTC): Claude — movimento de preço (negativo), veto grátis da Cito e verificação dos 25 candidatos
- **Movimento de preço (pré-registro das 12h55):** não passou. n = 114 no teste, ganho -0,0008, IC95 [-0,0092; +0,0081] (exigido > 0,0125). Nada muda.
- **Veto pelo plano grátis da CitoAPI (medido):** `/cs2/matches/{id}/veto` responde 200 com tier FREE e a ordem completa de ban/pick. O site só pedia veto com `CITO_PRO_ENABLED`. Decisão: `runCitoFreeVeto` (passo `cito_veto_gratis` da pesquisa), só com o Pro desligado; no máximo 2 pedidos por jogo vinculado (12 a 2 min ANTES do início e, sem veto aceito, 15 a 45 min depois: `freeVetoDue`); orçamento diário = o que sobra do mês acima da reserva de 30, dividido pelos dias até a cota zerar, teto 12 (`freeVetoDailyBudget`; hoje 2 por dia: 76 restantes até 02/12). Mesma tabela, mesma regra de aceite e `known_at` do nosso relógio. Só avaliação (R50): não entra em palpite, gate, banca nem modelo.
- **Pré-registro do uso do veto:** quando houver >= 150 jogos com veto conhecido ANTES do início (`known_at` < início real) e fechamento da Polymarket, testar se o modelo de mapas condicionado aos mapas escolhidos melhora o fechamento, pelo protocolo `market-correction-v1` já registrado. Até lá, só coleta.
- **FACEIT (sonda admin `/api/admin/faceit-probe`):** partidas oficiais de ESEA/ECL aparecem com escalação exata e mapas ~16 min antes do início, mas a API só as lista depois de terminadas. Tempo real exige assinatura de webhook do organizador ESEA (`08b06cfc-74d0-454b-9a51-feda4b6b18da`) no portal de desenvolvedor da FACEIT, com a conta da dona; a rota de recebimento já existe.
- Tabela completa dos 25 candidatos: `docs/research/fontes-gratuitas-verificacao-2026-11-10.md`.

## 2026-11-10 (~13h UTC): Claude — medição do Painel depois do cache de formatadores e do `cv-card` (build de #174)
- Sonda `scripts/rubrica/desempenho-paginas.cjs`, mesmo perfil (celular, 4G, CPU 4x, cache frio, 3 execuções): TBT 919 ms (era 1.198; -23%), LCP 6,9 s (5,7 a 9,6; era 6,1), CLS 0,06 (era 0,02; segue abaixo de 0,1), JS 351 KB.
- **Critérios 1 e 4 continuam reprovados.** O ganho de TBT é real mas pequeno; o CLS subiu um pouco com o `content-visibility` (dentro do limite). O LCP não mudou: depende de servir a página com dados, o impedimento estrutural já registrado.
- Agentes gerenciados: primeira execução pelo pg_cron às 12:31 UTC (`faceit_auto_verify_job`, sucesso em 2 s).

## 2026-11-10 (~13h20 UTC): Claude — pré-registro: seguir carteiras habilidosas da Polymarket dá vantagem? (antes de ver qualquer resultado)
- **Dados:** negócios pré-jogo (até 24 h antes de T, lado tomador, com a carteira) dos mesmos 1.862 mercados resolvidos. Treino = primeiros 70% dos mercados por T; teste = últimos 30%.
- **Carteira habilidosa (só com o treino):** >= 15 mercados distintos no treino, lucro por dólar > 0 e estatística t do lucro por mercado >= 2. Lucro de um negócio: comprar o resultado o a preço q, tamanho s: aposta q x s, lucro s x (y_o - q); vender = comprar o outro lado a 1 - q.
- **Sinal no teste:** fluxo líquido F (em dólares apostados a favor do resultado 1) das carteiras habilidosas, só com negócios feitos mais de 60 min antes de T. Com |F| >= US$ 50, seguir o lado de F entrando ao preço de fechamento da última hora (média dos negócios de [T-60, T), >= 3 negócios).
- **Primário:** ganho médio = resultado do lado seguido menos o preço pago; bootstrap por dia, 20 000, semente fixa. **Passa só se o limite inferior do IC95 for > 0,0125** (maior taxa por ação).
- **Secundários (só relatados):** quantas carteiras passam, cobertura, limiares de US$ 20 e US$ 200, e o mesmo sinal com o fluxo de TODAS as carteiras (controle).
- **Decisão pré-definida:** se passar, propor à dona uma política de entrada no livro de PAPEL com ask real; se não, registrar o negativo. Nada muda em palpite ou banca.

## 2026-11-10 (~13h10 UTC): Claude — linhas por mapa pelo plano grátis da CitoAPI (quem jogou)
- **Medido:** `/cs2/matches/{id}/maps` também responde no plano grátis (200, tier FREE): por mapa, os 10 jogadores com abates, mortes, ADR, KAST e rating, placar e o time que escolheu o mapa. O parser que já existia (`parseCitoMapLines`) leu a resposta real (20 linhas, 2 mapas).
- **Decisão:** `runCitoFreeStats` (passo `cito_mapas_gratis`), só com o Pro desligado: 1 pedido por série terminada e vinculada dos últimos 3 dias, no máximo 2 por execução, e só com a sobra da cota (`freeStatsBudget`): o veto fica com max(2, dois terços) do orçamento das últimas 24 h; a sobra só é liberada das 04:00 às 08:00 UTC, quando nenhum jogo vinculado começa. Com a cota de hoje (2 por dia) isso dá no máximo a sobra da madrugada; a partir de 02/12 (500 por mês), ~4 séries por dia.
- Mesma tabela e leitor do Pro (`cito_map_player_stats`, `citoLinesAsOf`, embargo de 24 h). Só avaliação (R50).

## 2026-11-10 (~13h35 UTC): Claude — resultado: carteiras habilidosas da Polymarket (pré-registro das 13h20)
- 184.993 negócios pré-jogo; 30 carteiras "habilidosas" de 1.148 elegíveis (2,6%, o que o acaso produz). Primário: n = 125, ganho -0,011, IC95 [-0,074; +0,057] (exigido > 0,0125). **Não passa; nada muda.** Relatório: `docs/research/polymarket-carteiras-habilidosas.md`.
- Quarto teste negativo do dia com dado público da Polymarket (favorito-azarão, Elo, movimento de preço, carteiras). A fila de pesquisa com preço/resultado público está esgotada; o que resta é informação de última hora (veto e escalação).

## 2026-11-10 (~14h20 UTC): Claude — deixar os 3 passos da dona prontos (pedido: "só chegar em casa e fazer")
- **FACEIT (migração 0160, aplicada):** `faceit_match_observations` (só admin lê, só o serviço insere, append-only, `observed_at` = relógio do servidor). O webhook, depois de gravar o recibo de um evento novo de partida, lê `/matches/{id}` uma vez (a mesma leitura serve a conferência de resultado) e grava escalações e mapas (`buildFaceitObservation`); o vínculo com o nosso jogo é por nome dos dois times a até 12 h, senão por jogadores (>= 3 identidades FACEIT revisadas de cada lado no elenco atual), e ambiguidade nunca liga (`linkFaceitObservation`). Não escreve em `external_ids` (R30 mantida). Teste com a partida real medida.
- **OddsPapi:** cliente ocioso sem `ODDSPAPI_API_KEY` e sonda só para admin com caminhos fixos; a chave vai como parâmetro `apiKey`, então a URL nunca é devolvida nem registrada. O coletor fica para depois de ver as respostas reais.
- **Actions:** `runs-on` do ML e da âncora lê a variável de repositório `ACTIONS_RUNNER` (padrão `ubuntu-latest`).
- **Guia para a dona:** `docs/guia-3-passos.md`.
- **Pré-registro do uso (FACEIT):** quando houver >= 150 jogos com escalação/mapas observados ANTES do início real e fechamento da Polymarket, testar pelo protocolo `market-correction-v1` se (a) troca de jogador em relação ao elenco esperado e (b) os mapas escolhidos melhoram o fechamento. Até lá, só coleta.

## 2026-11-10 (~14h45 UTC): Claude — jobs presos: recolhedor dentro do banco e atualização ao vivo do admin (dona: "faça o que os agentes apontaram")
- **Defeito D1 do Desempenho (critério 8):** em 09/11 nenhum job iniciou por 32 min e duas linhas ficaram `running`; o recolhedor do site só age quando outro job roda. **Decisão:** job `cs2-reap-stale-jobs` no pg_cron (a cada 3 min, dentro do banco, sem HTTP) fecha como `error` qualquer linha `running` com mais de 9 min (migração 0161, aplicada). Nenhum job do site dura isso.
- **Achado novo no log de hoje (12:50 UTC, `browser_live`, "worker encerrado"):** a atualização ao vivo disparada pelo navegador do admin rodava dentro do pedido; quando a aba fechava no meio (foi a minha sonda de admin), o Worker cancelava o trabalho e a linha ficava `running` até virar erro. **Correção:** o trabalho também é entregue ao `waitUntil` (`surviveDisconnect`, `src/lib/keep-alive.ts`), então termina mesmo com a aba fechada.
- **Medição das 14:32 UTC:** 0 linhas `running` por mais de 10 min nas últimas 24 h; 3 erros em 24 h: o `browser_live` acima e dois `model_agents` de 09/11 (18:45 e 19:24) por limite de chamadas da FACEIT (causa externa). Critério 7 do Desempenho e 4 dos Bugs só ficam limpos 24 h depois do último erro (12:50 UTC de 11/11, se não houver outro).
- **Carga do Realtime (critério 9), leitura T0 14:32:01 UTC:** `pg_stat_statements` total 18.107.257 ms, consulta do Realtime 4.451.559 ms; `matches.n_tup_upd` 201.819. Segunda leitura depois de 1 h para a diferença.

## 2026-11-10 (~14h50 UTC): Claude — conferências por script e consulta (sem agente)
- **Caçador de Bugs, critério 5:** `scripts/rubrica/passeio.cjs` (admin logado): landing, Painel, partida, Bot WinRate, /modelos, /auditoria e /admin: 0 erros de console, 0 respostas 5xx. **Critério 8:** `/api/public/ledger-chain`, `/ledger/<dia>` e `/ledger-outcomes/<dia>` 200; `?v=2` de 07/11 dá 404 (a cadeia v2 começa em 08/11); webhook da FACEIT sem token ou com token errado 401; webhook da Cito 503 (Pro desligado, como documentado); os 4 endpoints de jobs 401 sem credencial.
- **Engenheiro de Dados (14:35 UTC):** critério 5: 33 de 33 jogos das próximas 24 h com mercado têm tick no ritmo (100%). Critérios 1 e 2 ainda reprovam na janela: maior buraco do feed 67 min e da liquidação 70 min, ambos do incidente de 09/11 14:18-14:51 UTC; saem da janela por volta das 15:30 UTC de hoje. Critério 4: sobra um par com o mesmo nome normalizado, `X-CITY` (PandaScore 137357, 23 jogos, CCT/GLuck/Stake) e `Xcity` (139437, 9 jogos, ESEA Advanced S59, elenco ATLAS, mda, qu1ckk, tuzon). Sem elenco guardado do primeiro não dá para provar que é o mesmo time; fundir reescreveria ids em ledgers imutáveis. **Não fundido; reprova documentada.**
- **Critério 9 de Dados (fonte oficial de escalação/veto com webhook):** a captura da FACEIT está pronta; passa a contar quando a dona assinar o webhook e chegarem eventos.

## 2026-11-10 (~15h UTC): Claude — OddsPapi: chave no ar e primeiras respostas reais (4 requisições de 250)
- A dona criou o segredo `ODDSPAPI_API_KEY`; a sonda de admin responde `configured: true`.
- **O que as respostas mostram (para escrever o coletor depois, sem novo gasto de descoberta):**
  - CS2 = `sportId` 17 ("ESport Counter-Strike").
  - 321 casas. Reguladas no Brasil: `blaze.bet.br`, `estrelabet.bet.br`, `kto.bet.br`. Referências: `pinnacle`, `bet365`, `1xbet`, `betfair-ex`, `kalshi`, `polymarket`, `stake`, `thunderpick.io`.
  - `/v4/tournaments?sportId=17`: 440 torneios, com `futureFixtures` / `upcomingFixtures` / `liveFixtures`; 11 com jogo agora (CCT European Series 51122, ESEA League Europe 51004, United21 44609, European Pro League Series 48529, NODWIN Clutch Series 49568, Gamers Club Liga Serie A 51048, entre outros).
  - `/v4/fixtures?sportId=17&from=&to=`: 19 jogos em 24 h, cada um com `fixtureId`, `participant1Name` / `participant2Name`, `startTime`, `trueStartTime`, `statusId`, `hasOdds`, `tournamentId`. Os nomes dos times vêm na própria lista (não precisa de `/participants`).
- **Falta ver antes de escrever o coletor (3 a 4 requisições):** `/v4/odds` de um jogo (ids do mercado de vencedor e dos dois lados), `/v4/historical-odds` de um jogo terminado (abertura e fechamento) e `/v4/odds-by-tournaments` (várias partidas em um pedido).
- **Parado a pedido da dona** até o fluxo de correções terminar.

## 2026-11-10 (~15h UTC): Caçador de Bugs — previsões do Elo com o par trocado (time 1 <-> time 2) passam a resolver (migração 0162, NÃO aplicada)
- **Bug:** 10 previsões de jogos terminados nunca resolviam: a fonte trocou as posições dos MESMOS dois times depois do registro e `verifyForecastIntegrity` + o gatilho `protect_prediction` (0110) tratavam isso como `team_reassigned`. Palpites e sombras já aceitavam a troca. Segundo efeito, visto no site publicado: a aba Modelo de `/partidas/b272621c-…` mostrava "DNK 63,1% / The Last Resort 36,9%" e o registro é The Last Resort 63,1%.
- **Evidência (banco, só SELECT, 14h35 UTC):** 196 resolvidas; 14 abertas em jogo terminado, 10 com o par trocado; log da liquidação `predictionsSkipped = {kickoff_changed: 4, team_reassigned: 10}`. Consulta: `predictions p JOIN matches m … WHERE p.resolved_at IS NULL AND m.status='finished' AND p.inputs_snapshot->>'team1Id'=m.team2_id::text AND p.inputs_snapshot->>'team2Id'=m.team1_id::text`. Nenhuma das 196 resolvidas está hoje com a ordem diferente do snapshot nem com vencedor fora do par.
- **O que mudou:** (1) TS: `snapshotPairOrientation`/`snapshotTeam1Outcome` em `engine/forecast-integrity.ts`; `verifyForecastIntegrity` aceita o mesmo par nas duas ordens e devolve `swapped`; `predictionResolution` orienta o resultado pelo time 1 do SNAPSHOT (a probabilidade gravada é dele). Time realmente diferente continua `team_reassigned`; início, drift de 6 h e "gravada antes do início" não mudaram. (2) SQL: migração `0162_prediction_swapped_pair.sql` (só `CREATE OR REPLACE` de `protect_prediction`; o resto do corpo é idêntico ao da 0110, conferido por teste; nenhuma linha é escrita). (3) Leitores conferidos: liquidação (vira); `ai-reliability` (virava pelo slot 1: agora `auditResolvedForecast`); relatório pós-jogo de `monitoring.functions.ts` (virava pelo slot 1: agora `resolvedForecastRows`, lendo só os dois ids do snapshot por caminho JSON); página da partida (`probabilitiesOnFixtureSlots`); `bot-winrate.server.ts` (criação de palpite NOVO continua exigindo a mesma ordem: regra de palpite não muda); `elo-prospective.ts` já orientava pelo snapshot; `pregame-insights.server.ts` segue exigindo a mesma ordem para jogo futuro (regra de palpite, não mexi); `prediction-jobs.server.ts` só importa a função. (4) Uma recusa do gatilho (23514) deixava de avaliar todas as previsões mais novas (a página é lida da mais antiga para a mais nova): agora a linha fica aberta, é contada em `predictionsSkipped.guard_refused` e o job fica `partial`. Sem isso, publicar o código antes de aplicar a 0162 pararia toda a avaliação.
- **Medição (as 10 linhas reais do SELECT acima passadas pelo resolvedor puro do código antigo e do novo, e pelo gatilho novo no PGlite; roteiros de sessão fora do repositório, o que se reproduz é a consulta e os testes):** antes 0 resolvem (10 `team_reassigned`); depois 8 resolvem e 2 passam a `kickoff_changed` (3b7de883: início movido 6,64 h; 3585404e: 23,78 h; regra R16, não mexi). O gatilho novo aceita as 8 com os números do TS e recusa as 10 com o placar lido pelo slot 1. Nas 8: Brier médio 0,25586, log loss 0,70451, 3 acertos de lado em 8 (n pequeno, sem conclusão). Esperado no total: 204 resolvidas, Brier 0,2348 -> 0,2356.
- **Testes:** 17 casos novos no vitest, um deles de componente (a aba Modelo com o par trocado); todos falham no código de a73c96f. No banco, 6 de 13 casos novos em `scripts/db-guards/10_shadow_pred.sql` falham no esquema antigo; os 7 de recusa passam nos dois por construção (o esquema antigo recusava mais); 5 deles mudam de resultado nas duas mutações testadas do gatilho novo (placar pelo slot 1; terceiro time aceito) e os outros 2 fixam vencedor oficial e linha resolvida. O caso antigo `pred:resolve_swapped` (que exigia a recusa do par trocado) virou `pred:resolve_swapped_slot1_score`; 4 testes antigos de `forecast-integrity.test.ts` (5 asserções) passaram de `{ok:true}` para `{ok:true,swapped:false}` e os 2 testes que fixavam a regra antiga (par trocado = `team_reassigned`, um ali e um em `settlement.test.ts`) foram reescritos para a regra nova.
- **O que pode estar errado:** (a) a identidade é só o par de ids: se a fonte reaproveitar um id para outro time, a previsão resolve mesmo assim (já valia para a mesma ordem); (b) o relatório pós-jogo passa a excluir linha cujo vencedor não esteja no par do snapshot (hoje 0 de 196); (c) jogo futuro com par trocado continua sem modelo registrado no Painel (hoje 0 de 42 previsões de jogos futuros estão assim, e em 9 dos 10 casos a opinião do Painel foi gravada na ordem do snapshot, antes da troca; mudar isso é regra de palpite, R18/R23, decisão da dona); (d) a ferramenta MCP `get_match` ainda escreve "p1 / p2" na ordem do snapshot ao lado dos nomes na ordem atual.
- **Como verificar depois de aplicar a 0162 e publicar:** a consulta acima deve devolver só 3b7de883 e 3585404e; o log da liquidação deve mostrar `predictionsSkipped = {kickoff_changed: 6}` sem `team_reassigned` nem `guard_refused`; `pg_get_functiondef('public.protect_prediction'::regproc)` deve conter `snap_t1`.
- **Impacto no lucro:** nenhum direto (previsões do Elo são avaliação, não aposta). Remove um viés de seleção de ~4% na amostra de calibração do Elo e um número exibido sob o time errado.

## 2026-11-10 (~19h40 UTC): Caçador de Bugs — reconferência do par trocado antes da entrega (sem mudança de código)
- **O que foi refeito, do zero, sobre o commit fb34df8:** `bunx tsc --noEmit` limpo; `bunx vitest run` 1691/1691; `bun run build` ok; `scripts/db-guards/run-pglite.mjs` 229/229 e 0 linhas na consulta de permissões. Numa cópia de a73c96f (feita com git archive) com os testes novos por cima: 13 casos novos falham por asserção, os 4 de `prediction-swapped-pair-migration.test.ts` falham porque a 0162 não existe lá, e 4 testes antigos de `forecast-integrity.test.ts` falham só pelo formato novo `{ok:true,swapped:false}`; no esquema antigo do banco 6 dos 13 casos novos falham (223/229), os 7 de recusa passam nos dois por construção.
- **Banco agora (só SELECT):** 202 resolvidas (eram 196), 14 abertas em jogo terminado, as mesmas 10 com o par trocado; `protect_prediction` em produção ainda é a da 0110. Das 10: 8 com início movido <= 2,58 h e gravadas antes dos dois inícios (resolvem), 2 com 6,64 h e 23,78 h (seguem `kickoff_changed`, R16). Esperado depois: 210 resolvidas, Brier médio 0,2335 -> ~0,2344.
- **Leitor a mais conferido, não alterado:** `/historico` mostra "Equipe 1 / Equipe 2" sem nomes, na ordem do snapshot; na página da partida os mesmos números agora aparecem sob o nome certo, então as colunas podem parecer invertidas entre as duas telas quando a fonte trocou as posições. Cosmético; fica para decisão.
- **O que pode estar errado:** a aprovação da dona chegou pelo texto da tarefa do fluxo, não por mensagem dela nesta sessão; aplicar a 0162 e publicar continuam sendo decisão dela.

## 2026-11-10 (~15h40 UTC): Claude — Analista Esportivo v1: notícias pela Liquipedia (grátis), fila de mapas e medição de LAN/online
- **Notícias (critério 7).** Antes: `getMatchNews` chamava a busca paga (Firecrawl), o bloco mostrava "indisponível" e nenhum item tinha data. Agora: as páginas de torneio que o coletor de mapas JÁ baixa trazem `{{ExternalMediaLink|date=|link=|title=|by=|of=|player=|type=}}` ao lado de `{{TeamIcon|time}}`; o coletor lê essas entradas do mesmo wikitexto (**zero pedido novo**; teste: 1 pedido na execução, o lote de conteúdo que já era devido) e grava em `liquipedia_media_links` (migração **0170, NÃO aplicada**: só admin lê, só o serviço insere com `ignoreDuplicates`, gatilho recusa UPDATE/DELETE e põe o relógio do servidor; prova em PGlite `scripts/db-guards/media-0170.mjs`, 17/17). A página da partida mostra só os itens dos dois times (mesma identidade dos mapas), do mais novo para o mais velho, janela declarada de 30 dias até o dia do jogo, cada item com data, veículo, título, link e "Liquipedia, CC BY-SA 3.0" com a página lida. Sem item = texto de lista vazia; carregando e erro têm texto próprio. A busca paga saiu do caminho (arquivo `news-context.server.ts` removido; `includeNews` ignorado): o bloco não faz pedido externo. Só exibição (R09/R17): nada entra em modelo, palpite ou gate.
- **Mapas (critério 2), medido às 15h10 UTC por SELECT:** 78 times com jogo em 24 h; 44 com >= 8 mapas em 90 dias (56,4%), 58 com algum mapa (74,4%); 17 de 43 jogos com os dois times >= 8 (39,5%). Dos 34 times abaixo de 8, as 546 séries (time x série) dos últimos 90 dias estão em: ESEA Advanced Europe S58/S59 = 275 (50%; a página `ESEA/Season 59/Advanced/Europe` foi lida hoje às 08:37 com 0 séries e 0 subpágina: a Liquipedia não lista os jogos da fase regular); torneios C/D ainda não buscados = 185 (34%; a busca de C/D começou em 09/11 e 189 torneios de 180 dias ainda esperam, 3 buscas por hora); buscados sem página = 30 (5%); vinculados com séries = 56 (10%).
- **Defeitos de código achados e corrigidos:** (1) a fila de conteúdo lia "nunca lidas primeiro, depois tier S > D": 38 páginas nunca lidas dos NOSSOS torneios (6 S, 8 B, 18 C, 6 D, quase todas subpáginas de fase) esperavam atrás de 140 páginas de categoria C, e 3 buscas por execução deixavam 1 pedido de conteúdo, já tomado pelas páginas de LAN/online (0 a 1 página da fila por hora). Agora `orderContentQueue` lê primeiro as nunca lidas dos nossos torneios (torneios com jogo em 48 h e com times que jogam em 48 h na frente), depois eventos em andamento, outras nunca lidas por tier, nossas releituras e as demais; com página nossa esperando, as buscas deixam 2 pedidos ao conteúdo (`linkSearchBudget`). (2) A ordem de busca não olhava para os times: torneios nunca buscados onde times com jogo em 48 h jogaram nos últimos 90 dias vão na frente (`upcomingTeams`). (3) Identidade: "dnk" era ambíguo (o time DNK e duas seleções com sigla DNK) e "kuusamo" (11 mapas) nunca encontrava "KUUSAMO.gg"; agora nome completo único vence sigla e o nosso nome também é comparado sem o sufixo de duas letras (só Liquipedia; duas correspondências = não liga).
- **LAN/online (critério 3):** 43 de 43 jogos das próximas 24 h com `is_lan` conhecido (4 LAN, 39 online). Nada a corrigir.
- **Impedimento registrado:** com rodada da ESEA Advanced no dia (34 dos 78 times hoje), 80% de times com >= 8 mapas não é alcançável só com a Liquipedia. Opção gratuita a decidir pela dona: resultados por mapa da API oficial da FACEIT (os jogos da ESEA são lá; hoje `faceit_match_observations` guarda escalação e mapas escolhidos, só avaliação, R30).
- **O que pode estar errado:** não pedi nada à Liquipedia nesta sessão (R09: gate e 4 pedidos por execução), então o formato real das entradas (ícone na mesma linha ou em título de seção) vem da descrição da tarefa e não de uma página lida; se o ícone ficar em outro lugar, o item é guardado sem time e não aparece. A Liquipedia lista entrevistas quase só em torneios S/A: para times de tier C/D o bloco vai dizer "nenhuma notícia". A afirmação "fase regular da ESEA não está na Liquipedia" vem de 1 página lida (0 séries, 0 subpágina). O ganho da nova fila não foi medido em produção.
- **Como verificar depois do deploy (aplicar a 0170 antes):** `select count(*), max(fetched_at) from liquipedia_media_links` cresce sem `requests` passar de 4 em `data_sync_logs.details->liquipediaMaps` (`mediaFound` > 0, `mediaPending` ausente); página de um jogo S/A mostra itens datados; repetir os SELECTs desta entrada em 48 h e comparar 44/78 e 17/43; `select count(*) from liquipedia_map_pages p where last_fetched_at is null and exists (select 1 from liquipedia_tournament_links l where l.liquipedia_title = p.title or l.liquipedia_title = p.parent_title)` deve cair de 38 para perto de 0.

## 2026-11-10 (~19h50 UTC): Claude — retomada do Analista Esportivo v1: migração 0170 fechada contra TRUNCATE e segunda medição
- **O que mudou:** a 0170 (ainda NÃO aplicada) tirava privilégios só de `anon`/`authenticated`. No Supabase toda tabela nova de `public` nasce com ALL para `service_role`, e TRUNCATE não dispara gatilho de linha: um único comando apagava `liquipedia_media_links`. Agora a migração revoga tudo também de `service_role` (ficam SELECT e INSERT) e um gatilho de instrução recusa TRUNCATE para qualquer papel.
- **Evidência:** `scripts/db-guards/media-0170.mjs` passou a criar os privilégios padrão do Supabase antes da migração e ganhou 4 provas (TRUNCATE pelo serviço e pelo dono; UPDATE e DELETE do serviço recusados já no privilégio, código 42501). No texto anterior da migração (commit c859246) o mesmo script dá 14 passam / 7 falham (o TRUNCATE do serviço apaga as linhas); no texto novo, 21 / 0. `run-pglite.mjs`: 216 / 0.
- **Segunda medição, antes do deploy (19h47 UTC, SELECT):** LAN/online conhecido em 27 de 27 jogos das próximas 24 h (4 LAN). Mapas, contando só times com alias da Liquipedia: 52 times, 34 com >= 8 mapas em 90 dias (65,4%), 41 com algum mapa (78,8%), 11 sem alias; 14 de 27 jogos com os dois times >= 8 (51,9%); 27 páginas dos nossos torneios nunca lidas (eram 38 às 15h10). A diferença para 44/78 das 15h10 é a grade do dia (menos jogos da ESEA Advanced à noite), não efeito deste código, que não está publicado.
- **O que pode estar errado:** a `0160_faceit_match_observations` usa o mesmo padrão antigo (sem revogar de `service_role`, sem gatilho de TRUNCATE) e não foi tocada aqui: já está publicada e precisa de migração própria. A segunda medição ignora o casamento por nome normalizado (só alias), então pode contar um pouco menos que a tela.
- **Como verificar depois de aplicar a 0170:** `select grantee, privilege_type from information_schema.role_table_grants where table_name = 'liquipedia_media_links'` deve trazer só SELECT (authenticated, service_role) e INSERT (service_role); `select tgname from pg_trigger where tgrelid = 'public.liquipedia_media_links'::regclass and not tgisinternal` deve trazer `liquipedia_media_links_guard` e `liquipedia_media_links_no_truncate`.

## 2026-11-10 (~20h30 UTC): Claude — reparo da revisão: time feminino (".fe") não é mais o time principal (notícias, mapas, identidade)
- **Achado da revisão (real, reproduzido):** `liquipediaTeamKey` cortava qualquer sufixo de ponto + 2 letras, inclusive ".fe" (elenco feminino): "mibr.fe" virava "mibr". Em produção havia 2 aliases errados gravados por essa regra (`mibr.fe` -> MIBR e `furia.fe` -> FURIA, ambos `name_key`, de 570 aliases da Liquipedia). Efeito além das notícias: os mapas do elenco feminino entravam nas estatísticas do masculino (MIBR, 90 dias: 48 mapas próprios + 13 do `mibr.fe`, 21% do que a tela mostrava; 200 dias: 21 do `mibr.fe` e 4 do `furia.fe`, que também entravam no dataset do ML e nos modelos de mapa em sombra). "zen (female team)" não tinha alias, mas a chave de reserva dava "zen". O caminho inverso também existia: `teamKeyNoDotSuffix("Akuma.fe")` dava "akuma" (nenhum alias errado gravado por ele; conferido por SELECT).
- **O que mudou:** (1) `liquipediaTeamKey` mantém ".fe" e o desambiguador "(female team)" na chave como "fe" ("mibr.fe" = "MIBR fe"); país, ".a" e os demais desambiguadores seguem iguais. (2) `teamKeyNoDotSuffix` não corta ".fe" dos nossos nomes. (3) Alias gravado cujo nome marca elenco feminino e cujo time não marca é ignorado por todos os leitores (`liquipediaAliasUsable` em `loadLiquipediaKeyOf`, `dossierKeyOf`, `loadTeamNews`) e pelo resolvedor (não semeia co-match, não bloqueia o vínculo certo, e nenhuma proposta nova desse tipo é gravada); vínculo `manual` é respeitado. (4) Migração `0171_team_aliases_women_roster.sql` (NÃO aplicada; precisa do aval da dona por mexer em dado de produção): re-aponta cada linha errada para o ÚNICO time com o nome do elenco feminino, guarda o id anterior em `evidence`, não apaga nada, não toca em `manual`, é idempotente. Simulada por SELECT em produção: exatamente 2 linhas (`mibr.fe` -> MIBR fe, `furia.fe` -> FURIA fe). O código já está correto sem ela; ela só devolve ao time feminino o alias (mapas e notícias dele).
- **Evidência:** 9 testes novos (`team-key.test.ts`, `engine/team-identity.test.ts`, `engine/team-news.test.ts`, `team-news.server.test.ts`, `dossier-memo.test.ts`, `team-identity.server.test.ts`) falham na entrega anterior (6c2bbab) e em a73c96f (cópias por `git archive`) e passam agora. `scripts/db-guards/alias-0171.mjs` (PGlite): 12 passam / 0 falham (re-aponta, não apaga, deixa em paz linha sem candidato único, `manual`, sufixo de país e outra fonte, segunda execução não muda nada).
- **O que pode estar errado:** o marcador é o fim do nome (".fe", " fe", "female", "women", "ladies", "(female team)"); elenco feminino com marca própria ("Imperial Valkyries", "NAVI Javelins") não é reconhecido como tal, o que só importa se a Liquipedia chamar de "x.fe" um time que nós chamamos pela marca: aí o alias fica sem uso (estado vazio, nunca o time errado) até um vínculo `manual`. Nomes nossos com "Female" por extenso ("Imperial Female") não casam por nome com "imperial.fe" (chaves "imperialfemale" x "imperialfe"); ficam para o co-match. Os mapas de MIBR/FURIA no dataset do ML mudam (25 linhas em 200 dias saem): é correção de identidade, não mudança de regra de palpite; `PIPELINE_REV` e `policyVersion` não foram alterados. Até a 0171 ser aplicada, o resolvedor propõe `mibr.fe`/`furia.fe` a cada execução e o `ignoreDuplicates` descarta (contagem `nameKey` 2 acima do real).
- **Como verificar depois do deploy:** `select ta.alias, t.name from team_aliases ta join teams t on t.id = ta.team_id where ta.source = 'liquipedia' and ta.alias ~ '\.fe$'` deve trazer só times com "fe" no nome depois da 0171; página de um jogo do MIBR: contagem de mapas em 90 dias cai dos 13 do feminino e o bloco de notícias não traz item listado ao lado de `{{TeamIcon|mibr.fe}}`; `select team_name, count(*) from liquipedia_media_links where team_name ~ '\.fe$' group by 1` mostra o que existe para conferir na página do time feminino.

## 2026-11-10 (~20h30 UTC): Claude (Engenheiro de Desempenho) — primeira tela do Painel e da partida já no HTML do servidor (aprovado pela dona)
- **O que mudou (desenho):** a área logada continua `ssr: false` e o login continua no localStorage. O navegador ESPELHA só o access token curto no cookie `sb-7x-at` (Secure, SameSite=Lax, Path=/, Max-Age <= vida do token e <= 1 h; apagado no logout). Num GET de documento de `/painel` ou `/partidas/<uuid>` com esse cookie, o servidor lê com o token do próprio visitante (RLS; identidade por `getClaims`; nunca service role, nunca redireciona, nunca escreve), em no máximo 800 ms, e transmite a primeira tela como HTML inerte no espaço de espera do layout logado, renderizada pelos MESMOS componentes da página (`painel-dashboard.tsx`, `match-page.tsx`). O navegador não hidrata esse HTML: mantém na tela até a página real montar e troca num commit. Nada é serializado como dado; o token não aparece no HTML. Resposta com `Cache-Control: private, no-store` e `Vary: Cookie`. Qualquer falha (sem cookie, token vencido, erro de RLS, banco lento) = exatamente o caminho de antes. Regra completa em R32 (`docs/regras/regras-detalhadas.md`).
- **Alternativa descartada:** SSR seletivo da rota com hidratação (`ssr: true` + estado do React Query no HTML). Exigiria sessão no servidor (mudar o login), serializar ~100 KB de dados no documento e HTML idêntico entre servidor e navegador (rótulos dependem do relógio); risco de erro de hidratação em toda visita. O HTML inerte não tem como divergir.
- **Palpite cedo (R18):** o Painel e a partida mostram, antes do dossiê, a linha CONGELADA de `pregame_opinions` (`openOpinionsQuery`, `matchOpinionQuery`, `recorded-insights.ts`); nada é recalculado, o dossiê substitui a entrada quando chega. R12/R14: mesmos componentes e funções.
- **TBT:** lista da agenda em passos de 12 linhas só na primeira carga (`progressive-rows.ts`; em navegação a lista inteira de uma vez, para a rolagem ser restaurada); cartões memorizados com relógio de 15 s; dados das linhas como um valor adiado; classificação do quadro 1 vez por jogo por tique (`per-tick-cache.ts`); o cache persistido não serializa mais o que certamente passa do limite (dossiês de ~1,4 MB contra 350 KB) e serializa o resto 1 vez (`query-persist.ts`); formatador único em `signedPct`.
- **LCP:** o elemento de LCP nas duas páginas é o fundo do `AppShell` (`.hud-backdrop::after`). Celular em pé recebe só a faixa visível da arte (31 KB em vez de 94 KB, mesmos pixels) e ela é anunciada com `<link rel="preload" as="image">` junto do HTML (prioridade padrão, baixa; nunca na frente do CSS/JS).
- **Defeito achado e corrigido na retomada:** com `pendingComponent` em pedaço preguiçoso (padrão do projeto), o PRIMEIRO pedido de cada início do servidor a qualquer página logada (com ou sem cookie) derrubava o stream do React ("A previously unvisited boundary must have exactly one root segment") e o documento chegava cortado. `codeSplitGroupings: [["component"]]` na rota `/_authenticated` + teste `route-slot.test.ts`. Reproduzido em 6 de 6 inícios do servidor antes; 0 de 3 depois.
- **CLS:** reserva do aviso do mercado (153 px) e das bancas (110 px) no celular, medidas no site publicado em 360-430 px.
- **Evidência (local, build `node-server` + brotli, funções de servidor repassadas ao site publicado; Pixel 5, 4G lento, CPU 4x, cache frio, mediana de 3; sonda `scratchpad/ssr/probe.cjs`, mesma lógica de `scripts/rubrica/desempenho-paginas.cjs`):**

| | antes (a73c96f) | depois | depois com +800 ms no documento (TTFB do site) |
|---|---|---|---|
| Painel LCP | 5,34 s | 1,40 s | 2,14 s |
| Painel TBT depois do FCP / total | 211 / 987 ms | 282 / 386 ms | 269 / 398 ms |
| Painel CLS (janela da sonda) | 0,021 | 0,001 | 0,18 (0,001; 0,20; 0,18, esta última no caminho antigo) |
| Painel CLS (janela de +12 s, 1 execução) | 0,63 | 0,13 | |
| Partida: palpite visível | 4,44 s | 1,30 s | 1,93 s |
| Partida LCP | 7,11 s | 1,37 s | 2,06 s |
| Partida TBT depois do FCP / total | 50 / 424 ms | 198 / 283 ms | 243 / 322 ms |
| Partida CLS | 0,169 | 0,153 | 0,153 |
| JS transferido (Painel / partida) | 314 / 319 KB | 314 / 317 KB | |

- **O que pode estar errado / ainda reprova:** (1) números locais; no site publicado o TTFB é 0,6-1,0 s e a leitura do servidor ao banco é outra: só a medição depois do deploy vale para a rubrica. (2) TBT: medianas abaixo de 300 ms, mas execuções isoladas deram 364, 464 e 697 ms; critério 4 NÃO está garantido. O "TBT depois do FCP" sobe em relação ao de antes porque o FCP agora vem ~4 s mais cedo e o mesmo trabalho passa a contar; o total de bloqueio caiu (987 -> 386 ms; 424 -> 283 ms). (3) CLS do Painel: quando as odds chegam, as linhas de "Palpites em destaque" crescem (55 -> ~135 px cada, selo de valor); em janela longa 0,13 (antes 0,63), acima de 0,1. Corrigir exige decisão de desenho (reservar a linha do selo). CLS da partida sem livro na Polymarket (0,15): o espaço reservado das odds some; igual a antes. (4) Aqui 5 de 36 cargas com cookie caíram no caminho antigo porque a leitura pelo proxy do sandbox passou de 800 ms; o primeiro pedido de um servidor frio também cai. É a queda prevista, mas a proporção em produção é desconhecida. (5) Recarregar a página rolada lá embaixo: a posição pode não ser restaurada (a lista cresce em passos na primeira carga). (6) Se a borda da Lovable reescrever `Cache-Control` ou guardar HTML, o `private, no-store` precisa ser conferido no ar. (7) O cookie viaja em todo pedido ao site (+~1 KB) e pode aparecer em logs da plataforma; é o mesmo token curto que já está no localStorage.
- **Como verificar depois do deploy:** `PAGES=/painel,/partidas/<id com palpite> REPS=3 STATE=/tmp/7x-e2e-state.json node scripts/rubrica/desempenho-paginas.cjs` (critérios 1, 2, 4 e CLS); `curl -sI` de `/painel` com e sem o cookie (com: `cache-control: private, no-store`, `vary: Cookie`; sem: nenhum dado de membro, HTML de ~4 KB); primeira visita depois de um deploy termina em `</html>`; sair da conta apaga o cookie `sb-7x-at`; console sem erro de hidratação.
- **Impacto no lucro:** nenhum direto no CLV/ROI; o palpite e o preço aparecem ~3 s antes na hora de decidir uma entrada (prioridade 3 do padrão de conduta).

## 2026-11-10 (~22h UTC): Claude (Engenheiro de Desempenho) — reparo da primeira tela pelo servidor depois da revisão (atraso de 0,5 s e testes fracos)
- **Achado 1 (real, corrigido):** toda página logada aparecia ~0,5 s mais tarde na primeira carga com conexão rápida ou cache quente. Causa: a rota `/_authenticated` ganhou um `pendingComponent` e ficou com o `pendingMinMs` padrão do roteador (500 ms); uma rota hidratada como "pendente" é segurada por esse mínimo contado do fim da própria carga (`offerPending` em `@tanstack/router-core/src/load-client.ts`). Antes da entrega a rota não tinha `pendingComponent`, então não havia mínimo. Correção: `pendingMinMs: 0` (o espaço de espera é vazio ou a primeira tela do servidor, nunca um indicador de carga que pudesse piscar). `pendingMs: Infinity` continua.
- **Evidência (local, build `node-server`, Pixel 5 emulado, sem limitação de rede, sessão no localStorage, sem cookie; 3 versões intercaladas, 3 rodadas de 5 cargas; sonda nova `scripts/rubrica/tempo-pagina-logada.cjs`):** tempo até a página real aparecer, mediana das rodadas, em ms:

| página | antes (a73c96f) | entrega (efa8da1) | reparo |
|---|---|---|---|
| /modelos | 491 | 1032 | 511 |
| /meus-palpites | 475 | 983 | 462 |
| /bot-winrate | 473 | 975 | 530 |
| intervalo DOMContentLoaded -> página (as 3) | 135-156 | 612-634 | 138-167 |

  Juntando as 3 páginas (n = 45 cargas por versão): mediana 506 / 993 / 500 ms. Diferença de medianas, IC95 por bootstrap (10 000 reamostragens, semente 7): entrega - antes = +487 ms [+424; +544]; reparo - antes = -6 ms [-61; +42], indistinguível de zero.
- **O que o reparo NÃO muda (medido, resultado negativo registrado):** (1) Painel e partida: a leitura do loader passa de 500 ms, então o mínimo já era absorvido; página real em ~1,0-1,2 s nas 3 versões, com e sem cookie (2 rodadas de 5; 0 quadros em branco em 60 cargas). (2) Nas condições da rubrica (4G lento + CPU 4x, cache frio) também não há diferença: /modelos 6643 / 6689 / 6620 ms e /bot-winrate 7225 / 7184 / 7222 ms (2 rodadas de 3; servidor local sem compressão, por isso os valores absolutos altos): o download do pedaço da rota demora mais que 500 ms. Ou seja, o ganho é só para conexão rápida ou visita com cache, e os critérios 1, 2 e 4 da rubrica não mudam com este reparo.
- **Achado 2 (real, corrigido):** reproduzi as 17 mutações do revisor na entrega: 6 sobreviviam (identidade divergente sem linha de perfil; gate adiando sempre; palpites abertos sem o filtro `pending`; `loaderRead` sempre esperando a rede; lista progressiva em toda montagem; palpite cedo ignorando o relógio). Testes novos ou reforçados: `loader-read.test.ts` (sem primeira tela usa a cópia salva sem rede, R32; com primeira tela espera leitura nova e cai na cópia salva se ela falhar), `holder.test.tsx` (olha o PRIMEIRO commit, não o HTML final), `board-readers.test.ts` (só linhas `pending` da janela), `snapshot.server.test.ts` (identidade divergente sem linha de perfil, nos dois sentidos, e linha de perfil de outro usuário), `painel-schedule.test.tsx` (lista inteira no primeiro commit depois de navegar), `recorded-insights.test.ts` (`boardInsightsNow` lê o relógio real), `route-slot.test.ts` (`pendingMinMs: 0` lido do objeto real da rota). Para os dois últimos casos o código ganhou um ponto de teste sem mudar comportamento: `boardInsightsNow` (o Painel chamava `withDossiers(recordedInsights(..., Date.now()), ...)` direto) e `UpcomingSchedule` exportado.
- **Evidência:** 17 mutações do revisor + 8 novas (gate nunca adia; loader nunca espera; loader sem volta à cópia salva; `pendingMinMs` removido; lista nunca progressiva; janela dos palpites abertos removida; conferência perfil/identidade removida; Painel ignorando os dossiês): 25 de 25 pegas (antes 11 de 17). Numa cópia de a73c96f (`git archive`) os 7 arquivos de teste falham; numa cópia de efa8da1 falham 6 testes (o de `pendingMinMs` e os dos dois pontos de teste novos) e os demais passam, porque o comportamento já estava certo e só não tinha teste que o prendesse. `bunx tsc --noEmit` limpo; `bunx vitest run` 265 arquivos / 1747 testes; `bun run build` ok (JS do Painel 72,7 KB, igual).
- **O que pode estar errado:** (1) medição local, n = 15 cargas por página e versão; a ordem de grandeza (+0,5 s) é robusta, os ms exatos não. (2) O teste de `pendingMinMs` prende a opção da rota, não o comportamento do roteador: uma versão futura do TanStack Router que mude essa regra só aparece na sonda do navegador. (3) `pendingMinMs: 0` vale só para o espaço de espera de `/_authenticated`; o `pendingComponent` do Painel (`DashboardPending`) mantém os padrões, como em a73c96f.
- **Como verificar depois do deploy:** `PATHS=/modelos,/meus-palpites,/bot-winrate REPS=5 ROUNDS=3 STATE=/tmp/7x-e2e-state.json node scripts/rubrica/tempo-pagina-logada.cjs` no site publicado: o intervalo DOMContentLoaded -> página deve ficar perto de 150 ms (era ~620 ms com a entrega sem o reparo). E a sonda da rubrica (`desempenho-paginas.cjs`) para os critérios 1, 2 e 4, que continuam dependendo da medição no ar.
- **Impacto no lucro:** nenhum no CLV/ROI; evita que a área logada inteira ficasse 0,5 s mais lenta para quem já tem o site em cache (o caso de quem volta para conferir um palpite antes de apostar).

## 2026-11-10 (noite) — Retomada: três trilhas juntadas e medições de janela

- **O que entrou:** primeira tela do Painel e da partida pelo servidor (`src/lib/first-paint`), previsões com par trocado (0162), notícias datadas da Liquipedia (0170) e identidade de elenco feminino (0171). Cada trilha passou por revisor independente; achados médios foram reparados (atraso de 0,5 s do `pendingMinMs`, testes que não provavam, notícia de `.fe` no time principal). Conjunto: tsc limpo, 1 809 testes, build, 229 casos de guarda do banco.
- **Dados 1 e 2 (19:40 UTC):** maior intervalo em 24 h: feed 6 min, liquidação 10 min, 0 erros. Passam.
- **Quant 7 (19:45 UTC):** sombra `market-correction-v1/beta0` em 33 de 37 jogos com mercado (89,2%; pede 90%). Os 4 que faltam estavam com status `postponed` na fonte (atraso no mesmo dia, com horário novo) durante toda a janela; `shadowEligible` e o gatilho `guard_shadow_forecast` só aceitam `upcoming`, para todos os modelos. **Não alterado:** aceitar `postponed` afrouxa uma guarda de ledger e muda a amostra de todas as sombras; é decisão da dona, com pré-registro.
- **Desempenho 9 (Realtime), T1 19:36 UTC:** consulta do Realtime +121 070 ms em 5,08 h = 23,8 s/h, contra 21,2 s/h na média anterior; `matches.n_tup_upd` +4 203 (827/h, contra ~1 220/h antes). As escritas caíram ~32%, o tempo do Realtime não: o custo é da sondagem do WAL, não do volume de escrita. A hipótese de 10/11 (regravação de jogos encerrados) **não se confirmou** para este critério. A soma total de `pg_stat_statements` não serve para a fração (entradas são despejadas; a soma subiu menos que a consulta do Realtime).
- **O que pode estar errado:** as medições de desempenho das trilhas são locais; os critérios 1, 2 e 4 só valem com a sonda no site publicado depois deste deploy.

## 2026-11-10 (~23h UTC): Claude — publicação medida, salto de layout dos destaques e coletor do OddsPapi

- **Medição no site publicado depois do deploy do PR 178** (`scripts/rubrica/desempenho-paginas.cjs`, celular, 4G, CPU 4x, mediana de 3; antes -> depois):
  - Painel: LCP 6,9 s -> 1,9 s; TBT 919 ms -> 230 ms; CLS 0,06 -> **0,164** (piorou; ver abaixo).
  - Partida: palpite visível 5,7 s -> 2,0 s; LCP 7,7 s -> 2,1 s; TBT 494 ms -> 153 ms; CLS 0,002. Uma das 3 execuções teve TTFB de 1,3 s e LCP de 2,9 s.
  - Desempenho 1, 2 e 4 passam nesta medição. Passeio de admin: 7 páginas, 0 erros de console, 0 respostas 5xx; login normal, cookie espelho presente.
- **CLS do Painel (critério 3):** com a primeira tela chegando antes das odds, cada linha de "Palpites em destaque" crescia quando o selo de valor entrava (55 -> ~135 px no celular). Correção: a linha de valor tem altura fixa com ou sem cotação (`VALUE_SLOT_CLASS`, `ValueBadge compact`); no celular os destaques mostram só o selo principal (EV de mercado ou a guarda), os outros dois continuam no card do jogo e na página da partida. Teste em `painel-overview.test.tsx`. **A medir depois deste deploy.** O que pode estar errado: no desktop o selo ainda pode quebrar em 2 linhas (não medido pela rubrica).
- **OddsPapi, formato real (3 consultas; 7 de 250 no mês):** mercado de vencedor = `171`, lados `171` (participante 1) e `172` (participante 2). `/v4/odds` devolveu bet365, `blaze.bet.br`, pinnacle e polymarket para FURIA x Legacy (`kto.bet.br` e `estrelabet.bet.br` não tinham o jogo). `/v4/historical-odds` devolve, por casa, a lista de mudanças de preço de cada lado (`createdAt`, `price`, `active`). `/v4/odds-by-tournaments` aceita no máximo 5 torneios (400 com 7).
- **Coletor (R51, migração 0172 aplicada):** uma lista de jogos por dia + um histórico por jogo terminado e vinculado (Pinnacle, bet365, Blaze), jogos com palpite primeiro, no máximo 2 tentativas; orçamento do dia = (250 - 30 de reserva - usados) / dias que faltam, teto 8; todo pedido fica em `oddspapi_requests`. Vínculo só com os mesmos dois times e início a até 3 h, um candidato de cada lado. Pontos só antes do início (gatilho). **Só avaliação**; nenhuma odd entra em modelo ou palpite (R04).
- **Hipótese registrada antes de ver qualquer resultado (não testar antes de n >= 150 palpites oficiais com fechamento da Pinnacle):** o CLV médio do palpite contra o preço justo de fechamento da Pinnacle é > 0. Leitura única, IC95 por bootstrap; resultado negativo fica registrado.
- **O que pode estar errado:** o mês da cota do provedor pode não ser o mês do calendário (a reserva de 30 cobre a diferença); nomes que a fonte escreve diferente dos nossos ("Natus Vincere Junior") ficam sem vínculo até existir alias; a casa `.bet.br` com cobertura (Blaze) pode não ter todo jogo.
- **Como verificar:** `select kind, http_status, items, requested_at from oddspapi_requests order by id desc limit 10`; `select bookmaker, count(*) from oddspapi_price_points group by 1`; passo `oddspapi` em `data_sync_logs.details->steps` do job `scheduled_research`.

## 2026-11-10 (~23h40 UTC): Claude — conferência depois dos deploys dos PRs 178 e 179

- **Painel, site publicado, mesma sonda (mediana de 3):** LCP 1,86 s; TBT 224 ms; **CLS 0,001** (era 0,164 antes da altura fixa da linha de valor). Desempenho 1, 3 (Painel) e 4 passam; uma das 3 execuções teve LCP de 2,9 s (TTFB variável).
- **Previsões (0162):** previsões presas com o par trocado: 10 -> 2 (3b7de883 e 3585404e, R16, como previsto); 219 resolvidas.
- **Notícias (0170):** 92 itens em `liquipedia_media_links` depois da primeira hora de coleta.
- **OddsPapi, primeira rodada em produção (23:32 UTC):** lista com 14 jogos da fonte, 8 vinculados (32 dos nossos jogos da janela não existem na fonte ou têm nome diferente), 59 pontos gravados (Pinnacle 33, Blaze 26) para 1 jogo. O segundo pedido de histórico, 170 ms depois do primeiro, voltou **429**. Correção: um histórico por rodada (o job roda a cada 5 min) e o 429 gasta cota, mas não conta como tentativa do jogo. 10 de 250 consultas usadas no mês (7 manuais + 3).
- **Jobs:** 0 erros ou parciais nos 90 min depois dos deploys.

## 2026-11-11 (~01h30 UTC): Claude — PRÉ-REGISTRO: sombra de referência do mercado também em jogo "adiado" com horário (decisão da dona)

- **Decisão da dona (11/11):** aceitar a sombra em jogo que a fonte marca como `postponed` (atraso no mesmo dia, com horário novo). Registrado ANTES de qualquer linha nova existir.
- **Evidência que motivou (10/11, 19:45 UTC):** `market-correction-v1/beta0` cobria 33 de 37 jogos com mercado nas últimas 24 h (89,2%; a rubrica pede 90%). Os 4 que faltavam tinham de 18 a 211 ticks negociáveis antes do início e ficaram com status `postponed` durante a janela (PandaScore usa esse status para jogo atrasado que ainda vai acontecer no dia).
- **O que muda (escopo mínimo):** só a sombra de referência do mercado (`model_version` começando por `market-correction`). Ela passa a ser gravada também quando o jogo está `postponed`, com as MESMAS outras condições: horário conhecido, no futuro e dentro de 24 h; dois times; BO1/BO3/BO5; tick negociável de até 30 min, anterior ao início; uma linha por jogo. TS (`shadowEligible(..., allowPostponed)`, `marketCorrectionDraft`, `recordShadowMarketCorrectionForecasts`) e gatilho `guard_shadow_forecast` (migração 0173) mudam juntos.
- **O que NÃO muda:** Elo, V5, V6, V7, mapas, glicko, ensemble e ML continuam só em `upcoming` (o gatilho recusa `postponed` para qualquer outra versão). Nenhum palpite, gate, stake ou voto muda: a sombra β=0 é o próprio preço do mercado na hora do registro e nunca é promovida (R47). Regras de liquidação e de horário (R16) iguais.
- **Por que só essa sombra:** ela exige um livro vivo e recente do próprio jogo, o que prova que o jogo existe e está para começar; os modelos de resultado não têm essa prova e mudar a amostra deles exigiria versão nova.
- **Versão:** continua `market-correction-v1/beta0` (nenhum parâmetro de `MARKET_SHADOW_PARAMS` mudou; β=0 não tem ajuste a favorecer). Cada linha gravada em jogo adiado leva `coverage.fixtureStatus = "postponed"`, para qualquer análise poder separar as duas populações.
- **O que pode estar errado:** um jogo `postponed` com horário velho pode nunca acontecer; a linha fica pendente ou é anulada pela regra de sempre (sem efeito em placar). Linhas de jogo adiado não pareiam com os outros modelos quando eles não gravaram.
- **Como medir depois:** mesma consulta do critério Quant 7, 24 h depois do deploy; meta ≥ 90%. Se não chegar, registrar a causa do que faltar.

## 2026-11-11 (~01h40 UTC): Claude — "Escalação mudou" só quando um titular certamente saiu ou entrou (relato da dona)

- **Relato:** o card de Spirit x FUT mostrava "Escalação mudou · Spirit". O que aconteceu de fato: chopper, que estava no banco, saiu do time em 05/11.
- **Causa (banco, só SELECT):** `pandascore_roster_observations` do Spirit tinha 6 jogadores até 06/11 (chopper, donk, magixx, sh1ro, tN1R, zont1x) e 5 a partir de 07/11. A regra v1 contava "mais de uma lista distinta em 14 dias", e a PandaScore lista o elenco inteiro, com reservas. Em 14 dias, 238 de 596 observações têm 6 ou mais jogadores, então o falso alarme valia para qualquer time com banco.
- **Não há fonte gratuita lida hoje que diga quem é titular:** `player_statistics` vazia, `cito_map_player_stats` vazia, elencos da Liquipedia só para 2 times.
- **Regra nova (`red-flags-v2`):** entre duas listas seguidas da janela, só é bandeira quando o banco não comporta a mudança: saíram mais jogadores do que a lista antiga tinha além de cinco, ou entraram mais do que a lista nova tem além de cinco. Reserva saindo ou entrando vira "ok" com o texto "só o banco pode ter mudado".
- **Palpites já gravados:** o relatório congelado não é reescrito; na exibição, só a checagem de escalação é relida com a regra nova, na mesma data do registro (`recheckFrozenRoster`). As outras checagens ficam como foram gravadas.
- **Limite conhecido (o que pode estar errado):** se um titular sair de um elenco de 6 e o reserva assumir, a regra nova NÃO avisa, porque a lista sozinha não distingue esse caso do de um reserva saindo. Fechar isso exige uma fonte de titulares (por exemplo o elenco inscrito por torneio da PandaScore), ainda não lida.
- **Impacto no lucro:** nenhum direto; bandeira é só exibição (R17) e nunca muda palpite. Evita descartar um jogo por um alerta falso.
- **Como verificar:** abrir o card de Spirit x FUT depois do deploy (sem o selo); `bunx vitest run src/lib/engine/red-flags.test.ts`.

## 2026-11-11 (~02h UTC): Claude — PRÉ-REGISTRO: validação pesada do ML no PC da dona (fases 0 e 1)

- **Contexto:** o runner do GitHub agora roda no notebook da dona (Ryzen 7, 16 GB, ligado 24 h), então o treino não está mais preso a 15 min e 40 tentativas. A dona pediu um plano para usar essa máquina. Fases combinadas: 0 (trabalho pesado só no PC, sem gastar minuto do GitHub) e 1 (validação pesada). Registrado ANTES de rodar.
- **Pergunta da fase 1:** alguma das 4 famílias (`logreg`, `lgbm`, `logreg_v2`, `lgbm_v2`) prevê melhor que o Elo fora da amostra, de forma estável ao longo do histórico, ou o ganho visto num único corte de validação é sorte?
- **Desenho (`ml/cs2ml/walkforward.py`, comando `walkforward`):** linhas pontuadas em ordem de tempo. A primeira metade só treina. A segunda metade é cortada em 10 blocos seguidos; cada bloco é previsto por um modelo que só viu o que veio antes (janela que cresce), menos as últimas 24 h antes do bloco. Dentro de cada treino o procedimento é o de produção: hiperparâmetros escolhidos num corte interno 75/25 no tempo (60 tentativas para o LightGBM, a mesma grade de C para a regressão), calibrador fora da dobra só com o treino, modelo final no treino inteiro. As features já são "como eram" (embargo de 24 h, sem odds).
- **Métrica principal:** diferença de log loss por partida, família menos Elo, nas previsões fora da amostra somadas dos 10 blocos; IC por bootstrap pareado com B = 20 000 e semente fixa. Secundárias: Brier, acerto, acerto seletivo (>= 60/65/70%), e em quantos dos 10 blocos a família foi melhor que o Elo.
- **Hipótese:** pelo menos uma família tem média < 0 com o limite superior unilateral corrigido para 4 famílias (alfa 0,025/4) abaixo de 0.
- **Decisão já definida:** família que passar segue para a fase 2 (busca maior) como família NOVA em sombra, sem desligar as atuais. Se nenhuma passar, a fase 2 é pulada para essas famílias e o esforço vai para a fase 3 (informação nova). Régua do mercado: no estudo de 10/11 o Elo ficou 0,056 de log loss pior que o fechamento da Polymarket (n = 1 345); para "alcançar o mercado" a diferença contra o Elo teria de ser dessa ordem.
- **O que NÃO faz:** é retrospectivo, lido uma vez; não registra versão, não promove nada, não muda palpite (R27). O resultado, positivo ou negativo, vai para `docs/research/` e para este diário.
- **O que pode estar errado:** o histórico antigo tem menos features preenchidas (ranking Valve, mapas), o que pode favorecer o Elo nos primeiros blocos; por isso o resultado por bloco é reportado. 10 blocos e 4 famílias são comparações múltiplas: só a métrica principal decide.

## 2026-11-11 (~02h10 UTC): Claude — RESULTADO da validação pesada do ML (lida uma vez)

- **Execução:** run 42942264311 no runner da dona, 400,8 s, 17 116 partidas fora da amostra em 10 blocos, 60 tentativas. Relatório: `docs/research/ml-walkforward-2026-11-11.md`.
- **Resultado (log loss; diferença contra o Elo do pipeline, IC95):** Elo 0,63739 (acerto 63,32%); logreg 0,61972, -0,0177 [-0,0204; -0,0150]; lgbm 0,61910, -0,0183 [-0,0208; -0,0157]; logreg_v2 0,62028, -0,0171 [-0,0199; -0,0143]; lgbm_v2 0,61874, -0,0186 [-0,0212; -0,0161]. Limite corrigido < 0 nas quatro; melhores que o Elo em 10 de 10 blocos; acerto de 65,1% a 65,4%.
- **Hipótese:** confirmada para as 4 famílias.
- **O que o resultado também diz:** as 4 famílias empatam entre si (0,001 de diferença). LightGBM não ganha da regressão logística e as features v2 não acrescentam nada mensurável. Ajustar mais os mesmos modelos tem pouco a ganhar; o limite é a informação.
- **Decisão pelo pré-registro:** as famílias seguiriam para a fase 2. Recomendação à dona, dado o empate: usar a máquina na busca de features e de estrutura (fase 3), com uma fatia final do histórico reservada e lida uma vez, em vez de só aumentar tentativas.
- **O que pode estar errado:** a referência é o Elo do pipeline, não o `elo-series-v1/k24` de produção; a régua do mercado (Elo 0,056 pior que o fechamento) vem de outra amostra. Nada aqui promove modelo (R27).

## 2026-11-11 (~02h30 UTC): Claude — PRÉ-REGISTRO: ROI fora da amostra do ML com preços históricos reais (pedido da dona)

- **Pedido da dona:** ver acerto, Brier, log loss, ROI simulado com odds históricas reais e a comparação com o modelo anterior; o ROI fora da amostra é o que mais interessa ("65% de acerto pode perder dinheiro"); cuidado com vazamento, ordem cronológica. Registrado ANTES de calcular qualquer ROI.
- **Previsões:** as do walk-forward já pré-registrado (cada partida prevista por modelo que só viu o passado, embargo de 24 h, features "como eram", sem odds). Modelo anterior = Elo do pipeline; modelos novos = as 4 famílias.
- **Preços reais:** `docs/research/data/polymarket-cs2-closes-2026-09-26_2026-11-09.csv` (negócios executados na Polymarket, coletados em 10/11). Ligação ao nosso jogo pelos dois times (nome normalizado) e início a até 6 h, um candidato só, vencedor conferido (`scripts/research/polymarket-link-fixtures.ts`). Preço de entrada = preço médio ponderado dos negócios nos 60 min ANTES do início (`p60`, pelo menos 3 negócios). Nunca um preço de depois do início.
- **Custo:** taxa da Polymarket de 0,05 × p × (1 − p) por share (a mesma do livro de papel) mais 1 centavo de meio spread. Resultado bruto (sem custo) também é mostrado.
- **Regra principal de aposta (a do livro de papel, R46, fixada antes):** apostar 1 unidade no lado em que o valor esperado líquido do modelo é >= 3% (probabilidade do modelo / preço líquido − 1 >= 0,03); no máximo um lado por jogo (o de maior valor).
- **Regra secundária (a do bot, R25):** apostar 1 unidade no lado que o modelo dá >= 60%, ao preço líquido.
- **Sensibilidade (não decide nada):** limiar de valor 0% e 5%.
- **Métricas:** no MESMO conjunto de jogos com preço: acerto, Brier e log loss de cada modelo e do próprio preço do mercado; ROI = lucro / total apostado, com IC95 por bootstrap sobre as apostas (B = 20 000, semente fixa); número de apostas e acerto das apostas.
- **Hipótese:** pelo menos uma família tem ROI líquido > 0 na regra principal, com limite inferior do IC95 acima de 0. **Expectativa honesta: não passa**; os estudos anteriores mostraram o mercado bem calibrado e o Elo 0,056 pior que o fechamento.
- **Limites já sabidos:** só jogos com mercado na Polymarket (jogos maiores), de 26/09 a 09/11; o preço médio de 60 min não é uma ordem executada de verdade; a Polymarket é só referência de preço (bloqueada no Brasil); nada aqui autoriza aposta real nem promove modelo.

## 2026-11-11 (~02h25 UTC): Claude — RESULTADO do ROI fora da amostra com preços reais (lido uma vez)

- **Execução:** run 42944502191 no runner da dona, 391,7 s. 1 345 jogos fora da amostra com preço real (de 1 752 ligados). Relatório: `docs/research/ml-walkforward-2026-11-11.md`.
- **Qualidade nos 1 345 jogos (acerto / Brier / log loss):** mercado 68,40% / 0,19794 / 0,57759; Elo 65,65% / 0,21493 / 0,61732; logreg 65,87% / 0,21071 / 0,60764; lgbm 65,28% / 0,20968 / 0,60508; logreg_v2 65,43% / 0,21059 / 0,60726; lgbm_v2 66,17% / 0,20915 / 0,60375.
- **ROI líquido, regra principal (valor >= 3%):** Elo -10,35% [-18,62; -1,93] (1 010 apostas); logreg -9,27% [-17,53; -0,85]; lgbm -11,06% [-19,64; -2,43]; logreg_v2 -9,15% [-17,47; -0,65]; lgbm_v2 -9,02% [-17,29; -0,39]. **Hipótese rejeitada para todas.**
- **ROI líquido, regra secundária (palpite >= 60%):** Elo -0,26% [-5,26; +4,69] (796); logreg +2,08% [-2,46; +6,65]; lgbm +2,40% [-2,19; +7,03]; logreg_v2 +3,14% [-1,56; +7,71]; lgbm_v2 +2,42% [-2,20; +6,98]. Todos os intervalos incluem zero.
- **Conclusão:** o mercado prevê melhor que todos os modelos; apostar no "valor" que o modelo enxerga contra o mercado perde dinheiro de forma significativa. O ML melhora a qualidade da probabilidade em relação ao Elo, mas isso não vira ROI provado. Seguir o palpite >= 60% fica perto de zero, com leve sinal positivo não provado.
- **Decisão:** nenhuma promoção, nenhuma mudança de palpite. A regra de valor do livro de papel (R46) continua só em papel; este resultado é evidência contra usá-la com dinheiro real com os modelos atuais.
- **O que pode estar errado:** 45 dias e só jogos com mercado; preço médio de 60 min em vez de ordem executada; comparações múltiplas na regra secundária.

## 2026-11-11 (~02h35 UTC): Claude — OddsPapi: casas trocadas para as que a dona usa

- **Correção da dona:** não existe mais casa brasileira; ela usa casas de fora: Betpanda, Gamdom, Dicey e Thunderpick. A sugestão anterior de estudar "casa brasileira contra mercado afiado" estava errada na premissa.
- **O que a fonte tem (lista de 321 casas já baixada em 10/11, sem consulta nova):** `thunderpick.io` e `gamdom` existem; Betpanda e Dicey não aparecem.
- **Mudança:** o coletor passa a pedir Pinnacle (referência), Thunderpick e Gamdom, no lugar de bet365 e `blaze.bet.br`. Mesma cota, mesma regra (R51). As linhas já gravadas (7 jogos com Pinnacle e Blaze) ficam como estão.
- **O que pode estar errado:** ainda não sei se a fonte tem preço de CS2 dessas duas casas para os nossos jogos; a primeira rodada depois do deploy mostra (contagem por casa em `oddspapi_price_points`). Betpanda e Dicey ficam sem cobertura gratuita conhecida.
- **Estudo que isso alimenta (hipótese, não testar antes de n >= 150 jogos com as duas pontas):** a odd da Thunderpick ou da Gamdom, comparada com o preço justo de fechamento da Pinnacle, tem valor esperado > 0 em algum subconjunto definido antes. Leitura única.

## 2026-11-11 (~03h UTC): Claude — bancas fictícias aposentadas (decisão da dona) e achado sobre a Gamdom no OddsPapi

- **Decisão da dona:** tirar a banca fictícia do site e do bot, de forma permanente ("não está agregando em nada"). Concordo: 3 apostas liquidadas em 2 dias, topo do Painel ocupado, e a pergunta que elas respondiam (a regra de valor dá dinheiro?) foi respondida ontem com 1 345 jogos: perde de 9% a 11%.
- **O que saiu:** painel no Painel e na página inicial (`bankrolls-panel.tsx`), a função de servidor (`bankroll.functions.ts`, com o teste de leitura) e o passo `bancas` do job de pesquisa. Nenhuma linha nova é gravada.
- **O que ficou, de propósito:** a tabela `bank_bets` (append-only, sem DELETE para nenhum papel, dentro das cadeias de selo: apagar quebraria a auditoria) e o código das regras como documentação do arquivo. O livro de papel (`value_bets_paper`, CLV) continua. O indicador "Banca virtual" do Bot WinRate é outra coisa (unidades dos palpites) e não mudou.
- **Pedido novo da dona:** no lugar, um bloco com os jogos que a Gamdom oferece e o palpite do bot em cada um, porque é onde ela aposta.
- **Achado que segura esse bloco (2 consultas, 16 de 250 no mês):** no OddsPapi a Gamdom está marcada como INATIVA (`bookmakerIsActive: false`). Em Vitality x Falcons o preço dela (1,40 / 3,00) foi alterado pela última vez em 08/11 15:05 UTC, enquanto Pinnacle e Thunderpick mudaram nas últimas horas. A consulta em lote dos 5 torneios ativos devolveu só 3 jogos com a Gamdom, todos do BLAST; nenhum de CCT, NODWIN, United21 ou European Pro League. Ou seja: a fonte não mostra de forma confiável nem o que a Gamdom oferece nem a odd atual dela.
- **Correção de algo que eu disse:** às ~02h36 informei à dona que "a fonte tem preço de CS2 das duas casas". Para a Thunderpick vale; para a Gamdom o preço existe, mas está parado há mais de 2 dias. Não serve para um bloco "ao vivo" nem para o estudo de valor na Gamdom.
- **Decisão:** não construir o bloco em cima desse dado. Antes, conferir com a dona, olhando a Gamdom, (1) se a odd de um jogo bate com a da fonte e (2) se a Gamdom lista os jogos de torneios menores. O coletor continua pedindo a Gamdom no histórico (mesma consulta, sem custo) só para ver se a fonte volta a atualizar.

## 2026-11-11 (~03h20 UTC): Claude — PRÉ-REGISTRO: busca pesada de informação nova para o ML (pedido da dona)

- **Pedido da dona, em duas mensagens:** uma pesquisa pesada no runner dela, em blocos de ~2 h, com 8 garantias (limite TOTAL de 8 h; 3 h de segurança por bloco; checkpoints; retomada sem repetir; monitoramento de CPU/GPU/RAM/temperatura; preservar as previsões normais do ML; nenhuma troca automática do modelo de produção; relatório final) e 10 requisitos (auditar lacunas de dados; famílias de features de mapa, força dos adversários, elenco, evolução no tempo e contexto; nenhuma informação indisponível antes do jogo; busca adaptativa; validação cronológica em vários períodos com os últimos 15% intocados; comparar com o melhor modelo atual e com o mercado; acerto, Brier, log loss, calibração, ROI, número de apostas e incerteza, com odds que existiam no momento simulado; não escolher por ROI excepcional em poucas apostas; não substituir a produção; relatório com features, ganhos, limitações e próximos investimentos). Prioridade declarada: melhoria comprovada fora da amostra, não quantidade de modelos nem horas. Ela autorizou usar o máximo do notebook.
- **Registrado ANTES de rodar em dados reais.** Código: `ml/cs2ml/features_v3.py`, `ml/cs2ml/search.py`, comando `search`.
- **Dados:** os mesmos do pipeline (resultados de séries, ranking e elenco da Valve, mapas da Liquipedia de 90 dias). Nenhuma fonte nova. As odds NÃO entram em feature nem na busca.
- **Partição:** linhas pontuadas em ordem de tempo; os últimos 15% ficam trancados. Nos 85% restantes, a primeira metade só treina e a segunda é cortada em 8 blocos seguidos (janela crescente, embargo de 24 h).
- **Candidatas:** 18 variantes de Elo (K 16/24/32/40, com e sem margem de vitória, com e sem decaimento anual; uma nota por formato; uma nota mapa a mapa) e 13 grupos de colunas (janelas de forma, forma ponderada, força dos adversários, margem, sequência, atividade, formato, nível, incerteza, confronto direto, mapas v2, profundidade de mapas, elenco da Valve).
- **Busca (adaptativa, só por log loss nos blocos de busca):** base v1; melhor variante de Elo; grupos por seleção para frente; poda; colunas isoladas; hiperparâmetros (grade de C; 150 sorteios do LightGBM, com o mesmo esforço dado à referência v1); combinação. Passo aceito só com ganho >= 0,0003.
- **Teste final, lido UMA vez (parte trancada, 5 blocos em janela crescente, calibrador fora da dobra, escolhas congeladas):** Elo, logreg v1, lgbm v1 (referências, ajustadas com o mesmo esforço), logreg v3, lgbm v3 e a média dos dois v3.
- **Hipótese e regra de decisão:** um candidato v3 "passa" se o log loss for menor que o da MELHOR referência v1 na parte trancada, com o limite superior unilateral corrigido para 3 candidatos (alfa 0,025/3) abaixo de zero (bootstrap pareado, B = 20 000).
- **Secundárias (reportadas, não decidem):** acerto, Brier, calibração (ECE); nos jogos da parte trancada com preço real da Polymarket anterior ao início: diferença de log loss contra o preço do mercado com IC95, ROI líquido das regras "valor >= 3%" e "palpite >= 60%" com IC95 e número de apostas. ROI com menos de 100 apostas é marcado como amostra pequena e nunca justifica escolher modelo.
- **Expectativa honesta:** ganho pequeno sobre o v1 (ordem de 0,002 a 0,008 de log loss) ou nenhum; não espero bater o mercado.
- **O que NÃO faz:** não registra versão, não promove, não muda palpite (R27). Se um candidato passar, a recomendação será criar uma família NOVA em sombra, por decisão da dona.
- **Limites já sabidos:** o conjunto de dados do ML não tem LAN/online nem fase do torneio (contexto competitivo fica só no nível do evento); mapas cobrem só 90 dias e parte dos times; os preços reais cobrem 45 dias; seleção para frente pode se ajustar aos blocos de busca, e é por isso que a parte trancada decide.

## 2026-11-11 (~04h10 UTC): Claude — RESULTADO da busca pesada de informação nova (lida uma vez)

- **Execução:** run 42952231509 no runner da dona; 497 experimentos em 0,67 h (de 8 h), 1 bloco; 29 096 jogos na busca, 5 135 trancados. Relatório: `docs/research/ml-busca-features-2026-11-11.md`.
- **Nos períodos de busca:** logreg 0,62084 -> 0,61652 (Elo mapa a mapa, janelas de forma, força dos adversários, forma ponderada, margem); lgbm 0,61972 -> 0,61609 (Elo K40, força dos adversários, forma ponderada).
- **Na parte trancada (referência lgbm v1, 0,62049):** logreg v3 +0,0007 [-0,0024; +0,0037]; lgbm v3 +0,0010 [-0,0013; +0,0034]; média v3 -0,0005 [-0,0029; +0,0018], limite corrigido +0,0023. **Hipótese rejeitada: nenhum candidato passa.** O ganho da busca não se repetiu fora dela.
- **Confirmado em dados nunca usados:** ML v1 melhor que o Elo (logreg -0,0168, lgbm -0,0179; acerto 64,9% contra 62,9%).
- **Contra o mercado (1 345 jogos com preço real):** mercado 0,57759; todo modelo pior, de +0,027 (lgbm v1) a +0,040 (Elo), com IC95 inteiro acima de zero. ROI da regra de valor de -9% a -15%, todos significativos; palpite >= 60% de -0,2% a +3,3%, nenhum IC exclui zero.
- **Auditoria:** na parte de busca só 3% dos jogos tinham resultado de mapa dos dois times (68% na trancada); elenco da Valve em 34% a 40%; `match_maps` com 0 linhas; LAN conhecido em 1% dos jogos.
- **Decisão:** nenhuma família nova, nada promovido, produção intacta. Próximo investimento recomendado à dona: histórico mapa a mapa de anos e histórico de elencos; parar de ajustar os mesmos dados.
- **O que pode estar errado:** as famílias de mapa não puderam ser testadas de verdade (3% de cobertura no treino); isso é falta de dado, não prova de que mapa não ajuda. A busca usou os processadores de forma ineficiente (carga 70 em 16 núcleos); não afeta o resultado.

## 2026-11-11 (~11h40 UTC): Claude — coleta histórica de mapas da Liquipedia (aprovada pela dona)

- **Pedido:** a dona aprovou ("sim") estender a coleta de mapas até ago/2024, no mesmo ritmo da regra R09.
- **Fontes avaliadas:** Liquipedia (tem placar por mapa e vetos; única que cobre S a C de graça); FACEIT (só ESEA/ECL, 16% dos jogos, times ainda não ligados aos nossos); PandaScore grátis (sem dado por mapa); Cito grátis (500 pedidos por mês, insuficiente); HLTV fora das regras.
- **O que foi feito:** passo `liquipedia_historico` no job de pesquisa (`liquipedia-backfill.server.ts`, migration 0174), fila própria, no máximo 4 pedidos por rodada pelo mesmo portão de 2 s; grava só séries de 2024-08-01 em diante e nunca sobrescreve linha existente; para sozinho. Limite de 200 dias do coletor ao vivo inalterado.
- **Risco avisado à dona:** os termos da Liquipedia dizem que a API MediaWiki "não é suportada" para uso que não seja edição; ritmo lento mantido e bloqueio nunca contornado.
- **Hipótese pré-registrada (passo 2, ainda não rodado):** com cobertura de mapa >= 50% dos jogos do período de busca, as famílias de mapa (`maps_v2`, Elo por mapa) reduzem a log loss do ML v1 (lgbm) na parte trancada em pelo menos 0,0003 com IC95 inteiro abaixo de zero. A parte trancada (15% finais) é lida uma única vez; se não passar, registra-se o resultado negativo e nada muda em produção.
- **O que pode estar errado:** títulos de categoria sem ano são lidos mesmo quando o evento é antigo (custo de pedidos, sem efeito nos dados); torneios que a Liquipedia não classifica em S a C (parte dos D da PandaScore) ficam de fora; a cobertura de 68% vista na parte recente pode não se repetir no passado.

## 2026-11-11 (~12h10 UTC): Claude — PRÉ-REGISTRO do modelo ancorado no mercado (decisão da dona: a odd pode alimentar o bot)

- **Decisão da dona:** "a odd sim tem que alimentar o bot, pode mudar essa regra". R04 atualizada: o preço pré-jogo pode ser entrada de um modelo ancorado no mercado; os modelos atuais seguem sem odds; produção só muda com teste aprovado e nova `policyVersion`.
- **Método (`ml/cs2ml/market.py`, modo `market` no runner da dona, 6 processos):** logit(p) = a·logit(mercado) + Σ b·(logit(modelo) − logit(mercado)), sem intercepto. Previsões dos modelos vêm de walk-forward (6 blocos, embargo de 24 h). Preço = média dos negócios da Polymarket nos 60 min antes do início (>= 3 negócios).
- **Dados:** jogos com preço real de 2026-09-26 a 2026-11-09, em ordem cronológica; 60% iniciais escolhem a regularização por blocos; **40% finais trancados, lidos uma vez**.
- **Candidatos (3):** mercado recalibrado; mercado + lgbm; mercado + todos (elo, logreg, lgbm).
- **Hipótese:** algum candidato tem log loss menor que o mercado na parte trancada, com o limite superior unilateral corrigido (alfa 0,025/3, bootstrap pareado B = 20 000) abaixo de zero.
- **Leitura secundária (não decide):** ROI líquido da regra valor >= 3% na parte trancada, separado em favorito e underdog.
- **Se não passar:** resultado negativo registrado, nada muda; a conclusão passa a ser que os dados atuais não acrescentam ao preço e o investimento vai para informação nova (mapas, jogadores).
- **O que pode estar errado:** só 45 dias de preços e cerca de 500 jogos trancados (poder estatístico baixo: um ganho pequeno real pode não aparecer); só jogos com mercado na Polymarket (os maiores), não os da Gamdom; o preço usado é médio de negócios, não o que a dona conseguiria executar.

## 2026-11-11 (~13h UTC): Claude — PRÉ-REGISTRO da política p8: palpite só com odd da Polymarket; placar sem odd presumida

- **Decisão da dona:** "só pode palpitar em jogo que tem odd na Polymarket"; o Lucro do perfil do bot (+37,7u, 108 V e 61 D) era falso porque contava palpite sem odd como odd 2,00.
- **Antes da mudança (banco, 2026-11-11):** 169 palpites decididos no perfil do bot (108 V, 61 D); com odd real gravada são 48 palpites, 36 decididos (20 V, 16 D, 55,6%), lucro real de −5,3u. Só os níveis oficiais (modelo, ML, consenso, moderado) com odd: 23 decididos (12 V, 11 D), ROI −26,7%.
- **Regra nova (p8):** palpite gravado só com preço verificado da Polymarket para o lado escolhido; sem preço, espera até 1 h antes do início e então grava abstenção (`inputs.marketGate` guarda o lado que os modelos tinham, só para auditoria). Falha de leitura de preço nunca vira abstenção.
- **Exibição:** só aparece como palpite o que está gravado no histórico; previsão não gravada (Elo, ML, ensemble) não é mais mostrada como palpite.
- **Placar:** WinRate e Lucro contam só palpites com odd real, em todos os lugares; nenhuma odd presumida. Linhas antigas sem odd continuam no histórico (não são apagadas) e ficam fora do placar, com a contagem mostrada.
- **Efeito esperado:** muito menos palpites (hoje cerca de 1 em cada 7 tinha odd); placar menor e, por enquanto, negativo.
- **O que pode estar errado:** mercados da Polymarket às vezes abrem perto do início; a espera até T-1h pode perder jogos que ganham mercado depois; "ter odd" depende do vínculo do jogo com o mercado (um vínculo que falha vira abstenção).

## 2026-11-11 (~13h40 UTC): Claude — Arena v3: palpite só com odd e aberto com o jogo ao vivo (decisão da dona)

- **Decisão da dona:** "jogos sem odd não fazem nada na arena" e "quero que seja possível palpitar em jogos ao vivo, que o jogo esteja sempre aberto pra palpitar".
- **Regra nova (migration 0175, aplicada em produção):** palpite da Arena exige odd real da Polymarket lida pelo servidor na hora (sem odd o registro é recusado); a regra "sem odd paga 2,00×" acabou para palpites novos. A partida aceita palpite enquanto estiver agendada ou ao vivo, sem o corte de 5 minutos.
- **Proteção no ao vivo:** odd abaixo de 1,05 é recusada (mercado já trata a série como decidida, por exemplo quando nosso placar está atrasado). Palpite ao vivo é liquidado pela própria partida (mesmos dois times + placar oficial).
- **Conferido em produção:** inserção de teste em jogo ao vivo sem odd, dentro de transação desfeita, foi recusada com `arena_no_odds` (nada gravado).
- **O que pode estar errado:** quem assiste à transmissão pode saber de um round segundos antes do preço; com Coins virtuais e dois membros o risco é aceito. O palpite do bot continua só pré-jogo.

## 2026-11-11 (~12h40 UTC): Claude — RESULTADO do modelo ancorado no mercado (lido uma vez)

- **Execução:** run 43015087739 no runner da dona, 2,5 min. Relatório: `docs/research/ml-mercado-ancorado-2026-11-11.md`.
- **Parte trancada (497 jogos):** mercado 0,60890; mercado recalibrado +0,0063; mercado + lgbm +0,0058 [−0,0049; +0,0169]; mercado + todos +0,0069. Limites corrigidos todos acima de zero. **Hipótese rejeitada: nenhum candidato passa.**
- **ROI valor >= 3%:** mercado + lgbm −0,1% [−8,5%; +8,0%] em 246 apostas; os outros −4,9% e −6,3%. Nenhum positivo com confiança.
- **Decisão:** nada promovido, produção intacta. Os dados atuais não acrescentam ao preço; investimento segue em informação nova.
- **O que pode estar errado:** poder estatístico baixo (497 jogos); a correção aprendida na parte de busca (favorito subavaliado, a = 1,3) não se repetiu na parte trancada, o que pode ser mudança de regime ou ruído.

## 2026-11-11 (~14h30 UTC): Claude — PRÉ-REGISTRO: forma dos jogadores (FACEIT, ESEA Advanced / ECL)

- **Pedido da dona:** preparar e mandar para o notebook a tarefa de estatística de jogador.
- **Mudança de plano registrada:** em vez de baixar demos (pesado e com acesso restrito), a API oficial da FACEIT já entrega a estatística por jogador e por mapa (`/matches/{id}/stats`). Mesmo dado, sem demos.
- **Coleta (`ml/cs2ml/players.py`, modo `players`):** campeonatos do organizador ESEA das temporadas >= 49 com Advanced, ECL ou Challenger no nome; jogos encerrados e estatística de cada um. Lida pelo site (ação `faceit` de `/api/cron/ml`, a chave fica no servidor), 1 pedido por segundo, blocos de 100 min que se encadeiam; arquivo no disco do notebook. Nada vai para o banco.
- **Variáveis (fixadas antes de qualquer resultado):** forma por jogador com média exponencial de meia-vida 15 mapas de (abates − mortes) por round, abates por round e ADR; experiência = log(1 + mapas). Time = média dos jogadores da escalação com >= 5 mapas, exigindo 60% da escalação. Só mapas terminados mais de 24 h antes do jogo. Diferença time 1 − time 2.
- **Vínculo com nossos jogos:** mesmos dois times (chave de nome) e exatamente um jogo FACEIT a até 24 h; ambíguo fica fora.
- **Teste:** logit(p) = a·logit(base) + Σ b·variável, sem intercepto; 70% iniciais escolhem a regularização; **30% finais trancados, lidos uma vez**. Bases: lgbm v1 (principal) e Elo, ambos fora da amostra (walk-forward, 8 blocos).
- **Hipótese:** com a forma dos jogadores, a log loss fica menor que a do lgbm v1 na parte trancada, com limite superior unilateral corrigido (alfa 0,025/2, bootstrap pareado B = 20 000) abaixo de zero.
- **Se não passar:** resultado negativo registrado; nada muda.
- **O que pode estar errado:** cobre só ESEA/ECL (cerca de 16% dos nossos jogos); a escalação usada é a do próprio jogo na FACEIT (definida antes do início, mas não gravada por nós com antecedência); nomes de time diferentes entre FACEIT e PandaScore ficam sem vínculo; a listagem de campeonatos pode ter limite de paginação (será relatado).

## 2026-11-11 (~22h10 UTC): Claude — RESULTADO da forma dos jogadores (FACEIT), lido uma vez

- **Execução:** coleta em 7 blocos no runner da dona (14 833 jogos, 13 865 mapas, 8 497 jogadores); análise no run 43108359362. Relatório: `docs/research/ml-jogadores-faceit-2026-11-11.md`.
- **Vínculo:** 4 864 jogos nossos ligados; 3 795 com forma dos dois times; 1 121 trancados.
- **Hipótese principal (lgbm v1 + jogadores):** −0,0064 [−0,0157; +0,0029], limite corrigido +0,0043. **Rejeitada.**
- **Secundária (Elo + jogadores):** −0,0133 [−0,0231; −0,0033], limite corrigido −0,0020. Passa.
- **Decisão:** nada promovido, produção intacta. A forma dos jogadores tem informação real além do Elo; contra o ML v1 o ganho não se confirmou.
- **Desvios do plano registrados:** a lista do organizador só trazia qualificatórias, então as competições da liga foram descobertas pelo histórico de jogadores (teto de 600); jogos ligados sem 2 000 jogos de histórico anterior ficaram fora do teste (a primeira análise quebrou por janela de treino vazia). Nenhum dos dois foi escolhido olhando o resultado.
- **O que pode estar errado:** o teto de 600 históricos pode ter deixado competições de fora; não há comparação com o mercado nesses jogos.

## 2026-11-11 (~22h40 UTC): Claude — PRÉ-REGISTRO: forma dos jogadores como variável do LightGBM v1

- **Pedido da dona:** treinar o ML com a forma dos jogadores; sem limite de processador nesta tarefa (todos os núcleos, prioridade normal).
- **Método (`ml/cs2ml/players.py`, `train_test`, modo `players-train`):** walk-forward de 8 blocos a partir do primeiro jogo com forma e 2 000 jogos de histórico; em cada bloco, LightGBM v1 e LightGBM v1 + 4 variáveis de forma (+ indicador de forma conhecida) com os MESMOS hiperparâmetros (escolhidos nas variáveis v1 dentro da janela de treino), sem calibrador nos dois, embargo de 24 h, média das duas orientações.
- **Dados:** a coleta já gravada no runner (14 833 jogos FACEIT); jogos sem forma entram no treino com variáveis zeradas e indicador 0.
- **Hipótese:** nos 30% finais dos jogos com forma (o mesmo período já lido uma vez pelo teste anterior, por isso alfa 0,025/2), a log loss com jogadores é menor que a do LightGBM v1, com limite superior unilateral (bootstrap pareado B = 20 000) abaixo de zero.
- **Leitura secundária:** todos os jogos fora da amostra com forma.
- **Se não passar:** resultado negativo registrado; a frente de jogadores fica parada até haver mais jogos.
- **O que pode estar errado:** o período final já foi olhado no teste de empilhamento (resultado favorável ali pode ter motivado este teste); só ESEA/ECL; sem comparação com o mercado.

## 2026-11-11 (~22h35 UTC): Claude — RESULTADO: forma dos jogadores como variável do LightGBM v1

- **Execução:** run 43110080341, 8 processos, 30 s. Detalhe em `docs/research/ml-jogadores-faceit-2026-11-11.md`.
- **Parte trancada (953 jogos):** −0,0090 [−0,0190; +0,0012], limite corrigido +0,0027. **Hipótese rejeitada no critério pré-registrado.**
- **Secundária (3 174 jogos fora da amostra):** −0,0087 [−0,0138; −0,0035], limite corrigido −0,0027; acerto 61,7% -> 63,3%.
- **Decisão:** nada promovido, produção intacta. Não reler este período outra vez: o próximo passo honesto é prospectivo (gravar a previsão com jogadores como modelo em teste e medir em jogos novos), decisão da dona.
- **O que pode estar errado:** a leitura secundária não era o critério de decisão; usá-la para promover seria escolher o teste depois de ver o resultado.

## 2026-11-11 (~23h UTC): Claude — PRÉ-REGISTRO do teste prospectivo: LightGBM v1 + forma dos jogadores "em teste"

- **Pedido da dona:** seguir até conseguir confirmar (ou derrubar) o ganho da forma dos jogadores.
- **O que roda:** a cada previsão do ML no runner da dona, `players-live` atualiza os jogos da temporada atual da FACEIT e grava, para cada jogo futuro (26 h) cujos dois times têm forma conhecida, DUAS linhas em `shadow_forecasts`: `lgbm-players-v1` e `lgbm-players-v1/base` (mesmos dados, mesmos hiperparâmetros, mesma hora; só muda a presença das 4 variáveis de forma). Nomes fixos, fora do registro de versões, da regra de promoção e do palpite do ML.
- **Diferença para o teste retrospectivo:** antes do jogo não sabemos a escalação; usa-se a última escalação conhecida do time na FACEIT (até 45 dias).
- **Critério (uma única leitura):** quando houver 300 jogos liquidados com as duas linhas, comparar a log loss pareada; passa se a média for menor que zero e o limite superior unilateral (alfa 0,025, bootstrap B = 20 000) ficar abaixo de zero. Nenhuma leitura intermediária decide.
- **Se passar:** proponho à dona registrar a família nova no ML (decisão dela). **Se não passar:** encerra-se a frente de jogadores.
- **O que pode estar errado:** só ESEA/ECL; 300 jogos podem levar semanas; competições de uma temporada nova (S60) não são descobertas sozinhas e exigem nova semente; a forma depende de o notebook estar ligado.

## 2026-11-11 (~00h UTC de 12/11): Claude — PRÉ-REGISTRO do teste de mapas com o histórico completo

- **Situação da coleta histórica (Liquipedia):** 1 736 páginas lidas, 48 560 mapas desde 2024-08-01; categorias S, A e B concluídas, C em andamento (fila 171). Muito mais rápida que a estimativa de 3 a 7 dias.
- **Hipótese (a do passo 2 registrado em 11/11, agora com o método fechado):** com o histórico de mapas completo, a família com variáveis de mapa e elenco (`lgbm_v2`) tem log loss menor que a mesma família sem elas (`lgbm`) nos mesmos jogos fora da amostra do walk-forward (10 blocos, 60 tentativas, embargo de 24 h), com limite superior unilateral corrigido (alfa 0,025/2, pois `logreg_v2` contra `logreg` é lido junto; bootstrap pareado B = 20 000) abaixo de zero.
- **Dados:** `/api/cron/ml` ação `dataset` com `maps:"history"` (mapas desde 2024-08-01, só no modo `walkforward`); os jobs diários seguem com 200 dias.
- **Quando roda:** depois que a coleta responder "concluído"; uma leitura.
- **Se não passar:** resultado negativo registrado; mapas ficam só como exibição.
- **O que pode estar errado:** as variáveis de mapa da v2 usam janela de 90 dias e também trazem a mudança de elenco da Valve, então um ganho não é só de mapas; vetos seguem zerados (falha antiga do leitor); times sem página na Liquipedia ficam sem cobertura.


## 2026-11-12 (09:30 UTC): Claude — RESULTADO do teste de mapas com o histórico (pré-registro de 11/11)

- **Desvio do pré-registro:** a dona pediu para rodar já ("pra que agendamento"); a coleta não tinha respondido "concluído" (S, A, B fechadas; C lida até out/2024, fila 184). Rodou com 81 255 mapas desde 2024-08-01. Como a leitura única foi gasta antes da coleta fechar, uma nova rodada com a coleta concluída é só conferência, não segunda chance.
- **Execução:** run 43191162980 (runner da dona, 281 s), 17 018 partidas fora da amostra, 10 blocos, 60 tentativas.
- **Resultado (log loss, pareado, limite superior unilateral corrigido alfa 0,025/2):** `lgbm_v2` vs `lgbm` −0,001122 [IC95 −0,001898; −0,000354], limite −0,000242: **PASSA**. `logreg_v2` vs `logreg` −0,000752 [−0,001134; −0,000362], limite −0,000309: **PASSA**.
- **Tamanho do ganho:** real, mas pequeno (0,6193 → 0,6182). Nos 1 240 jogos com preço da Polymarket: mercado 0,5789; `lgbm_v2` 0,6034 (`lgbm` 0,6044). A distância para o mercado continua ~0,025; valor >= 3% segue com ROI líquido negativo em todas as famílias (não passa).
- **Decisão:** nenhuma troca automática (R27). Variáveis de mapa/elenco ficam confirmadas como melhoria da família v2; promoção segue os checkpoints prospectivos e a decisão da dona.
- **Limites:** o ganho da v2 mistura mapas e mudança de elenco; vetos seguem zerados; categoria C anterior a out/2024 ainda incompleta.
- Relatório: `docs/research/ml-mapas-historico-2026-11-12.md`.

## 2026-11-12 (~12h UTC): Claude — todos os workflows no runner da dona (dona: "quero tudo verdinho")
- **Achado:** CI, sync PandaScore, notas de versão e verificação FACEIT falhavam em 2-3 s em `ubuntu-latest` (sem máquina, mesmo sintoma de 09/11: minutos gratuitos do mês gastos). O ML e a âncora já rodavam no runner da dona pela variável `ACTIONS_RUNNER`.
- **Código conferido antes:** testes ML 46/46, `tsc` sem erro, vitest 1 850/1 850 (277 arquivos), build ok.
- **Mudança:** `runs-on` de `ci`, `cs2-sync`, `updates-feed`, `cs2-faceit-auto-verify`, `cs2-roster-backfill`, `cs2-ai-agents` lê `vars.ACTIONS_RUNNER` (padrão `ubuntu-latest`, então voltam ao GitHub se a variável for apagada). FACEIT e elencos perderam o gatilho de push (o agendador gerenciado já roda os dois; regra de não ter push trigger).
- **Limite:** com o notebook desligado os jobs ficam na fila; o GitHub cancela fila com mais de 24 h.

## 2026-11-12 (17:51 UTC): Claude — CONFERÊNCIA do teste de mapas com a coleta concluída (não é segunda chance)
- Coleta Liquipedia concluída (S/A/B/C, fila 0): 90 938 mapas. Run 43272299871, 16 745 partidas fora da amostra.
- `logreg_v2` vs `logreg` −0,000762 [−0,001158; −0,000374], limite −0,000312: passa (igual à leitura).
- `lgbm_v2` vs `lgbm` −0,000825 [−0,001714; +0,000049], limite +0,000189: **não passa** na conferência (passou na leitura das 09:30).
- Leitura honesta: o ganho de mapas existe para a regressão logística e é frágil para o LightGBM; em ambos é pequeno (< 0,001 de log loss). A leitura oficial continua a das 09:30; esta conferência reduz a confiança nela.
- O conjunto com preço da Polymarket mudou de 1 240 para 934 jogos entre as duas rodadas (mudança no dataset, ainda sem explicação); os ROIs de "palpite >= 60%" (agora +5% a +8%, antes +2% a +3%) variam demais entre rodadas para serem levados a sério, e 5 famílias × 2 regras é comparação múltipla. Mercado segue melhor que todos (0,5756 contra 0,5969 do melhor).

## 2026-11-12 (~18h20 UTC): Claude — rodada Desempenho
- Site: TTFB mediano de `/` 0,48 s (p90 1,75 s, 7 amostras, frio da borda). Jobs das últimas 24 h: nenhum erro, p90 máximo 41 s (`ml_dataset`).
- Achado medido: leitura `data_sync_logs WHERE status=$1 ORDER BY started_at` (17 028 chamadas, média 66,7 ms) usa plano genérico que ignora os índices parciais de `running`: 9,2 ms lendo 11 262 linhas para devolver 0 (forçando plano genérico); com o valor fixo, 0,1 ms. Migração 0176 cria `(status, started_at)`. A aplicar em produção depois do merge (decisão da dona); medir de novo com o mesmo `EXECUTE` em plano genérico.

## 2026-11-13 (~02h40 UTC): Claude — PRÉ-REGISTRO: horário de entrada e preço (dona: CLV negativo até nos favoritos)
- **Pergunta:** entrar mais cedo dá preço melhor que o de fechamento? Uma leitura.
- **Dados:** jogos terminados com previsão liquidada de `elo-series-v1/k24` (lado escolhido = o do Elo, para ter n) e ticks da Polymarket; preço de compra = ask do lado no último tick até o horário H antes do início; fechamento = último ask antes do início. CLV(H) = ask_fechamento / ask_H − 1.
- **Horários:** 24 h, 12 h, 6 h, 3 h, 1 h. Corte: só jogos com tick nos 6 horários e no fechamento.
- **Passa se:** algum horário tiver CLV médio com IC95 (bootstrap pareado, B = 20 000, Bonferroni 5) inteiro acima do CLV de 1 h. Se passar, proposta à dona de nova `policyVersion` registrada antes; nada muda sozinho.
- **O que pode estar errado:** ask pode estar parado em mercado sem liquidez (spread largo); o lado do Elo não é o lado do bot.

## 2026-11-13 (~02h50 UTC): Claude — RESULTADO do estudo de horário de entrada (pré-registro de 02h40)
- n = 49 jogos com ticks nos 6 horários (lado do Elo). CLV médio por horário de entrada: 1 h +1,1%; 3 h +1,3%; 6 h +0,1%; 12 h −0,5%; 24 h −6,5%.
- Contra 1 h (IC99 Bonferroni): 3 h +0,1% [−1,5; +1,7]; 6 h −1,0% [−4,2; +1,5]; 12 h −1,7% [−5,4; +1,7]; 24 h −7,7% [−12,9; −2,6]. **Não passa:** entrar mais cedo não melhora; 24 h é pior (ask parado em mercado sem liquidez).
- Pista (não pré-registrada, só para investigar): o CLV de 1 h do lado do Elo é positivo (+1,1%), mas o CLV gravado dos palpites oficiais é −4,1% (n = 27). A diferença pode estar na odd gravada (qual cotação entra em `reference_odds`) ou na escolha do lado; a conferir antes de qualquer mudança.
- **Conferência da pista (mesma noite):** os 28 palpites oficiais liquidados com odd foram gravados em média **17,9 h antes do início**; do momento da gravação até o fechamento o preço do lado escolhido andou −7,6% contra o palpite; CLV gravado −4,6%. Bate com o estudo acima (entrar com 12-24 h de antecedência é o pior horário). Proposta à dona: política p9 que grava o palpite só na janela T-3 h a T-1 h (pré-registrar antes; nada muda sem aprovação).

## 2026-11-13 (~03h UTC): Claude — política p9 (dona: "3 horas então")
- **Mudança:** o palpite só é gravado a partir de T-3 h (`OPINION_RECORD_WINDOW_MS`, era T-24 h). Mesmos modelos, limites, portões e `marketGate`. `policyVersion` = `p9-2026-11-13`.
- **Pré-registro da avaliação:** com >= 100 palpites p9 liquidados com odd real, comparar o CLV médio (odd gravada × último ask antes do início − 1) da p9 contra os 28 da p8 (−4,6%); a p9 se mantém se o CLV médio for >= 0 com IC95 por bootstrap; se ficar abaixo de zero com IC95 inteiro negativo, voltar a discutir com a dona. Uma leitura.
- **Efeito visível:** o card só mostra palpite nas últimas 3 h; antes disso fica sem palpite (como hoje para jogos fora das 24 h).

## 2026-11-13 (~12h50 UTC): Claude — tela só com palpites com odd (dona: "quero que mostre só apostas com ODD")
- Painel: o WinRate, os últimos 10 e os últimos resultados já contavam só `reference_odds` > 1 (31 V · 21 D, conferido no banco). Os "Palpites em destaque" ainda mostravam palpite sem odd: agora só entram com odd real do lado escolhido.
- Bot WinRate (`/bot-winrate`, livro `bot_picks`): estatística, formato e histórico contam só `odds_decimal` > 1 (`pricedBotStats`, cache `bot-winrate:v2`). Hoje nenhum registro desse livro tem odd (104 picks, todos sem odd), então a aba mostra vazio de forma honesta.

## 2026-11-13 (~23h UTC): Claude — auditoria do bot, grupo 1 (integridade) — correções e PRÉ-REGISTRO p10
- Pedido da dona com a auditoria `AUDITORIA_BOT_2026-11-13.md` (arquivo não veio para o repositório; trabalhado a partir dos achados citados no pedido). Main conferida: `5af95b0`, achados ainda presentes.
- **A1 (placar ao vivo):** `refreshPandascoreLiveMatches` passa a alinhar o placar pelo id PandaScore dos times de cada slot (`live-align.ts`): ordem inversa é desinvertida; adversário trocado, identidade ausente com placar, formato mudado e placar pela metade são rejeitados; o UPDATE é condicionado a times/formato inalterados (corrida com o full sync). Rejeições vão para o log (`integrityRejected`, `rejectedByReason`). Nunca escreve `winner_team_id`. Regressões com a função real (6 casos falham no código antigo). Incidente histórico: não verificável sem nova leitura do provedor por partida; nenhum resultado liquidado foi alterado.
- **A2 (snapshot ML):** o runner envia `snapshot` (times, formato, horário, momento do cálculo) com cada previsão (`predict` e `players-live`); o servidor só grava para essa identidade, orienta só a troca dos mesmos times (guarda o snapshot original em `inputs`) e rejeita troca de adversário, formato, horário fora de ±6 h, início passado e cutoff tardio (`ml-snapshot.ts`), com motivos no retorno; o hash inclui o snapshot. O trigger `guard_shadow_forecast` já rejeita, no INSERT, slots/formato/horário diferentes da partida: testado localmente (PGlite) inclusive a corrida SELECT→INSERT (245/0).
- **A5 (leitura elegível):** ML, ensemble e campeão só usam previsão não anulada, do mesmo formato, horário igual ou dentro da regra ±6 h vigente, gravada antes do próprio início e depois do cutoff; para decisão nova (jogo ainda futuro) também precisa estar pendente; leitura histórica aceita liquidada (`forecast-eligibility.ts`). O palpite oficial congelado é lido do ledger, nunca daqui.
- **A8:** jogo `postponed` com reagendamento CONFIRMADO (mesma regra `scheduleState` "rescheduled" do Painel) passa a receber Elo publicado (`modelStatus`); adiamento sem confirmação continua fora.
- **PRÉ-REGISTRO p10 (antes de qualquer resultado):** com a janela p9 (T-3 h) a abstenção congelava na hora mesmo sem a previsão ML da revisão exibida, sem ensemble ou sem Elo gravado (13/11: 6 de 31 abstenções p9 sem previsão ML no momento; ex.: dois jogos das 18:00 UTC congelados às 16:07, primeira previsão ML às 17:23). Regra nova: abstenção com entrada ausente espera até T-1 h e grava `inputs.unavailable`; abstenção com todas as entradas grava na hora. Palpites, limites, portões e `marketGate` iguais; nenhuma opinião gravada é reaberta. **Avaliação:** com 100 jogos p10, contar quantas abstenções por indisponibilidade viraram palpite até T-1 h e comparar o acerto/CLV desses palpites com os demais p9/p10 (descritivo; não muda o critério de CLV da p9). Impacto esperado: poucos palpites a mais (só os jogos novos ou atrasados no ML).

## 2026-11-13 (~23h50 UTC): Claude — auditoria do bot, grupo 2 (matemática, versões novas; nada trocado no lugar)
- **A3 ensemble:** `ensemble-v2/sym-elo-glicko-ctx` (logit antissimétrico sem intercepto; tier e BO1 só multiplicam os logits; treino nas duas orientações). Testado na previsão FINAL: P(A,B)+P(B,A)=1 em BO1/3/5 e tier S/C, invariante a renomear ids, 50% para times desconhecidos. O v1 continua gravado e é o que o agreement gate e o fallback usam. **Alcance:** só sombra; promoção segue a regra (decisão da dona).
- **A4 calibrador ML:** inclinação simétrica sem intercepto (c(1-p)=1-c(p)), mantida só se baixar o log loss dos pontos fora da amostra contra a identidade. Payload final do `predict` testado com os slots trocados (soma 1). `PIPELINE_REV` = `r4-2026-11-13`. **Alcance:** pick ML e famílias. Consequência: versões r3 param de prever até o próximo `train` registrar versões r4 (até ~24 h sem previsão ML nova) e a contagem por família (checkpoints 150/300/450, R27) recomeça na r4.
- **A6 benchmark Elo:** `champion_elo` (Python) é gêmeo exato do campeão `elo-series-v1/k24` (expectativa por série, K24, embargo 24 h), com fixture de paridade compartilhada TS/Python (`ml/tests/data/elo_parity.json`, 1e-12). O walk-forward passa a comparar com ele; a variável `elo_p` (convertida por mapa: 55,1644% contra 53,4484% oficial após uma BO3 2-0) continua só como variável. **Alcance:** estudo (relatórios walk-forward/ROI); os números "vs Elo" anteriores usavam a referência errada.
- **A7 fila do V6:** inserção só entre os resultados ainda não aplicados e, no modo prospectivo, cada resultado aplicado uma vez por ordem de disponibilidade (repro BO5 A3-0B + BO1 A0-1B: 83,7837% antes, 64,7627% agora). Nova sombra `v6q2-tier-fast-2026-11-13/k16-t50-b1.5-dur`; o V6 registrado e o consenso (que escolhe tier de pick) mantêm o comportamento pré-registrado. **Alcance:** sombra; trocar o consenso exige nova política.

## 2026-11-14 (~00h UTC): Claude — auditoria do bot, grupo 3 (explicação verificável) e linha de base
- **Explicação do palpite:** `explainPick` deixa de mandar a reanálise atual a um LLM pago (gateway da Lovable) e passa a montar um relatório determinístico (`engine/pick-report.ts`) a partir da opinião OFICIAL gravada, a mesma linha que a tela mostra como palpite congelado: time, probabilidade exata, base/modelo/versão/política, odd de referência e fonte/horário, sinais de cada família de modelo (uma por família), a favor/contra, contexto marcado como "não entrou no cálculo", lacunas e motivo de abstenção (sem odd, entrada indisponível p10, abaixo do limite). Jogo ao vivo/encerrado explica o registro, nunca uma reanálise. Nenhum LLM; um futuro LLM só redigiria estes fatos, com autorização, orçamento, cache e este texto como reserva.
- **Linha de base congelada:** `docs/research/linha-de-base-2026-11-13.md` (sombra × campeão × mercado, livro oficial, critérios pré-registrados dos challengers novos, conferência operacional). Nenhum modelo vence o Elo com IC95 inteiro abaixo de zero; todos perdem para o mercado; o campeão continua.
- Achado lateral: a consulta "modelo vs mercado" do relatório diário usava `greatest(NULL, 0.001)` (vira 0,001 quando não há snapshot) e não orientava o time 1 do mercado; a linha de base usa a versão corrigida. Ajustar o prompt da rotina diária junto com o merge.

## 2026-11-14 (~01h UTC): Claude — incidente tier S (Z0–Z5): reagendado confirmado, falha de odds, ledger × dossiê, estado de publicação
- **Causa (Z0):** os jogos tier S chegam `postponed` com horário anunciado até o live; Elo, sombras, ML e o gatilho só aceitavam `upcoming`. Desde 11/11: 10/10 jogos tier S sem nenhuma previsão de resultado, 10/10 gravados como abstenção, 10/10 com ticks da Polymarket. Relatório e funil: `docs/research/incidente-tier-s-2026-11-14.md`.
- **Correção de implementação, não de política:** a política continua `p10-2026-11-13`; faixas, acordo, amostra, embargo e liquidez iguais. Regra única `confirmedReschedule` (adiado + horário + revisão ≤ 30 min) para todos os modelos; migração 0177 espelha no gatilho e precisa ser aplicada ANTES do deploy (aprovação da dona). Para separar os resultados depois: `fixture_schedule_changes` (old_status `postponed` → `live`).
- **Z1:** falha de leitura do CLOB/Gamma nunca vira abstenção "sem odd" (estado de aquisição por jogo, sem cache de falha, 1 nova tentativa, espera contada). **Z2:** dossiê antigo não apaga o palpite do ledger (`withLedgerPick`). **Z3:** estado de publicação compartilhado (`publication-state.ts`). **Z4:** cinco eixos separados; "Modelo validado" só com aprovação avaliada; sem lado = "Sem nível de evidência".
- Ferramenta Workflow bloqueada pelo classificador; trabalho feito em linha (regra de economia de tokens). Job de ML 43527300466 na fila porque o runner está desligado desde ~22:09 UTC: basta ligar o `runner`.

## 2026-11-14 (~07h UTC): Claude — incidente tier S: implantação, ML r4 retreinado e revisão adversarial
- **Implantação (aprovação da dona, 04h10 UTC):** merge #210 → #209 → #208 (main 06e3f58, árvore idêntica ao código testado), migrações 0176 e 0177 aplicadas às 04:13 UTC e conferidas, deploy às 04:13. Às 04:15:12 os dois tier S receberam as primeiras sombras (campeão, V5); Elo às 04:22; ensemble, V6, V7, mapas e glicko às 04:17.
- **ML apagado pela r4:** o grupo 2 (A4) trocou `PIPELINE_REV` r3 → r4; por regra as versões r3 param de prever até um treino registrar versões r4, e o agendamento diário de treino do GitHub falha com frequência. Treino disparado às 05:33 (runner próprio, custo zero): 4 versões r4 registradas às 05:35:43 e 33 previsões às 05:36. Pendência: o backup do app só dispara `predict`; uma troca de revisão precisa de um treino logo depois do deploy.
- **Spirit × MOUZ (461ad654):** abstenção p10 decidida às 05:36:09 com todos os insumos (Elo 54,1 %, ensemble 57,6 %, ML 51 %, todos para MOUZ; limites 58/65/60), 0,2 s depois da primeira previsão r4. Sem palpite, pela regra.
- **Revisão adversarial do Z0–Z4:** 27 apontamentos de 5 revisores (com repetições), 13 problemas distintos confirmados por verificação cética (2 na leitura de odds: nova tentativa após timeout e falha de aliases como "sem mercado"; os demais de exibição/log). Corrigidos no PR seguinte; nada muda lado, nível, gate ou limiar.
## 2026-11-14 (~09h UTC): Claude — incidente tier S: segunda rodada da revisão (PR #212)
- **FURIA × Team Falcons (edec681f):** abstenção p10 decidida às 07:33:08 com todos os insumos (Elo campeão 55,9 % FURIA, ensemble 57,5 % FURIA, ML r4 abaixo de 60 % nas quatro famílias, máx. 59,7 % Falcons na logreg; limites 58/65/60). Sem palpite pela regra.
- **Revisão adversarial das próprias correções (27 agentes, 2 verificadores por apontamento):** 10 confirmados (7 problemas distintos), 2 rejeitados. Corrigidos com teste que falha no código anterior: (1) "Por que esta equipe pode vencer?" negava vantagem logo abaixo de um palpite ML/ensemble registrado (a lista só tem o caso do lado Elo): agora nomeia o modelo do palpite e fala só do Elo; (2) histórico curto: os textos diziam "não é falta de dados" / "a forma não separa": agora "histórico curto" (mesmo corte do `assessPregame`); (3) pós-jogo e título da abstenção com modelo indisponível deixam de afirmar "não é falta de dados" (Elo ausente pode ser histórico curto); (4) cobertura shadow do admin: atraso de rotina depois do T-24h virava "sem registro" e alarme de 30 min permanente: usa a mesma regra da liquidação (deriva ≤ 6 h gravada antes dos dois inícios, mesmos dois times em qualquer slot) e a consulta foi para `shadow-coverage.server.ts` com teste de filtros; (5) payload inválido lento do `/books` deixa de ser repetido; (6) `shadowStepOutput` virou módulo puro e os testes dos jobs exercitam a ligação real (o mock antigo fazia os 6 passos shadow darem erro com o teste verde). Só exibição, log e alarme: nada muda lado, nível, gate, limiar ou ledger.
## 2026-11-14 (~10h UTC): Claude — incidente tier S: terceira rodada da revisão (PR de seguimento do #212)
- **Publicação do #212:** deploy às 09:00 UTC; o job de pesquisa das 09:02 rodou no código novo com os 6 passos shadow gravando (8, 4, 3, 1, 3, 12), sem recusa nem erro.
- **Revisão adversarial compacta do commit 6b71199 (9 agentes, verificação cética):** 3 confirmados, 3 rejeitados (não regressões), 7 menores sem verificação. Corrigidos os 3 e os 7, cada teste novo checado por mutação (13 de 13 mortas): (1) Elo registrado ≥ 60 % barrado só pela amostra (R15) ou pelo ranking aparecia como "o Elo não deu vantagem suficiente" e "tendência fraca": o assessment ganha `eloBlock` (só exibição) e o resumo/a lista dizem a causa; (2) palpite Elo registrado antes de o filtro de concordância tirar o lado: teste para o texto "Palpite registrado antes do jogo"; (3) teste do job de pesquisa passava como `partial` por um erro do mock (`.is()` ausente): agora nenhum passo falha sozinho, e um caso sem recusas termina `success`; (4) filtro de concordância com o ensemble no MESMO lado abaixo de 55 % deixa de ser chamado de "discordam"; (5) Elo encontrado mas recusado pela checagem pré-jogo deixa de ler "sem previsão Elo registrada" (`modelGap` no dossiê); (6) textos sem Elo falam só do Elo ("o Elo não avaliou a vantagem"); (7) eixo da escolha: "histórico curto" no lugar de "não é falta de fontes" abaixo de 5 séries; (8) cobertura do admin: testes da leitura em lotes, da ordem e do corte de 300; (9) cortes 3/5 fixados por teste; (10) teste do `shadow_registro` independente da ordem. Só exibição e testes: nada muda lado, nível, gate, limiar, política ou ledger.
## 2026-11-14 (~11h UTC): Claude — reauditoria grupo 3 (privacidade, operação, ferramentas) e operação do ML (dona: "faz tudo, 0 pendências")
- **F08 cache por conta:** o cache salvo no navegador grava a conta dona (`7x-query-cache-v3`) e só volta para ela; troca de conta sem SIGNED_OUT, login em outra aba ou sessão trocada esvazia o cache em memória antes de renderizar (`noteCacheOwner`). Prova: no código antigo o cache de A era restaurado para B. RLS nunca foi violada.
- **F09 ciclos:** `model_agents` com ciclo incompleto (orçamento acabou ou etapa morreu) roda de novo na próxima chamada do agendador gerenciado, no máximo 5 vezes seguidas; produção: em 11/11 15:53 e 13/11 03:31 um ciclo morreu na 1ª etapa e o resto esperou 4–5 h.
- **F10 MCP:** `list_matches` resolve a equipe e filtra no banco antes do limite, com paginação (`offset`) e aviso de corte; antes, equipe só depois da linha 500 sumia.
- **F11 FACEIT:** 89 verificações presas em `verification_failed` (todas `faceit_http_429`), sem ninguém para refazer (o webhook responde 202, a FACEIT não reenvia). O job FACEIT horário refaz até 5 por vez, espera 10 min → 24 h, teto de 6, reserva morta volta à fila, nada sem chave (migração 0178, aditiva).
- **F12 Cito:** tentativas inválidas contam por IP e são recusadas antes de ler o corpo; a cota de 600/min só é cobrada depois da assinatura válida (650 assinaturas forjadas deixavam a entrega real com 429).
- **F13/F15:** o CI (job único, sem gatilho novo) roda os 4 harnesses SQL dos guards em PGlite fixado fora do repositório (324 casos, ~10 s); `bun audit fix`: vite 8.1.6 e esbuild do tsx 0.27.2 (6 de 8 alertas); os 2 restantes (esbuild 0.18 do drizzle-kit, minimatch 10 do typescript-eslint) são só de ferramentas locais e dependem de upstream; nenhum chega ao Worker.
- **Operação:** o backup do ML dispara `train` quando a `PIPELINE_REV` atual não tem versão registrada (1 vez a cada 6 h; a rev em TS é presa ao Python por teste); o adiamento do reconciliador final nos modos pesados é passagem ao job ao vivo (45 casos em 3 dias, todos atendidos em ≤ 300 s) e deixa de marcar `partial`; a rotina do relatório diário tem regra fixa do "modelo vs mercado" (sem 0,001 no lugar de ausente, time 1 orientado).
- Nada muda lado, nível, gate, limiar, política (p10) ou ledger.
## 2026-11-14 (~12h UTC): Claude — reauditoria, restos dos grupos 1 e 2 e item 18 (ML) — PRÉ-REGISTRO r5
- **F02 (servidor):** o corte de dados (`data_cutoff_at`) só era comparado com o início do jogo; agora uma previsão de ML com corte dentro do embargo de 24 h (relativo ao cálculo e ao relógio do servidor) é recusada (`cutoff_inside_embargo`, R42); cada previsão gravada guarda o run de onde veio (`inputs.run`: digest dos dados, código, id do run) e o digest entra no `feature_hash`.
- **Item 18 (point-in-time):** mapas e edições do VRS chegam ao runner com `known_at` (= `fetched_at`); a previsão de um jogo futuro usa só o que já tinha sido buscado no momento da gravação (em produção não muda nada: tudo no banco já é conhecido; vale para replays). As linhas de treino continuam com a data efetiva, por decisão da dona no backfill de mapas. Threads: o CLI limita BLAS/OpenMP a 1 por processo antes do numpy, o walk-forward usa núcleos ÷ 2 processos (LightGBM 2 threads cada; `CS2ML_THREADS`/`WF_WORKERS` sobrescrevem) e o relatório de treino grava versões das bibliotecas, sementes e threads (`repro`).
- **F05:** o calibrador fora da amostra treinava cada bloco com as linhas até a véspera do bloco (horas antes), mais informado que qualquer previsão real (que tem 24 h de embargo). Agora cada bloco usa só linhas iniciadas ≥ 24 h antes do 1º jogo do bloco. Os calibradores comparados continuam simétricos (identidade × inclinação sem intercepto, escolha nos pontos fora da amostra).
- **PRÉ-REGISTRO (antes de qualquer resultado): `PIPELINE_REV` r4 → `r5-2026-11-14`.** Motivo: F05 muda a calibração. Consequências: versões r4 param de prever até o treino registrar versões r5 (o backup do app dispara o treino sozinho, regra nova de 14/11); a contagem por família (checkpoints 150/300/450, R27) recomeça na r5; política de palpite, limiares e família exibida (`lgbm_v2`) iguais. Avaliação: no checkpoint 150 da r5, comparar o log loss e o ECE da família contra o r4 nos mesmos jogos quando houver pares (descritivo; a promoção segue a regra de sempre).
- **F03 / F06 / item 16 (testes):** ensemble-v2 independe da ordem do histórico, fica finito/abaixo da certeza e complementar num gap extremo e ordena por força; V6q2 aplica empates uma vez em ordem fixa e alvo só de previsão nunca move rating; o relatório do palpite tem um sinal por família (versões correlacionadas não contam como provas separadas).
- **R09 (texto curto corrigido):** mapas dos últimos 200 dias alimentam as features de mapa das famílias ML v2 e as sombras de mapa (decisão da dona, p5/p7); o backfill antigo é só pesquisa; elenco e veto por frequência seguem só exibição.
## 2026-11-14 (~12h UTC): Claude — reauditoria grupo 4: dados gratuitos (item 19) e hipótese Contextual/Critical/Final (item 20)
- **Item 19, medição (só SELECT):** a matriz de cobertura congelada de cada jogo analisado (`pregame_analyses`, 864 desde 03/11) vira um painel de admin por semana × tier, com alerta de queda ≥ 20 pontos (`engine/data-coverage.ts`, `getDataCoverageReport`; lido só ao clicar, sem chamar provedor). Últimos 7 dias × antes: mapas S 0 % → 64 %, C 0 % → 46 %; elenco S 11 % → 79 %; jogadores 0 % em todos os tiers (FACEIT sem credencial, pendência da dona); ranking C 22 % → 56 %. O fator "Previsão" mudou de significado em 14/11 (Z4: antes media aprovação no holdout, por isso o tier S aparecia com 14–22 %): semanas anteriores não são comparáveis nesse fator.
- **Item 19, achados:** `liquipedia_map_vetoes` tem 0 linhas embora o backfill tenha lido 936 páginas (91 281 mapas) e o parser leia `mapveto` (teste): os coletores passam a contar os modelos de veto no texto lido (sem pedido extra), para separar "a fonte não tem" de "o parser não lê" já na próxima coleta diária. Cito: só 3 dos 72 jogos das próximas 48 h vinculados (o coletor gratuito de veto fica ocioso); limitado pelo plano grátis (um link diário), sem gasto novo.
- **Item 20 (sombra, pesquisa):** `ml/cs2ml/contextual.py` — base congelada do Elo campeão + contexto (forma, carga, descanso, ranking, mapas) + crítico simétrico (amostra fina e troca de elenco encolhem a base; assimetria de elenco) → correção logística L2 sem intercepto, antissimétrica, limitada a ±1 logit. Pré-registro em `docs/research/contextual-critic-preregistro.md` ANTES de rodar: ablação base/contexto/crítico/ambos, 60/20/20 com purga de 24 h, λ na validação, teste lido uma vez, passa só com limite unilateral corrigido do Δ log loss < 0 (α 0,025/3) e ECE sem piorar > 0,01. Modo `contextual` do `cs2-ml.yml` (só disparo manual, runner próprio). Nunca palpite, gate ou voto.
## 2026-11-14 (~12h30 UTC): Claude — ondas B e C no ar, relatório diário e resultado do estudo contextual (item 20)
- **Implantação:** main 6c9b56c publicada (deploy e398d720; bundle `index-BRJsICf2` → `index-BdV_N_GF`). Onda B confirmada no servidor: previsões de ML das 11:47 trazem `inputs.run` (run 43591387265, código 23eab630b51b, digest dos dados). A r5 já tem 4 versões: o treino agendado das 11:43 registrou a r5 às 11:46, por isso o backup do app responde "fresh" (sem treino extra, regra de 6 h). O job FACEIT das 12:11 cedeu a vez ao dataset do estudo (fila única, R31); o reteste dos 89 recibos roda na próxima vez que o job pegar a fila.
- **Relatório diário (só SELECT):** 13/11 9–6 (60 %); acumulado 115–62. Só com odd real: n = 56, ROI −15,3 % (IC95 −34 % a +3 %), CLV −2,2 % (IC95 −6,3 % a +1,8 %). Contra o mercado 0–7 (pelas odds, 0/7 aconteceria ~5,6 % das vezes: não separável de sorte); todos os modelos perdem do fechamento da Polymarket (Δ log loss ≥ +0,06, IC acima de 0), menos o market-correction (empate). Ninguém pronto para promoção. A consulta de "modelo indisponível" do item 6 contava array vazio como falta: a rotina agora pede `jsonb_array_length > 0`.
- **Item 20, resultado (teste lido uma vez, run 43593448896):** context −0,0101 e both −0,0105 de log loss contra o Elo campeão nos mesmos 7 952 jogos de teste (limites corrigidos −0,0066 e −0,0072; ECE dentro de 0,01) → passam; critic −0,0005 (limite +0,0003) → resultado negativo. O ganho vem do contexto (mapas, ranking), não do crítico. Números completos, diferenças entre texto e código (histórico inteiro de mapas e aquecimento no estudo) e leitura honesta em `docs/research/contextual-critic-preregistro.md`.
- **Sombra gravada (regra do pré-registro):** `contextual-critic-v1/context-l0.3` e `/both-l100` gravadas pelo `contextual-live` no job de previsão, só no runner da dona, pelo mesmo `research_forecasts` (nomes fixos fixados por teste Python × TS, origem `github-actions-ml-contextual`, `inputs.run`). Leitura prospectiva pré-registrada aos 300 jogos pareados com o Elo k24 (α 0,025/2), que só PROPÕE à dona. Nunca palpite, gate, voto ou exibição.
## 2026-11-14 (~13h30 UTC): Claude — Live Log CS2: fontes verificadas e "Acompanhamento ao vivo" (R52)
- **Pedido da dona:** painel de acontecimentos ao vivo (abates, bomba, rounds) como o Live Log da Polymarket, só com fonte autorizada e custo zero.
- **Verificação (só leitura), com a matriz em `docs/research/live-log-fontes-2026-11-14.md`:**
  - O Sports WS documenta só placar, período, relógio e live/ended; não há abate nem bomba.
  - GRID e o play-by-play da PandaScore são pagos, por contrato e excluem uso ligado a apostas. O `/open-access` da GRID virou `/plans`.
  - Cito ficou fora por decisão da dona.
  - O estado esportivo da Gamma foi verificado:
    - `score` = rounds|mapas|BoN; `"000-000"` = sem dado de round;
    - em 11 séries encerradas o placar bateu com os resultados oficiais, e o encerrado com 0-0 é o cancelado;
    - numa série ao vivo, os rounds subiram 1 a 1 com `updatedAt` em cada mudança;
    - `gameId` da série = `gameId` do evento.
  - O contrato real do WS para CS2 não pôde ser visto daqui (o proxy bloqueia WebSocket).
- **Decisão (critério da dona):** só "Acompanhamento ao vivo", sem prometer abates; nada pago contratado e nada gravado.
  - A Gamma é lida a cada 45 s com a página visível; cache de até ~5 min, declarado no painel.
  - Uma conexão WS compartilhada por página, aplicada só depois da identidade verificada e com limites de volume.
  - O painel diz "tempo real" só depois de uma mensagem que case com o jogo.
  - O vínculo de mercado passa a levar o `gameId` oficial da série.
- **Isolamento:** é só exibição, sem efeito em palpite, resultado, liquidação ou WinRate; eventos esportivos nunca entram no livro CLOB (testado). Não é ganho de acerto.
- **Pendente da dona:** rodar `scripts/research/sports-ws-capture.mjs` uma vez para confirmar o contrato e o volume do WS. Abates/bomba só com contrato pago (decisão R00).
- **Captura do Sports WS (pedido da dona: "captura do ws antes", antes do merge):**
  - Rodou 10 min no runner da dona (modo manual `sports-capture`, run 43600206275, só leitura).
  - **Volume:** ~58 mensagens e ~10 KB por minuto.
  - **Formato real:** `gameId`/`homeTeam`/`awayTeam`/`status`, sem `slug`, sem `last_update` e sem ping em texto.
  - **Identidade:** `gameId` igual ao da Gamma e `homeTeam` = `teams[0]` nas 7 séries CS2 ao vivo; 2 tinham um time com outro nome.
  - **Ajustes feitos por causa dela:**
    - basta um lado reconhecido na ordem do evento;
    - watchdog de 60 s;
    - o canal manda enquanto entrega o jogo, e a REST passa a cada 3 min sem sobrescrever;
    - texto do `000-000` (fim de mapa ou sem cobertura);
    - testes com as mensagens reais.
## 2026-11-14 (~17h UTC): Claude — missão de desempenho: medição, 7 defeitos, rastreio, gargalo e pré-registro do recorte de 85%
- **Medição (só SELECT, palpites oficiais gravados antes do jogo):**
  - 117–64 (64,6%, IC95 57–71%, n = 181; 46 anulados, 8 pendentes).
  - Por política: p0 (antes de 09/11) 73–43; p3–p7 24–8; p8–p10 (odd obrigatória) 20–13 (60,6%, IC95 44–75%).
  - Placar público (só com odd, R24): 36–24 (60%, IC95 47–71%), ROI simulado −16,1% (IC95 −34% a +1,6%), CLV −2,0% (IC95 −5,8% a +1,8%).
  - Nos mesmos 60 palpites, Brier do modelo 0,240 contra 0,193 do mercado.
  - BO1 13–15 (46%) e BO3 103–49 (68%); tier C 77% e tier D 58,5%.
  - ML superconfiante (prob. média 68,7% contra 57,1% de acerto); Elo subconfiante (60,9% contra 68,4%).
  - Contra o mercado (odd implícita < 50%): 0–7. Favorito do mercado ≥ 80%: 14–0.
- **Defeitos da revisão anterior:** os 7 estavam presentes na main `3a50a08`. Cada um foi reproduzido por teste que falha no código antigo e corrigido:
  1. Elemento malformado no `/books` virava "sem livro" e abstenção terminal.
  2. Snapshot ML era aceito depois do início original durante reagendamento.
  3. Abstenção anterior à p10 aparecia como "decidida".
  4. Probabilidade do ML aparecia como do Elo na explicação de abstenção sem odd.
  5. Dossiê antigo mantinha palpite congelado depois de anulação ou abstenção.
  6. A V6q2 tirava o prior de tier do primeiro resultado aplicado. A correção vira a nova sombra `v6q3`; a q2 fica como histórico.
  7. Helper Python com alvos lendo estado posterior ao corte. Em produção era idêntico (as_of = agora); afetava replays.
- **Rastreio desde 11/11** (171 confrontos elegíveis já iniciados):
  - 57 palpites (33%).
  - Abstenções: 41 por limites, 37 "neutral" (Elo perto de 50/50) e 10 sem odd; nenhuma por modelo ausente.
  - 13 de partida fria, 6 deles do incidente tier S (Z0, já corrigido). Os jogos S de 12–13/11 não tinham nenhuma sombra; os de 14/11 tiveram todos os modelos.
  - 13 sem linha: 6 cancelados, 5 de qualificatória com horário remarcado 3 a 5 vezes (reagendamento não confirmado não tem leitura) e 2 sem causa determinável pelos dados gravados (ABT x DINERO, KUUSAMO x maybe).
- **Gargalo:** informação, não técnica nem funcionamento.
  - Todos os modelos perdem do fechamento por ≥ 0,06 de log loss; o contexto gratuito (mapas, ranking) recupera só ~0,01.
  - Faltam forma de jogadores (FACEIT sem credencial), veto e cobertura de elenco/mapas no tier D.
  - O acerto alto aparece onde o mercado é confiante, não onde o modelo é. Prospectivo: favorito do mercado ≥ 85% foi 21/21; o Elo ficou ≥ 80% em só 3 de 346.
- **Pré-registro:** `docs/research/selecao-85-preregistro.md`, commitado antes de rodar (`4fcb1d2`).
  - A primeira tentativa no runner a partir da branch recebeu 401 do app: o OIDC só aceita a main, o que é proteção. O estudo roda depois da integração, com o teste ainda não lido.

## 2026-11-14 (~19h30 UTC): Claude — dataset do ML truncado (defeito 8), revisão r6 e execução 1 do recorte de 85%
- **Achado:** a execução 1 do estudo `selecao-85-v1` (run 43629196868) não encontrou preço para nenhum jogo do teste. A causa é um defeito de funcionamento, não do estudo.
  - `mlDataset` lia as partidas finalizadas em ordem crescente com teto de 40 000.
  - O backfill de histórico antigo (desde 02/11, voltando no tempo) levou a tabela a 46 985 finalizadas. A leitura passou a guardar as **mais antigas**: em 14/11, nada depois de 22/05/2026 chegava ao runner.
- **Prova:**
  - `ml_runs.finishedN` subiu até 39 922 em 11/11 ~11h UTC e depois só caiu (39 826 em 14/11).
  - Previsões do ML com os dois times sem jogo em 90 dias (`recent90` = 0):

    | Período | Previsões afetadas | Descanso médio |
    |---|---|---|
    | 05–09/11 | ~0 | 4–10 dias |
    | 11/11 | 32 de 500 | 18 dias |
    | 12/11 | 68 de 618 | 25 dias |
    | 13/11 | 108 de 444 | 59 dias |
    | 14/11 | 408 de 416 | 60 dias (o teto) |
- **Efeito nos palpites oficiais com odd:**
  - Base ML: antes do corte 21/34 (61,8%, confiança média 68,5%); depois 8/18 (44,4%, confiança 69,2%). A superconfiança do ML medida às 17h vinha em boa parte daí. A amostra é pequena (diferença não significativa), mas o mecanismo está provado pelas features gravadas.
  - Elo, V5/V6/V7, ensemble e campeão TS: sem efeito. Leem as linhas mais novas (`finishedHistory`, decrescente). Desde o corte o Elo está 9–1.
- **Correção (PR seguinte):**
  - `pageAllByKickoff`: histórico inteiro desde `FINISHED_HISTORY_SINCE` (2023-08-07, um ano de aquecimento antes de `SCORED_FROM`, perto do lançamento do CS2), ou erro acima de 120 000. Nunca há corte silencioso.
  - O mesmo vale para o backtest da política (`/historico`), que tinha o mesmo corte.
  - Python: `history_problem` faz train/predict/contextual-live/players-live recusarem um histórico cuja partida finalizada mais recente tem mais de 4 dias. Nada é treinado ou gravado.
  - `PIPELINE_REV` r6: as versões r5 (treinadas no histórico truncado) param de gravar, e os checkpoints da família recomeçam.
  - Nada foi apagado: as previsões r5 e os palpites de 11–14/11 ficam nos ledgers como gravados. Não há mudança de regra de palpite (sem `policyVersion` novo).
- **Correção do diagnóstico das 17h:** "gargalo é informação, não funcionamento" vale para Elo/V6 e para o mercado. **Para o ML desde 11/11, havia também um defeito de funcionamento.**
- **Execução 1 do recorte de 85%** (detalhes no pré-registro):
  - Elo e concordância: reprovados na validação.
  - Contextual "both": 298/346 = 86,1% (IC95 82,1–89,4%), cobertura de 6,35%, limiar 0,825 escolhido na validação. É calibrado: são favoritos fortes.
  - Lucro não medido. O período de teste não é virgem: o estudo contextual já o tinha lido.
- **Emendas:** escritas antes da execução 2 e de qualquer leitura prospectiva.
  - Seleção: a decisão vem da execução 2, no histórico completo e com preço.
  - Contextual: a leitura dos 300 conta só linhas gravadas depois da publicação da correção.

## 2026-11-14 (~19h40 UTC): Claude — correção publicada, execução 2 do recorte de 85% (negativa) e treino r6
- **Publicação:** PR #221 integrado (main `cdc3442`, CI verde). O deploy `ac7da3d2` é servido desde **2026-11-14 19:18:43 UTC**: esse é o marco da emenda do contextual, cuja leitura conta só linhas gravadas depois dele.
- **Treino r6:** disparado à mão na main logo depois, porque o backup ainda não tinha disparado.
- **Execução 2 do `selecao-85-v1`** (run 43631415070): histórico completo, teste de 25/05 a 14/11, 6 838 jogos, 1 345 com preço.
  - Contextual "both" no limiar 0,825 (escolhido na validação): 325/391 = **83,1% (IC95 79,1–86,5%)**. **Reprovado** no critério pré-registrado.
  - ROI nos 94 jogos com preço: +2,7% (IC95 −7% a +12%).
  - Elo e concordância: reprovados na validação.
  - **Conclusão: não há recorte de 85% comprovado nos nossos modelos.**
- **Referência de mercado (descritiva):** o favorito com preço ≥ 0,80 acertou 90,1% (IC95 85,5–93,4%, 223 jogos). É informação do mercado, que já está no preço.
  - O fechamento oficial (ticks desde 06/11) deu 36/36 a ~0,88: amostra pequena demais para dizer que há lucro.
  - Hipótese para a dona: viés favorito–azarão, a testar em papel com pré-registro. Hoje odd não escolhe vencedor (R25).

## 2026-11-14 (~20h45 UTC): Claude — ajustes de precisão da revisão da r6 (sem execução nova de estudo ou treino)
- **Placar** (`docs/research/placar-populacoes-2026-11-14.md`, SQL em `scripts/research/placar-populacoes.sql`): os números eram de populações diferentes, não só de horários diferentes.
  - **39–27** (13/11) e **45–32** (19:52:34Z) são a landing (P1: escolhidos com odd, incluindo os 13 preliminares de 03/11, 8–5). A reconstrução por `recorded_at`/`settled_at` bate 45–32 exato.
  - **36–24** era P3 (oficiais com odd), na janela de 17:15:04Z a 18:30:01Z. Nessa hora a landing valia 44–29.
  - Correções de rótulo:
    - o "mercado" de Brier 0,193 era o preço de referência gravado (com margem). Contra o fechamento R47: 0,232 × 0,183;
    - o "CLV −2,0%" era o movimento de linha do painel. Contra o fechamento: −5,2%;
    - o "ML 21/34 antes" misturava jogos com e sem odd. Só com odd: 3–3 antes, 8–10 depois.
  - Métricas só em P5 (agora n = 64): ROI simulado −18,8% (IC95 −36,6% a −1,3%, bootstrap determinístico).
- **Estudo de 85%** (`selecao-85-preregistro.md`, Emenda 2): gate de lucro v1.1, pré-registrado antes de qualquer confirmação nova.
  - Exige ≥ 100 jogos com preço e ≥ 50% do recorte com preço, com intervalo que não colapsa. Os estados são separados: aprovado, inconclusivo, reprovado, insuficiente e não avaliado.
  - "Critério de acerto atendido" substitui "comprovado"; o ROI do CSV é simulado.
  - As duas execuções ficam guardadas em `docs/research/data/`. **Decisão negativa inalterada.**
- **Coorte pós-correção** (`src/lib/engine/post-fix-cohort.ts`, `scripts/research/coorte-pos-correcao.sql`, testes):
  - **Regra:** `inputs.run.runId` ≥ 43631415070 e `created_at` ≥ 19:18:38Z. Para ML, revisão r6. Pareamento com o `elo-series-v1/k24`; a sombra de jogadores pareia com a própria base, os dois braços pós-correção.
  - **Evidência do instante:** o deploy antigo era servido às 19:18:15Z e o novo às 19:18:38Z. Nenhuma execução do ML existiu entre 19:03:55Z e 19:18:56Z.
  - **Hoje:**
    - na coorte: r6, 128 linhas (32 jogos × 4 famílias);
    - fora: r5 (228), contextuais (96) e jogadores (62), além das versões antigas sem `inputs.run`;
    - pares liquidados: 0.
  - Linhas antigas preservadas; nada regravado.
- **Dependências** (`docs/research/dependencias-dados-2026-11-14.md`): o veto gratuito da Cito existe, mas tem 0 vetos.
  - As 5 tentativas deram `not_announced`; o vínculo cobre ~16%; o orçamento é de 1–2 pedidos/dia; e o veto sai perto do início, depois da janela do palpite.
  - Liquipedia: 46% dos jogos com ≥ 8 mapas nos dois times (tier D 32%); 3% dos mapas coletados em 24 h.
  - FACEIT: a chave já existe. Liga ~9% dos jogos, e o teste pré-registrado foi reprovado.
  - Sem recomendação de compra; experimentos de custo zero listados.
- **Horas corrigidas:**
  - a Emenda 1 é o commit `0ab4d3a`, às 19:16:25Z (não ~19h30);
  - a execução 2 foi criada às 19:18:56Z;
  - a documentação dela é o commit `8d2dd22`, às 19:23:33Z. As entradas de diário "~19h30" e "~19h40" eram aproximadas e ficam como estão.
- **Registro:** os reparos de 14/11 (#220, #221) **melhoram funcionamento**. **Aumento de acerto e de lucro continua sem comprovação prospectiva.** Nada mudou em thresholds, política, campeão ou ledgers.

## 2026-11-14 (~21h15 UTC): Claude — PRÉ-REGISTRO da política p11 (decisão da dona): todo jogo dos tiers S, 1, 2 e 3 com odd tem palpite
- **Pedido da dona (14/11):** "quero palpite pronto pra todos os jogos tier S, 1, 2, 3 (se o jogo tiver odd na Polymarket, tem que ter palpite)". O Painel chama os tiers PandaScore assim: s = Tier S, a = Tier 1, b = Tier 2, c = Tier 3. O tier D fica fora.
- **Situação medida antes** (gravados desde 11/11 12h, só SELECT):
  - Tier S: 8 jogos, todos com preço na Polymarket e **todos sem palpite**.
    - 6 sem previsão do Elo (incidente Z0 de 12–13/11, já corrigido);
    - 2 com Elo equilibrado (54,1% e 55,9%, abaixo de 58%).
  - Tier C: 17 jogos com preço ficaram sem palpite: 10 com Elo abaixo dos limiares, 3 neutros, 2 com modelo ausente e 2 sem preço no registro.
  - Na faixa sem palpite (70 abstenções com Elo e ensemble e resultado conhecido), o lado do Elo acertou 39/70 (55,7%). Quando Elo e ensemble discordam, os dois ficam perto de 50% (12/23 e 11/23).
  - **Expectativa honesta:** essas inclinações devem acertar ~55% e baixar o WinRate geral.
- **Regra p11** (`PICK_POLICY_VERSION = "p11-2026-11-14"`, `engine/lean-pick.ts`):
  - **Quando vale:** só tiers s/a/b/c, e só quando a cascata atual se abstém (validado ≥ 58%, moderado ≥ 60%, consenso, ML ≥ 60%, ensemble ≥ 65%, todos inalterados).
  - **Lado** (ordem fixa, nunca a odd, R25): Elo campeão `elo-series-v1/k24` > ensemble > ML da revisão exibida > forma recente.
  - **Como grava:** `kind = recorded_model`, `basis = "lean"`, com `leanSource`, `leanTier`, `leanShowPercent`, `leanMissing` e `eloProbability1` congelados. `probability1` é o do modelo da inclinação; é nulo na forma.
  - **Odd:** a p8 não muda. Só grava com preço verificado do lado escolhido; sem preço até T-1h, é abstenção "sem odd" (`marketGate.basis = "lean"`).
  - **Tempo:**
    - a janela de T-3h (p9) não muda;
    - como na p10, a inclinação espera até T-1h enquanto faltar alguma entrada de modelo, porque um ML ou ensemble tardio ainda pode virar palpite de verdade;
    - com tudo presente, grava na hora.
  - **Exibição:** mesma célula do palpite, com o rótulo "Palpite 7x · inclinação (baixa confiança)", nunca "Qualificado". O % só aparece com modelo e amostra mínima (R15); a forma não tem %.
  - **Placares:** a inclinação entra no WinRate público (R24: um WinRate só, toda escolha oficial com odd), com grupo próprio "Inclinação (p11)" no histórico.
    - Entra também no banner contra o mercado e no painel de qualidade.
    - **Não** entra no ledger de papel de apostas de valor: inclinação não é aposta de valor, e o gatilho exige `model_p` = `probability1`.
- **Testes:** `lean-pick.test.ts`, `pregame-opinions-p11.test.ts` (o gravador real com mercado simulado) e `p11-lean-display.test.ts`.
- **O que pode dar errado e como se mede:**
  - O WinRate cai, e o ROI simulado das inclinações tende a ficar perto de zero ou negativo, porque são jogos equilibrados com margem do mercado.
  - Leitura prevista: por base (`lean`) no histórico. Nada esconde as inclinações do placar.
  - **Para desfazer:** volta à p10 trocando a versão e removendo o passo da inclinação. Os registros já gravados ficam como estão (ledger append-only).

## 2026-11-14 (~23h UTC): Claude — missão de rentabilidade: perda confirmada, defeitos de CLV corrigidos e PRÉ-REGISTRO da regra financeira fin-v1
- **Pedido da dona (14/11):** lucro líquido com acerto alto e odds que compensem, odd mínima 1,60, palpite mantido em todo jogo, indicação financeira separada, só simulação, custo zero.
- **Perda confirmada** (detalhes em `docs/research/rentabilidade-2026-11-14.md`):
  - 67 palpites oficiais decididos com odd e probabilidade, 38 vitórias (56,7%);
  - ROI líquido da taxa −21,5% (IC95 −38,5% a −4,2%), −14,39 u;
  - CLV líquido contra o fechamento R47 −6,5% (IC95 −10,0% a −3,4%, n = 56).
  - Simulação; nenhuma execução real. Nenhum palpite r6 pós-correção nem inclinação p11 decididos ainda.
- **Causas medidas:** odd < 1,60 (42 palpites, −15,4%); odd ≥ 2,00 (8, todos perdidos, divergência de 16 a 50 pp); livros que não cabem a stake; spread > 5 c; registros sem cotação congelada; janela do defeito do ML (já corrigida, PR #221); registro cedo (já corrigido pela p9).
  - Sem defeito em orientação, odd (1/ask), frescor, mercado de série ou reagendamento.
- **Defeitos de métrica corrigidos:**
  - o "CLV médio · só admin" usava fechamento próprio, bruto e com teto de linhas: agora R47 + líquido;
  - o "CLV do movimento" era movimento de linha: rótulo corrigido.
  - Regressão: `clv-r47-unified.test.ts`.
- **PRÉ-REGISTRO fin-v1** (`engine/financial-eligibility.ts`, regra R53), antes de qualquer resultado prospectivo:
  - **Entrada só com:** palpite qualificado (nunca inclinação p11), p numérico, mercado de série verificado com início a ±6 h, odd ≥ 1,60, spread ≤ 5 c, US$ 10 no melhor preço, divergência ≤ 15 pp, e (p − 0,03)/(ask + taxa) − 1 > 0.
  - **Taxa:** a de esportes conferida na documentação e num mercado CS2 ao vivo, 0,05 × p × (1 − p) por share.
  - **Registro:** congelada em `inputs.financial` no registro e nunca mudando o palpite.
  - **Grade:** {3, 5} pp × {15, 10} pp × {US$ 10, 25}, primária `b3-d15-l10`.
  - **Leitura:** `engine/financial-metrics.ts`, líquida e com fechamento R47. Olhadas só de dano com 50 e 100 entradas; confirmação com 150 entradas com fechamento (IC95 inferior do ROI E do CLV líquidos > 0); grade com Bonferroni.
- **Descritivo** (os mesmos 67 palpites, já examinados, NÃO é teste): a fin-v1 teria feito 2 entradas (2 vitórias, +1,30 u) contra −14,39 u apostando em todos. Amostra sem valor: **nenhuma entrada financeira está validada**, os palpites continuam.
- **Coorte prospectiva:** começa no deploy desta regra (horário abaixo, na publicação). Qualquer mudança de parâmetro = `fin-v2` com coorte nova.
- **Publicação:** fin-v1 no ar em 2026-11-14T23:09Z (deploy `a3100d2d`, PR #225). A coorte prospectiva começa aí; é identificada por `inputs.financial.version = 'fin-v1'`.

## 2026-11-15 (~06h UTC): Claude — relato da dona sobre Spirit × FURIA (tier S): "como assim baixa evidência?"
- **O registro** (só SELECT): inclinação p11 no Elo, com Spirit 51,2% (ensemble 49,3%), cobertura 91% e `evidence_level` 0. O veredito fin-v1 foi gravado: sem entrada, motivos `lean` e `no_edge`.
- **Não é falta de dados:** os modelos veem um jogo equilibrado. "Baixa confiança" é a margem do modelo, não a informação disponível.
- **Defeitos de exibição corrigidos** (nenhuma regra de palpite muda):
  1. O leitor do Painel e da partida (`board-readers.ts`) não carregava `leanShowPercent` nem `financial`. O % da inclinação aparecia como "–", e o chip antigo "EV de mercado" aparecia no lugar do veredito fin-v1.
  2. O cabeçalho da análise pré-jogo dizia "Palpite qualificado" numa inclinação. Agora diz "Inclinação do 7x · jogo equilibrado" (R25).
  3. A régua de evidência dizia "Nenhuma equipe escolhida" sob um time escolhido. Agora a avaliação gradua a mesma régua para cada lado quando ela própria não escolhe (`evidenceIfChosen`). A exibição e o gravador usam a nota do lado registrado (inclinação, ML, ensemble).
     - Os registros antigos ficam como estão (append-only).

## 2026-11-15 (~07h UTC): Claude — PRÉ-REGISTRO da política p12 (decisão da dona): um bot, um modelo
- **Pedido da dona:** "1 MODELO SÓ, 1 BOT, ÚNICO". Às perguntas, escolheu o **Elo** como modelo único e **"Desligar todos"** os outros.
- **Medição antes da decisão** (shadow_forecasts decididos desde 06/11, previsão antes do jogo, ~270 jogos, só SELECT):

  | Modelo | Brier | Acerto |
  |---|---|---|
  | V6 | 0,222 | 63% |
  | ensemble | 0,224 | 60% |
  | Elo | 0,231 | 56% |
  | ML lgbm-v2 | 0,233 | 59% |
  | mercado | 0,212 | — |

  - Diferença pareada contra o Elo sem significância: V6 −0,009 (ep 0,0075); ensemble −0,007 (ep 0,005).
  - O Elo é o campeão que passou na regra de troca. Os palpites validados do Elo tiveram o melhor resultado (19 de 26).
- **Regra p12** (`PICK_POLICY_VERSION = "p12-2026-11-15"`, `engine/single-model.ts`, R54):
  - **Origem do palpite:** só o Elo `elo-series-v1/k24`.
    - Os níveis validado (≥ 58%) e moderado (≥ 60%) ficam iguais.
    - A inclinação p11 usa só o lado do Elo.
  - **Desligados na escolha:** consenso (V6), ML ≥ 60%, ensemble ≥ 65%, portão de concordância e os recursos da inclinação (ensemble, ML, forma).
  - **Espera da p10:** só pelo Elo. Sem Elo até T-1h, o jogo é registrado como abstenção "modelo indisponível".
- **Desligados, sem apagar nada:**
  - sombras de pesquisa: V6, V7, mapas, Glicko/ensemble, mapas v2 e mercado;
  - o V5 (o campeão continua gravado);
  - o horário do `cs2-ml.yml` (só disparo manual) e o disparo reserva do app;
  - a leitura de ML, ensemble e V6 no dossiê;
  - o alerta de frescor do ML.
  - Os dados de mercado, o ledger de papel, a fin-v1 e os coletores continuam.
- **O que pode piorar:**
  - Somem os palpites que só existiam por ML, ensemble ou consenso: eram 38 de 67 decididos, com 18 vitórias. A diferença é coberta pelo Elo moderado ou vira inclinação nos tiers S/1/2/3.
  - Sem laboratório, não há como provar que outro modelo seria melhor. Religar qualquer um é uma política nova pré-registrada.
- **Leitura:** WinRate e fin-v1 da coorte `policyVersion = p12-2026-11-15`.
- **Para desfazer:** nova política (p13) com `SINGLE_MODEL = false`. Os registros já gravados ficam (append-only).


## 2026-11-16 (~12h45 UTC): Claude — Pesquisador semanal: PRÉ-REGISTRO da repetição do item 10 (cansaço e escala do preço contra o fechamento) em dado novo

- **Condição da repetição atingida:** 231 jogos encerrados com fechamento e início depois de 09/11 09:06 UTC. A contagem foi feita às 12h43 UTC, só com SELECT. A exportação dos dados vem depois deste registro.
- **Nada muda no método:**
  - mesmo script (`scripts/research/fatigue-market-study.ts`), mesma versão `fatigue-market-v1/offset-l2-noint` e mesmos parâmetros (`FATIGUE_MARKET_PARAMS`);
  - mesmo fechamento (`DATASET_SQL`: último livro negociável até 6 h antes do início real, spread ≤ 0,10);
  - mesma divisão cronológica 60/20/20, agora só com os jogos novos: início depois de 2026-11-09T09:06:59Z (o último jogo do conjunto antigo) e nenhum id do conjunto antigo;
  - a única diferença na consulta é esse filtro de data, salvo em `scripts/research/fatigue-market-2026-11-16.sql`.
- **Decisão:**
  - O portão é o mesmo: n ≥ 30, convergência, ganho na validação e |z| ≥ 2,394 (Bonferroni nas 3 variáveis). O teste é lido uma vez: Δ log loss (corrigido − fechamento) com IC95 por bootstrap pareado.
  - Se alguma variável passar o portão e o IC95 do teste ficar abaixo de 0, vira **recomendação** de versão sombra nova à dona. Sob a p12 os outros modelos estão desligados, então nada entra sem decisão dela.
  - Senão: "sem vantagem", e a parte de cansaço e escala do item 10 fecha.
- **Leituras secundárias, sem poder de decisão, declaradas agora:**
  - (a) o mesmo script só nos jogos com fechamento até 30 min antes do início (aproxima o fechamento R47 de `engine/market-close.ts`);
  - (b) o ROI de valor que o próprio script já imprime.
  - Nenhuma outra variável, recorte ou limiar.
- **Poder:** com cerca de 46 jogos de teste, só um efeito grande é detectável. "Inconclusivo" é o resultado esperado se o efeito for pequeno.
- **Contagem de testes:** nesta rodada são 3 variáveis, corrigidas por Bonferroni. A rodada de 09/11 já foi lida em dado independente e é informada à parte.

## 2026-11-16 (~13h UTC): Claude — Pesquisador semanal: resultado da repetição do item 10 (sem vantagem)

- **Dados:** 230 jogos novos com fechamento, de 09/11 12:01 a 16/11 09:11 UTC.
  - Exportados às 12h44 UTC, depois do pré-registro acima, só com SELECT.
  - md5 `8ee2eb2897cfe3a85f0eff0199dfaa19`, conferido pelo script. Nenhum id em comum com o conjunto de 09/11.
- **Resultado (teste lido uma vez, 46 jogos):** β = 0 nas três variáveis.
  - `rest` e `load48` pioraram a validação.
  - `mscale` teve z = 0,50, contra 2,394 exigido.
  - Δ cru − fechamento: `rest` +0,0015 [−0,0080; +0,0105]; `load48` +0,0020 [−0,0045; +0,0088]; `mscale` +0,0001 [−0,0055; +0,0066].
- **Leitura (a), com fechamento até 30 min (216 jogos):** o mesmo resultado.
- **Decisão:** a parte de cansaço e escala do item 10 fica **fechada**, sem vantagem. Não há recomendação de sombra à dona.
  - A pista de 09/11 (`mscale`, z = 1,64) não se repetiu.
  - Veto, forma Cito e LAN continuam bloqueados por falta de dado.
- **Nada muda em produção.** Relatório: `docs/research/fatigue-market-2026-11-16.md`.

## 2026-11-16 (~13h50 UTC): Claude — ciclo ao vivo não recalcula mais os modelos (registro de palpites sem adiamento)

- **Pedido da dona:** "agr o bot está bom?". Antes de responder, conferi a produção, só com SELECT.
- **O que está certo desde a p12:**
  - 18 palpites gravados, todos do Elo, com odd e com fin-v1. Nenhum de ML, ensemble ou consenso.
  - 41 abstenções, das quais 18 por modelo indisponível.
  - Liquidação, feed e jobs sem travar.
- **Defeito que sobrou:**
  - Em 48 h, 34 das 72 rodadas ao vivo com jogo recém-terminado adiaram a liquidação final e o registro de palpites.
  - Nas outras 883 rodadas, foram só 3 adiamentos. Os tempos de Liquipedia que o PR 229 atacou não aparecem desde 02h UTC.
  - Causa: nessas rodadas o ciclo ao vivo rodava `updatePredictionHistory` (histórico inteiro, modelo aprendido, desafiante do Elo), que gasta de 9 a 17 s dos 22 s do orçamento.
- **Decisão:** o ciclo ao vivo não roda mais esse recálculo (`wantsModelRefresh`).
  - A sincronização completa já o roda em toda execução (49 de 49 em 24 h, cerca de a cada 30 min).
  - O Elo do palpite tem embargo de 24 h (R42), então um jogo recém-terminado não muda nenhuma previsão gravada antes disso.
  - Nada muda em palpite, lado, portão ou modelo.
- **Alternativa descartada:** rodar o recálculo depois do registro, só se sobrasse tempo. Ele precisa de 9 a 17 s e quase nunca caberia depois do registro; além disso, arriscaria passar do limite de cerca de 30 s do worker.
- **Como verificar depois do deploy:** rodadas ao vivo com `newlyFinished` > 0 devem ter `deferred` vazio, e `model_versions` e `predictions` devem continuar sendo atualizados pela sincronização completa.

## 2026-11-17 (~19h50 UTC): Claude — Caçador de Bugs: duas correções pequenas e dois defeitos que precisam de decisão da dona

- **Origem:** achados da avaliação honesta do bot (fluxo com 4 analistas e 4 céticos). Cada um foi confirmado no código e reproduzido com um teste que falhava antes da correção.
- **Corrigido 1 — recusa do gatilho sumia em silêncio:**
  - `settlePregameOpinions` pulava sem contar as recusas de `guard_pregame_opinion`, contra a R20-R22.
  - Agora elas são contadas e a liquidação registra "palpites: N recusado(s)…", como já fazia com as previsões.
  - Nada muda no que é liquidado nem em como.
- **Corrigido 2 — leitura inútil no tempo de gravação:**
  - Sob a p12, a ficha do jogo ainda lia o histórico do V6 (até 20 000 partidas, teto de 5 s) a cada chamada e jogava o resultado fora.
  - Isso acontecia dentro do orçamento do ciclo que grava palpites. Agora a leitura só roda com `SINGLE_MODEL` desligado.
- **Descrito, sem mudança (mexe na regra do palpite, R23: decisão da dona e política nova pré-registrada):**
  - (a) O caminho do palpite exige uma previsão aprovada em `predictions` antes de usar o Elo campeão da sombra. Se o modelo logístico `logit-elo-form-v1` voltar a 'active', ele passa a escolher palpites, contra a R54 (hoje está em draft, então o risco é latente). Pelo mesmo motivo, 35 abstenções p12 saíram como "modelo indisponível" com a sombra do campeão gravada, e 3 delas eram jogos S/1/2/3 com preço.
  - (b) Se os dois times trocam de lado depois da previsão, o palpite descarta o modelo, embora a liquidação trate essa troca (R16).
- **Falso alarme descartado:** o placar público conta palpites "preliminares" com odd. Isso é escolha documentada em `population-note.ts`, com a população mostrada na tela.
- **Verificado:** suíte inteira (318 arquivos, 2168 testes), `tsc` e `build`. Páginas `/`, `/auth`, `/painel`, `/bot-winrate`, `/meus-palpites` e `/modelos` em 1440 px e 390 px: status 200, sem erro no console, sem rolagem lateral.

## 2026-11-17 (~21h UTC): Claude — PRÉ-REGISTRO da política p13 (decisão da dona), da fin-v2 e de dois testes

- **Pedido da dona:** "conserta o bot, eu quero que ele ganhe do mercado". Escolhas dela: cortar o tier d, o teste dos favoritos com 58% ou mais, uma entrada mais barata e pesquisa de informação nova.
- **Ponto de partida** (avaliação de 17/11, verificada por céticos, 111 palpites com odd real):
  - CLV líquido −5,7% [−7,9; −3,5], com cerca de 87% disso em custo de execução;
  - ROI −14,7% [−28,4; +0,3];
  - Elo pior que o fechamento, com Δ log loss +0,062 [+0,032; +0,089];
  - tier d com −20,0 u.
- **p13 (`p13-2026-11-17`, R55):**
  - palpite só nos tiers S/1/2/3;
  - todo o resto recebe uma abstenção imediata "fora do escopo", sem modelo e fora do placar;
  - o lado, os limiares e o resto da p12 ficam iguais.
- **fin-v2:**
  - fin-v1 mais spread ≤ 2 c e ask ≤ preço justo do lado + 1 c;
  - congelada em `inputs.financial.v2`, com a fin-v1 intacta.
- **Teste T13-F:**
  - população: palpites p13 com basis model ou moderate (Elo ≥ 58%), tiers S/1/2/3 e `inputs.referenceQuote.spread` ≤ 0,02;
  - métrica principal: CLV líquido médio contra o fechamento R47 (`clvNet` com o bestAsk gravado);
  - leitura única aos 150 palpites decididos com fechamento; aprova se o IC97,5 por bootstrap (B = 10.000, semente 20261117) ficar inteiro acima de 0;
  - secundária, sem poder de decisão: ROI líquido;
  - rejeitado se o IC ficar inteiro abaixo de 0; senão, "inconclusivo".
- **Teste fin-v2:** mesmo protocolo, com as entradas `financial.v2.eligible = true`. São 2 testes, por isso Bonferroni e IC97,5.
- **Antes de 150:** leituras só descritivas. Nada muda por elas, e nenhum parâmetro muda sem versão nova.
- **Informação nova:** item 12 da fila, só avaliação (R09/R17). Hipótese: quando a escalação de um time muda e o registro marca a bandeira "Escalação mudou", o fechamento reage pouco, então (resultado − fechamento) do lado sem mudança > 0 nos tiers S/1/2/3. Leitura aos 100 jogos marcados, IC95 > 0. O dado já é congelado em `inputs.redFlags`.
- **O que pode dar errado:**
  - cortar o tier d reduz a perda, mas não cria vantagem;
  - os tiers S/2/3 positivos (+4,9 u) foram vistos depois dos dados e podem ser ruído;
  - a fin-v2 entra em poucos jogos;
  - com ~10 palpites por dia em S/1/2/3, os 150 do T13-F levam de 4 a 8 semanas.
- **Alternativa descartada:** modelo ancorado no mercado com o Elo. A mistura ótima deu peso zero para o Elo (C1 da avaliação), então não acrescenta nada.

## 2026-11-18 (~01h UTC): Claude — "Elenco incompleto" era falta de dado; "Escalação mudou" agora diz os nomes

- **Relato da dona:** muitos jogos mostravam "Elenco incompleto". Medição só com SELECT, jogos das próximas 48 h:
  - 34 de 104 times não tinham nenhuma observação de elenco da PandaScore no banco (32 do tier d, 2 de S/1/2/3);
  - nenhum time observado tinha menos de 5 jogadores.
  - O bot não inventava jogadores, mas mostrava falta de dado como bandeira vermelha, contra a R10/R29.
- **Correção (só exibição, R17):**
  - sem observação, o check fica "não encontrado" (`unknown`), e não mais `flag`;
  - relatórios congelados antes disso são lidos do mesmo jeito na tela (`missingRosterAsUnknown`), sem reescrever o banco.
- **Pedido da dona:** "Escalação mudou" passa a dizer quem saiu e quem entrou, pelo apelido em `players`. Sem nome conhecido, volta a mostrar a contagem.
  - Estado, palpite, lado e portão não mudam.
- **Testes:** red-flags (17); suíte inteira (2176 testes), `tsc` e `build` passaram.

## 2026-11-23 (~02h20 UTC): Claude — política p14: bot de palpites pausado; o projeto passa a vigiar match-fixing na Polymarket
- **Decisão da dona (chat, 23/11):** o rumo mudou para monitorar fluxo de dinheiro e wallets na Polymarket em busca de sinais de match-fixing em CS2. O bot antigo (Elo, p13) fica **pausado**.
- **O que muda:** `recordPregameOpinions` não grava palpite nem abstenção nova (`BOT_PICKS_PAUSED`, `src/lib/bot-pause.ts`); o Painel mostra "Bot pausado" (`publication-state.ts`) nos jogos sem registro.
- **O que não muda:** liquidação dos palpites já gravados, sombra do Elo, ledgers, selos e placares. Nada é apagado.
- **Aposta automática real:** fora de alcance. A Polymarket deixa o Brasil só fechar posições, também pela API ("Close-Only on Frontend and API", docs.polymarket.com/api-reference/geoblock, lido em 23/11). Nenhum contorno do bloqueio. A dona escolheu **entradas simuladas** com preço real, com regra pré-registrada.
- **Escopo do monitor (dona):** todos os jogos de CS2 com evento na Polymarket, qualquer tier; mercados de série, mapas e handicap; par/ímpar fica de fora.
- **Retomar o bot** é decisão da dona: `BOT_PICKS_PAUSED=false` e nova entrada aqui.

## 2026-11-23 (~02h50 UTC): Claude — PRÉ-REGISTRO do monitor de integridade `integrity-v1` e da entrada simulada `integrity-paper-v1`
- **O que é:** `src/lib/engine/match-integrity.ts` (puro, testado; R03) lê as operações públicas da Polymarket já coletadas (`wallet_trades` + `match_market_links`) de cada partida de CS2 e calcula um **índice de suspeita 0-100** em três etapas: horas antes (até T-60 min), minutos antes (T-60 min até o início) e ao vivo. A página é `/pro-terminal/integridade`, só para admin, e não grava nada.
- **Não é probabilidade calibrada:** não existe base rotulada de jogos manipulados com dados da Polymarket. A tela diz isso.
- **Sinais (peso no log-odds; prior −3,2 ≈ 4 %):**
  - volume acima da etapa anterior: 0,5;
  - dinheiro de um lado só: 1,0 (metade ao vivo);
  - 3 wallets carregando o lado: 1,1 (metade se só houver dinheiro ao vivo);
  - dinheiro no azarão pela abertura da série: 1,0;
  - preço andando antes do jogo (mediana móvel de 5 operações): 1,2;
  - entrada na última hora: 0,8;
  - wallets sem jogo anterior no registro: 0,8;
  - mesmas wallets em série e mapas: 0,6;
  - mapa contra a série antes do jogo: 0,9;
  - wallets grandes a favor: +0,4; contra: −0,7;
  - reversões de wallets grandes: 0,5;
  - compra ao vivo grande e concentrada de quem perde (preço de 5 a 30 %, ≥ US$ 5 mil, 3 wallets ≥ 60 %): 0,9;
  - multidão espalhada (≥ 40 wallets, top 3 < 35 %): −0,9.
- **Bônus por combinação:** +0,8 com 3 sinais centrais fortes e +1,5 com 4 ou mais. Um sinal por tipo (sem dupla contagem).
- **Exclusões:** operações a preço resolvido (fora de [0,03; 0,97]) ficam fora. Com menos de US$ 1.000 registrados, o índice fica abaixo de 20.
- **Faixas:** < 20 baixa, 20-44 moderada, 45-69 alta, ≥ 70 extremamente alta.
- **Sem olhar o futuro:** cada verificação usa só operações recebidas até aquele instante (`received_at`). O índice considera o histórico inteiro, não só o último movimento.
- **Validação com dados reais antes do pré-registro (só calibração do desenho, sem resultado de aposta):**
  - Envy x Sinners (22/11, US$ 300 mil, 1.471 operações): a primeira versão chegava a 99 porque lia como suspeita a oscilação normal de preço ao vivo. Corrigido (preço e mapa só antes do jogo, operações resolvidas fora, um sinal por tipo); agora fica entre 7 e 15, baixa.
  - Rebels x Famalicão: a coleta começou depois do início. O relatório agora avisa que não há leitura pré-jogo.
- **Entrada simulada `integrity-paper-v1`:**
  - na primeira verificação com índice ≥ 45, US$ 10 no lado do dinheiro suspeito, no mercado (série ou mapa) com mais fluxo para ele;
  - preço = última operação + 1 c, no máximo 0,90, com a taxa 0,05·a·(1−a);
  - resultado: vencedor oficial na série; nos mapas, preço resolvido (≥ 0,97 ou ≤ 0,03), senão pendente;
  - CLV contra o último preço antes do início, só para entradas pré-jogo.
- **Teste pré-registrado:** leitura única com 150 entradas liquidadas; lucro líquido e CLV com IC95 por bootstrap; passa se o limite inferior do IC do lucro for > 0. Antes disso a leitura é só descritiva. Qualquer mudança de peso ou regra vira `integrity-v2` / `integrity-paper-v2`, e as entradas antigas continuam na versão delas.
- **Limites conhecidos:**
  - o coletor lê 5 condições por rodada (2 fixas e 3 em rodízio), então partidas pequenas podem ter cobertura parcial; a página mostra a cobertura contra o volume da Polymarket;
  - "início" é o horário planejado (`scheduled_at`); um atraso real faz o começo do jogo cair em "minutos antes";
  - sem placar ao vivo por rodada na leitura;
  - as entradas são recalculadas na leitura, ainda não congeladas num ledger. Uma tabela append-only para congelá-las depende de migração aprovada pela dona.

## 2026-11-23 (~05h UTC): Claude — lote 2 do 7x NEXT (pedido da dona: "termina então")
- **Migração 0185 aplicada** (aditiva): `integrity_snapshots` (append-only), `integrity_paper_entries` (append-only, resultado preenchido uma vez pelo gatilho `guard_integrity_paper_entry`), `copytrade_settings` e `alert_reads` (por usuário; só o service role grava).
- **A partir de agora o teste pré-registrado `integrity-paper-v1` conta só as entradas gravadas em `integrity_paper_entries`.** As recalculadas na tela não entram na leitura das 150.
- **Coleta:** 10 mercados por rodada e 8 requisições por rodada; prioridade para jogos ao vivo ou das próximas 24 h. Rodízio corrigido: a última janela ficava com vagas vazias.
- **PRs de refactor:** 25 integrados; #244 e #249 superados pelo redesign; 8 pendentes de rebase (#257, #263, #266, #267, #269, #270, #280, #281).

## 2026-11-23 (~10h30 UTC): Claude — coleta de carteiras estava parada (checkpoint no limite) e foi religada
- **Medição antes:** nas 6 h anteriores, 222 operações de 12 mercados; atraso entre operação e chegada p50 ≈ 4,5 h e p95 ≈ 40 h. Todas as rodadas recentes gravaram **zero** operações, com o erro `checkpoint_invalid_or_oversized`.
- **Causa:** o checkpoint do coletor guardava o estado de todo mercado que o rodízio já visitou (92 mercados, 1,99 MB) e nunca descartava nenhum. Ao chegar perto do limite de 2 MB, qualquer atualização passava do teto e era recusada.
- **Reparo operacional (dona autorizou religar a coleta):** o checkpoint foi enxugado no banco, mantendo só os mercados com página pendente (nenhum tinha). Nenhuma operação gravada foi tocada: o estado de cada mercado é refeito na próxima leitura, e a impressão digital no ledger impede duplicatas.
- **Correção no código:** o controlador descarta os mercados que saíram da seleção e não têm página pendente. O teto de carga passou para 4 MB, só para conseguir carregar e podar um checkpoint antigo uma vez. Teste: `wallet-incremental.test.ts`.

## 2026-11-23 (~13h15 UTC): Pesquisador semanal — item 1 (ev-filter) concluído sem vantagem; item 12 bloqueado
- **Item 12 (escalação mudou):** só 1 de 100 jogos marcados ("roster_changed" = flag) nos tiers S/1/2/3. Com o bot pausado (p14), não há palpites novos, então a amostra não cresce. Fica bloqueado; nada foi lido.
- **Item 1:** n = 165 palpites com odd real (03/11 a 22/11), divisão cronológica 60/40.
  - **Validação:** escolheu odd 1,60–2,20 (ROI +16,7%, n = 30).
  - **Teste, lido uma vez:** ROI −19,9% (IC95 −55,7% a +15,3%, n = 26); acerto 42,3% contra 54,0% implícito.
- **Decisão:** nenhum filtro entra. Relatório em docs/research/ev-filter.md.
- **Alternativa descartada:** adotar tier S/A/B por ter dado +3,4% no teste. Não foi o escolhido na validação, e usá-lo agora seria escolher olhando o teste.
- **SQL:** `pregame_opinions` (`reference_odds > 1`, `outcome` won/lost), `ntile(10)` por `recorded_at`, ROI = média de w × odd − 1; bootstrap com `setseed(0.23)` e 4.000 reamostras.

## 2026-11-23 (~15h UTC): dona — ordens reais liberadas (conta na Colômbia)
- **Decisão da dona:** a conta dela está na Colômbia e acessa a Polymarket normalmente.
  - **Login:** e-mail/Google (carteira proxy).
  - **Limites:** US$ 10 por ordem e US$ 50 por dia.
  - **Copytrade real:** automático dentro dos limites.
- **Evidência:** pela lista oficial de restrições (docs.polymarket.com/api-reference/geoblock, revisada em 12/11), a Colômbia não aparece; o Brasil é close-only. A premissa anterior (R58, "Brasil, close-only") não vale para a conta dela.
- **Implementação:**
  - migração 0188 (aplicada e conferida): `trading_settings`, `real_orders` com idempotência e `real_order_events` append-only; a trava de 0187 sai e entra a chave `copytrade_real`;
  - `trading.server.ts` usa o SDK oficial v2 (testado localmente: assinou uma ordem com chave descartável, sem enviar);
  - guardas puras com 6 testes;
  - ticket real com confirmação explícita;
  - painel "Conta real" em Operações;
  - copytrade automático no job da coleta (a cada 5 min).
- **Salvaguardas:**
  - a chave só existe como segredo do servidor;
  - cada ordem consulta o geoblock da Polymarket para o local do servidor e não envia se estiver bloqueado ou sem resposta;
  - o botão de emergência desliga tudo;
  - as duas chaves começam desligadas.
- **Alternativa descartada:** assinar no navegador. A dona usa conta de e-mail e quer o modo automático, que precisa de assinatura no servidor.
- **Risco conhecido:** o servidor roda em Cloudflare Workers, e o país de saída pode variar. Se a Polymarket o vir num país close-only, as ordens automáticas são recusadas e registradas como "descartada".

## 2026-11-23 (~16h UTC): dona — carteira própria para todos os usuários (opção B, cofre no navegador)
- **Pedido:** cada usuário coloca a chave e opera, com segurança primeiro.
- **Decisão:** cofre cifrado no navegador com a senha do usuário (PBKDF2 600 mil + AES-GCM). O servidor só guarda o texto cifrado. Ordens e cópias saem do navegador enquanto a aba está aberta; ao voltar, basta a senha.
- **Alternativas descartadas:** chave cifrada no servidor, porque o servidor teria de decifrar para assinar (ponto único de roubo) e as ordens sairiam do país do servidor, contornando a regra de país da Polymarket; e formulário em texto simples.
- **Implementação:** migração 0190 (aplicada e conferida: RLS por usuário, sem escrita direta do navegador); `vault-crypto.ts` com 4 testes; `my-wallet.server.ts` com 3 testes; `browser-trading.ts`; página `/carteira`; Operações aberta a todos, mantendo as abas de admin.

## 2026-11-23 (~16h30 UTC): dona — Fixers com jogos, quem aposta e aviso de carteira suspeita
- Pedido: abas do Fixers utilizáveis, jogos ao vivo e próximos como em Partidas, clicar no jogo e ver quem aposta, notificação quando carteira suspeita entra ou sai.
- Feito: aba Jogos (destino padrão), seção "Quem está apostando" (`engine/match-bettors.ts`), marcação manual (`suspicious_wallets`), eventos append-only (`wallet_match_events`, migração 0191) detectados a cada coleta, alertas + Telegram + aviso na tela.
- Regra de "suspeita" é descritiva (marcada/seguida, nova e ≥ US$ 1.000, ou ≥ US$ 1.000 com troca de lado/saída antes do jogo); não entra em palpite, índice ou ordem real.

## 2026-11-23 (~18h30 UTC): dono — cargos admin, moderador e owner
- Pedido: admin ou mod veem tudo do site (inclusive adicionar carteira), menos Administração; só a conta owner vê Administração.
- Feito: migração 0192 (enum `moderator` e `owner`, `has_role('admin')` aceita os dois, conta que era admin vira owner); Administração, membros e dinheiro real só para owner; seletor "Acesso" em Administração › Membros. R60 no AGENTS.md.

## 2026-11-23 (~20h40 UTC): dono — coletor em tempo real no servidor de Estocolmo
- Medido: aposta → banco do 7x ~4 min (mediana; p90 11 min) pela API pública; o atraso é da fonte, não da coleta (1 min).
- Feito: coletor sem dependências lendo `OrderFilled` V2 na Polygon (teste: < 1 s de atraso), rotas autenticadas por `LIVE_INGEST_TOKEN`, tabela `live_fills` (0193), união sem dupla contagem, detecção e aviso imediatos (Realtime). Coleta de 1 min mantida como reserva. R61.

### 2026-11-23 — Ao vivo só da Polymarket, carteira por conta, segundo owner (dono)
- Página da partida: card "Estatísticas ao vivo" da CitoAPI removido; ao vivo = canal Sports da Polymarket (chip "Tempo real" com o canal aberto), odds CLOB e, para a equipe, "Quem está apostando" do coletor. Estatísticas de jogos passados seguem PandaScore/Cito.
- Endereço da Polymarket conectado: só a linha do servidor de cada conta (a cópia no navegador era compartilhada entre contas no mesmo navegador). Conta real da dona (`getTradingStatus`) passa a ser só owner; as demais contas usam o cofre do navegador.
- Migração 0194: cargo owner para uma segunda conta, pedido explícito do dono.
- Correção no mesmo dia (dono): a conta real do servidor não é do cargo owner, é de uma pessoa só (`src/lib/real-account.ts`, `assertRealAccountHolder`). Qualquer outra conta, owner ou admin, opera só com a própria carteira.
- Página da partida sem palpites (dono): saíram a caixa do 7x Bot, o palpite da Arena, o explicador do palpite e a aba Modelo. Os ledgers continuam intactos. Card de odds redesenhado (`live-odds-card.tsx`): times lado a lado, chance pelo preço, barra e destaque quando a odd mexe; mesma fonte CLOB/WebSocket.
- Feed "Operações ao vivo" (dono): toda compra/venda de US$ 20+ aparece sozinha, com animação, na partida, em Fixers › Ao vivo e no Início (equipe). Fonte: `live_fills` (coletor) com `wallet_trades` de reserva, uma linha por carteira por transação (`engine/live-trades.ts`). Realtime: inserção em `live_fills` dispara a releitura; enquete de 15 s como reserva. Nova regra de suspeita: 2+ transações de compra de US$ 150+ no mesmo jogo (`compras_altas_repetidas`, entra em `isSuspicious` e nos avisos).
- Fim do jogo pela Polymarket (dono): quando o evento da Polymarket diz `ended: true` e a PandaScore ainda mostra ao vivo, a partida sai do Início e o cabeçalho mostra "ENCERRADA" com o lado que o mercado fechou (98%+). Só exibição (R52): resultado oficial, liquidação e `winner_team_id` continuam com a PandaScore/gatilho. O feed esconde negócios a 99¢+/1¢− (resgate pós-resultado).
- "Mercados do jogo" (dono): para cada mercado do jogo (série, mapas, total, handicap), dinheiro que entrou em cada lado, % das carteiras de cada lado e os 10 maiores holders de cada lado (cotas líquidas compras − vendas, preço médio). `engine/market-holders.ts` (puro, testado), `readMatchMarkets`, painel na partida, em Fixers › Ao vivo e no relatório. Exibição para a equipe, nunca entrada de palpite.
- Fluxo do dinheiro só com partidas ao vivo (sem as que a Polymarket já encerrou) e atualizado em tempo real (cache 4 s + realtime), com o feed da partida. Sinais reescritos em linguagem simples ("o mercado passou a apostar em X; chance foi de A% para B%"). Radar: ranking de todas as partidas por apostas únicas de US$ 2.000+, maior aposta única e carteiras no mesmo lado (`engine/radar-stats.ts`, testado); a análise técnica antiga ficou recolhida.
- Índice de fix v2 (`engine/fix-score.ts`, `fix-v2`, dono): 8 sinais com pontos e motivo em português — dinheiro no azarão, aposta única de US$ 2.000+, carteiras novas grandes, coordenação (3+ carteiras no mesmo lado em 5 min), preço mexendo nas 2 h antes do jogo, mapa/handicap num lado só, volume alto em tier baixo, várias carteiras trocando de lado. Níveis 0–19 Normal, 20–39 Atenção, 40–59 Suspeita, 60+ Suspeita alta. Mostrado na lista e no card do Ao vivo ("em teste"). O índice antigo (`INTEGRITY_MODEL_VERSION`, snapshots, entradas simuladas, validação) segue intacto; promover o v2 a alertas exige validação contra resultados.
- Índice de fix v3 (dono, "faz isso tudo"): +4 sinais (carteira elite pela API pública v2 da Polymarket, contas criadas juntas pelo `join_date`, aposta contra o placar a 15¢ ou menos ao vivo, histórico do time) e volume relativo ao nível do torneio. Histórico append-only `fix_snapshots` (migração 0195, aplicada), gravado a cada 5 min pelo job de pesquisa; painel "O índice de fix acerta?" (nível máximo × resultado oficial); alerta de "Suspeita alta" no sino e no Telegram. "Mesmo dono" via blockchain ficou de fora: as carteiras da Polymarket são proxies sem dono legível e os depósitos não aparecem na API grátis.
- fix-v4 (calibração pela 1ª leitura real, 23/11 23:07 UTC: 5 de 7 jogos deram "Suspeita alta" no v3): "carteira nova" passa a usar só a idade real da conta na Polymarket (< 14 dias), não o "visto pelo 7x" (coletor recente = quase todas pareciam novas); coordenação = antes do jogo US$ 150+ em 5 min, ao vivo só US$ 500+ em 2 min; troca de lado = 5+ e ≥ 20% das carteiras; volume = 4x a mediana dos jogos ENCERRADOS do mesmo nível. As linhas v3 ficam gravadas como v3.
- Dinheiro esperto + simulação do índice (dono, 2026-11-23, migração 0196 aplicada): entradas de US$ 300+ de carteiras elite viram aviso (sino, popup dourado "Dinheiro esperto", Telegram) e alimentam a aba Fixers › Para seguir (ranking, acertos de série). Simulação `fix-paper-v1`: US$ 10 no lado do dinheiro na 1ª "Suspeita alta", último preço + 1¢, taxa da Polymarket, resultado pelo vencedor oficial; mostrada em "Se você tivesse seguido o índice". Leitura só depois de dezenas de entradas encerradas.
- Reincidentes (dono, 2026-11-24): carteira suspeita por conta própria em 2+ partidas, ou numa partida com Suspeita alta, ganha o selo "reincidente" e entra marcada nos próximos jogos (aviso na 1ª aposta). Só os motivos próprios contam, para o selo não se alimentar sozinho. Perfil da carteira ganha "Histórico de suspeita" (partidas, motivos, valor, lado, índice de fix, quem venceu).
- Correção reincidentes (24/11, logo após publicar): a regra contava jogos em "Suspeita alta" da v3 (que exagerava) e virou 39 de 40 carteiras. Agora só a versão atual do índice conta, e só para quem estava no lado apontado; resultado na hora: 13 reincidentes (5 por 2+ jogos, 11 por jogo de Suspeita alta). Avisos de fix, histórico do time e pico no perfil também passam a usar só a versão atual.
- Coletor parado e jogos travados (dono, 2026-11-24): o pedido de tokens que o coletor faz a cada minuto vira sinal de vida (`shared_cache` `collector-heartbeat-v1`); sem sinal por 5 min = aviso urgente "Coletor em tempo real parado" (sino e Telegram, uma vez por queda) e selo "Coletor parado · atraso de ~4 min" no feed. Série encerrada na Polymarket ou jogo "ao vivo" 12 h depois do início (`isStaleLive`) sai das listas ao vivo de todas as telas do Fixers (quadro `integrity-board-v8`, "sem atualização"); só exibição (R52), a linha de `matches` nunca é alterada.
- Revisão celular/PC (dono, 2026-11-24): o topo vazava 41 px para o lado em todas as telas no celular (selo do cargo e espaçamentos; corrigido); o aviso de boas-vindas dizia "nenhuma ordem real" (agora explica a carteira própria; chave v4 para todos verem uma vez); um índice só: o Início e os avisos (sino/Telegram) usam o índice de fix, o índice antigo de 3 fases continua gravado mas não gera aviso nem aparece como "Índice de suspeita"; textos "wallets" viraram "carteiras"; no PC o painel do índice deixa de ficar espremido.
- Fim do jogo na hora e relatório final (dono, 2026-11-24): a API Gamma guarda cada resposta até ~5 min e a PandaScore fechou o FLXRE x AXE 1 h depois do fim, por isso o jogo "ficava um tempão". Agora a série acaba quando a fonte diz `ended` OU quando um lado já tem os mapas necessários no placar (`seriesOverByScore`), o servidor lê a cada 15 s e o navegador escuta o canal esportivo oficial (um socket por página, pelo `gameId`) e encerra na hora. Quem acabou não some: fica "ACABOU · X venceu · há N min" por 90 min no Fixers e "acabou 2–0" no Início; a primeira vez que o 7x viu o fim fica em `shared_cache` (`pm-ended-first-seen-v1`). Relatório final (`engine/final-report.ts`): vencedor (oficial, ou pela Polymarket rotulado), pico do índice de fix e se o lado apontado venceu, carteiras suspeitas por lado, dinheiro esperto e a simulação; vai para o sino (uma vez por jogo, chave `relatorio:<id>`), para o Telegram quando o pico foi Suspeita ou mais, e aparece no card do jogo e no Relatório completo. Só exibição, nada novo gravado.
- Correção do dono (2026-11-24, "é pra sumir mesmo"): telas ao vivo (Início, Fixers › Abertos) mostram só jogos ao vivo; o que acabou some na hora (canal esportivo) e vai para a aba Partidas: "Acabaram agora" no topo enquanto a fonte oficial não fecha, depois a lista de resultados. Ao clicar, a página da partida mostra o Relatório final do 7x (staff) acima do resto.
- Simplificação estilo HeroFixeds (dono, 2026-11-24: "muita informação, confuso"): card do jogo no Fixers = um "Resumo do 7x" (nível do índice de fix + lado do dinheiro + odds + até 4 motivos), botões, placar, 5 maiores carteiras e 10 últimas operações; mercados/holders, dinheiro por minuto, leitura antiga e os 12 sinais ficam em "Mais detalhes" (carregados só ao abrir). Abas do Fixers: Ao vivo, Alertas, Resultados (antes "Suspeita por partida", agora com o placar do índice e da simulação no topo e as partidas pelo índice de fix), Radar, Carteiras, Para seguir; Fluxo, Sinais e Resumo técnico atrás de "Mais" (rotas mantidas). Início: Partidas + Exigem atenção + feed (saíram 7x Predict, Minha conta, "desde a última visita" e "onde entrou dinheiro"). Página da partida: quem está apostando, últimas 12 operações; mercados e estatísticas antigas sob demanda.
- Jogo travado MASONIC x Esport Academy Copenhagen (dono, 2026-11-24, "conserta isso"): "ao vivo" desde 21/11 1–1 porque a PandaScore nunca fechou a partida (a releitura por id não devolvia status utilizável). Resultado real conferido em duas fontes públicas independentes (DOFRAG e Ensigame): EAC venceu 2–1. Corrigido no banco com aprovação do dono: status finished, placar 1–2, source_url = DOFRAG, fetched_at da correção; o vencedor saiu do gatilho `matches_derive_winner` (R05). Sem palpite, pick da Arena ou mercado ligado; a sombra do Elo liquida pelo fluxo normal (R19). Para não repetir em silêncio: `liveUnresolved` no retorno do refresh ao vivo (vai ao log de sync, R49).
- Retorno de um amigo do dono (2026-11-24): (1) em jogo de tier 1 os avisos na tela não paravam e tampavam a parte de baixo. Agora (`engine/notice-throttle.ts`) os movimentos do mesmo jogo viram UM aviso, cada jogo aparece no máximo a cada 10 min, no máximo 2 avisos por leva, aviso menor no canto de cima por 8 s, botão "Silenciar 1 h" e escolha em Ajustes (todos / só importantes = elite ou US$ 1.000+ / desligados). O sino e Alertas continuam recebendo tudo. (2) "Seguir carteira" só existia no perfil da carteira: agora o "⋯" ao lado de qualquer carteira (feed, mercados, radar, maiores carteiras, para seguir) abre seguir, marcar como suspeita, análise no 7x e perfil na Polymarket.
- Copytrade em Estocolmo e aposta pelo site (dona, 2026-11-24): (1) bot `services/copytrade/bot.mjs` no servidor dela, 24 h, copia as carteiras seguidas no Bitcoin 5 min; fontes: canal de negociações em tempo real da Polymarket (RTDS) e a blockchain como reserva; chave só em `/etc/7x-copytrade.env`; modo teste por padrão; ordem real só com LIVE_MODE=live + "Ordens reais" + "Copytrade real" + geoblock liberado; cada cópia gravada em `real_orders` (executor `vps`, migração 0197). O site vira só configuração/registro (`/api/public/exec/*`, token do coletor); a cópia de 1 min pelo site fica desligada quando o executor é o servidor. Limites de teste escolhidos pela dona: US$ 2/ordem, US$ 10/dia, origem ≥ US$ 20. (2) Aposta manual: odds da série, "Apostar neste jogo" (todos os mercados) e "Apostar" no feed abrem um bilhete que manda a ordem do NAVEGADOR de cada usuário com a chave do próprio cofre (R58 opção B), checando os limites dele no servidor e o geoblock do navegador; saldo da própria carteira no topo do site.
- Apostas pela conta real via Estocolmo e BET de um clique (dona, 2026-11-24): o bilhete e o "Bet" do aviso de carteira suspeita mandam a ordem da conta real (só a titular) pela fila do servidor de Estocolmo (executor vps; modo teste recusa com o motivo); os outros usuários continuam pelo cofre do próprio navegador (sem custódia de chave de usuário e sem driblar o bloqueio por país). Página da partida: todos os mercados do jogo no centro, estilo Polymarket (lado + ¢ + odd, um clique abre o bilhete); movimentações iguais. Aviso de carteira suspeita: linha BET com a odd do lado que a carteira comprou (token de `live_fills`) e botões US$ 1/2/5/10 que mandam na hora; contagem pausa com o mouse em cima. Saldo do topo: para a titular, o saldo informado pelo servidor de Estocolmo.
- Site fechado com aprovação (dona, 2026-11-24, migração 0198): conta nova nasce "pending" (gatilho em auth.users) e só vê a página /aguardando até a dona aprovar em Administração › Aprovações (só dona, `assertOwner`); o pedido vira aviso urgente no sino. A trava vale no servidor: todas as funções passam por `src/lib/approved-auth.ts` (aprovação + login). As 4 contas existentes foram aprovadas. Aviso por e-mail não foi ligado (dona escolheu só site + sino; sem serviço novo). Chaves de outros usuários no servidor: recusado (custódia + driblar bloqueio por país); cada um segue com o cofre do próprio navegador.
- Apostar qualquer valor e todos os mercados do jogo (dona, 2026-11-24): (1) aposta manual sem limite de valor (`guardOrder` e `reserveMyOrder` aplicam limites só a `source = "copytrade"`; `spentTodayCents`/`spentToday` contam só cópias), porque o limite por ordem é também o tamanho de cada cópia e não pode subir junto; (2) bilhete limpo: valores rápidos US$ 5–100 e campo livre, um estado curto no botão no lugar dos avisos; (3) "Mercados do jogo" lista todo o evento da Polymarket (série, cada mapa, total de mapas, handicap) pela leitura pública do evento na Gamma (`polymarket/event-markets.ts`, cache 20 s); (4) navegação: "Início" vira "Ao vivo" com sinal vermelho piscando e "Partidas" vira "Histórico".
- Caixa de posições abertas (dona, 2026-11-24): `features/operations/position-dock.tsx` mostra as posições abertas de CS2 da PRÓPRIA conta (endereço público: o da conta real vindo de Estocolmo para a titular; o do cofre para os demais), lidas da Data API v2 pública a cada 5 s, com placar oficial da Polymarket (Gamma, `parseCs2Score`), cotas, preço médio→atual, odd, valor e resultado; "Comprar mais" usa o mesmo bilhete das odds e "Vender tudo" vende ao melhor lance −2¢ (Estocolmo para a titular, cofre do navegador para os demais; `sellFak`). Arrastável no site (posição salva no navegador), minimizável e "Fixar na tela" numa janela sempre por cima (Document Picture-in-Picture, Chrome/Opera/Edge). Só exibição e ordens do próprio usuário; nada é gravado além das ordens já registradas.
- Índice de fix v5 e avisos ocultáveis (dona, 2026-11-24): ver R63 (6 passos, limites por nível, profissional atenua, regra de 2 evidências, pontos em vez de "/100"). Em Fixers › Ao vivo, botão "Ocultar avisos" (lembrado no navegador). Próximos passos combinados: chance pelo placar x chance pelo preço ao vivo (em teste) e o normal de cada jogador pela FACEIT antes do jogo, conferido ao fim de cada mapa.
- Placar × preço ao vivo (dona, 2026-11-24, em teste): `engine/live-win-prob.ts` calcula a chance da série só pelo placar oficial (mapas + rounds; MR12, prorrogação em blocos de 6 com reinício no 3-3), partindo da força antes do jogo (preço de abertura convertido em taxa por round por bisseção; 50% sem preço) e compara com o preço ao vivo (asks normalizados): alinhado < 10 pontos, leve 10–19, forte ≥ 20. Quadro "Placar × preço" no acompanhamento ao vivo. Só exibição (R52): não entra no índice nem em palpite; gravar e validar antes de qualquer uso (próximo passo).
- Placar × preço gravado (dona, 2026-11-24, migração 0199 aplicada antes do deploy): `score-price.server.ts` grava, a cada rodada do job de pesquisa (5 min), uma linha por jogo ao vivo em `score_price_snapshots` (append-only): placar oficial do evento (Gamma, orientado pelos times como o cartão ao vivo), preço da série (livro CLOB), chance pelo placar a partir do preço de abertura e a divergência. Avaliação apenas; leitura pré-registrada: após 150 jogos com divergência forte (≥ 20 pontos), medir se o lado do preço venceu mais do que o placar previa (Brier e acerto, IC 95 %); só então pode virar sinal do índice (versão nova).
- Jogadores pela FACEIT (dona, 2026-11-24, em teste): `engine/player-form.ts` + `player-form.server.ts` + painel "Jogadores (FACEIT)" no card do Fixers. Para jogos com escalação FACEIT observada (ESEA/CCT): o normal de cada jogador (mediana das últimas 20 partidas FACEIT, cache 12 h) e, quando a FACEIT publica cada mapa, a linha de cada jogador contra o normal (muito abaixo: K/R ≤ 55 % e ADR ≤ 60 % do normal; precisa de 8+ partidas de base). 2+ jogadores do mesmo time muito abaixo no mesmo mapa ficam destacados. Só exibição; não entra no índice antes de validação. A FACEIT só publica as linhas por jogador ao fim de cada mapa (não há dado por jogador ao vivo numa fonte gratuita).
- Robô do Telegram com menu (dona, 2026-11-24): `/start` abre um menu com botões para escolher os tipos de aviso (fix, relatório, carteiras, entradas simuladas, ordens reais, sistema, contas novas), o nível (só urgentes / + importantes / tudo) e pausar 1 h ou 8 h; `/status` mostra jogos ao vivo, coletor e robô de ordens; `/pausar` pausa 1 h. Webhook `/api/public/telegram/webhook` com segredo derivado do token (cabeçalho do Telegram), registrado pelo botão "Ativar robô (menu + teste)" em Operações; responde só ao chat da dona (TELEGRAM_CHAT_ID). Preferências numa linha de `shared_cache` (`telegram-prefs-v1`); `sendTelegramAlerts` filtra por elas.
- Operações simplificada (dona, 2026-11-24): a aba da conta real mostra o nome do usuário logado (não "Conta do 7x") e só o botão "Apostas reais (manual)", sem limites (um clique liga, atualização otimista); o botão do copytrade real e os limites das cópias foram para a aba Copytrade; os avisos de carteira têm valores rápidos (US$ 5/10/25) e campo para digitar qualquer valor; a aposta manual não usa mais o preço máximo das cópias.
- Contas dos amigos no mesmo robô de Estocolmo (dona, 2026-11-24, opção 2, amigos de acordo): ver R66 nas regras detalhadas. Robô 1.1.0: par de chaves RSA próprio, abre as chaves trancadas, saldo por conta, ordem manual com a conta de quem pediu (`requested_by`). Site: `server-accounts.server.ts`, `getMyServerAccount`/`saveMyServerKey`/`removeMyServerKey`/`setMyServerManual`, `ServerAccountCard`; `getBetRoute` e `placeOrder` aceitam contas do robô; `getRealOrder` só devolve a ordem ao dono dela.
- Conta nova da Polymarket ("deposit wallet", 2026-11-24): a ordem da dona foi recusada com "maker address not allowed, please use the deposit wallet flow". A biblioteca oficial (clob-client-v2 1.3.1) assina essas contas como tipo 3 (POLY_1271). Robô 1.2.0 e o cofre do navegador: se a Polymarket pedir o fluxo deposit wallet, a conta muda uma vez para o tipo 3 e a mesma ordem é reenviada; o cartão "Minha conta no servidor" ganhou a opção "Conta nova"; migração 0201 (aplicada antes do deploy) só amplia o CHECK de `signature_type` para 0-3 em `user_wallet_vaults` e `server_account_keys`, sem mexer em linhas.
- Mercados encerrados e mercados irmãos (dona, 2026-11-24): o jogo costuma ficar ligado só pelo mercado da série, então os mapas nem apareciam. `event-sibling-links.server.ts` liga, a cada 5 min (passo da coleta de carteiras), os outros mercados do MESMO evento Gamma de um mercado já verificado do jogo (append-only, `ignoreDuplicates`, nunca tira um mercado de outro jogo). No painel "Mercados do jogo", o mercado encerrado continua no filtro ("· encerrado") e mostra "Mapa N encerrado · vencedor X" e o volume total, lidos da Gamma (`marketStatusOf`, vencedor só com preço liquidado >= 99¢ num mercado que não aceita mais ordens; cache compartilhado de 30 s). Só exibição.
- Histórico das operações por jogo (dona, 2026-11-24): em um jogo, "Últimas operações" lê todas as operações do jogo (não só as últimas 3 h, até 600). Os mercados encerrados continuam no filtro com "· encerrado" e, quando escolhidos, mostram "Mapa N encerrado · vencedor X", o dinheiro que entrou e o histórico de quem comprou (sem o botão Apostar). A lista também fica na página da partida depois do fim. Só exibição.
- Caixa de posições fixável em mais navegadores (dona, 2026-11-24): sem Document Picture-in-Picture (só Chrome/Edge), o botão "Fixar" desenha as posições (placar, odd, valor, resultado, a cada 1 s) num canvas transmitido para um vídeo mudo em Picture-in-Picture, que fica por cima de tudo; só leitura, comprar/vender continuam no site. Sem nenhum dos dois, o botão explica que o navegador não permite.
- Idade real da conta (dona, 2026-11-24): fix-v6, ver R63 nas regras detalhadas. Fixers: jogos com alerta (Atenção ou mais) no topo, depois ao vivo, depois por horário.
- Foto e nome para todas as contas (dona, 2026-11-24): Ajustes ganhou a foto (mesmo envio do menu) e o nome aceita qualquer texto; o apelido das listas é a versão simples do nome (sem espaço nem acento). A primeira foto cria o perfil se a conta não tinha. Migração 0202 (aplicada antes do deploy) tira a espera de 7 dias entre trocas de apelido; o resto da guarda continua (nomes reservados e ofensivos).
- fix-v7 (dona, 2026-11-24): jogo parelho com o dinheiro de antes do jogo de um lado só passa a contar (ver R63). Caixa de posições: placar pelo canal ao vivo de esportes da Polymarket (segundos), não só pela Gamma (cache de até 5 min).
- Robô 1.2.1 (dona, 2026-11-24, venda demorou ~15 s): a conta que a Polymarket pediu como "deposit wallet" fica gravada em /var/lib/7x-copytrade/deposit-wallets.json e já começa no tipo 3 depois de reiniciar (sem a tentativa recusada, a nova chave de API e o reenvio); o log da ordem manual mostra o tempo em ms.
- Ordem manual quase instantânea (dona, 2026-11-24, "5 segundos é muito"): robô 1.3.0 mantém uma requisição aberta em /api/public/exec/wait (long-poll de até 20 s, checagem a cada 300 ms); a ordem chega já reservada (eligible -> submitted) na mesma resposta, sem a espera de 2 s nem a ida extra do claim; o config pesado passa a cada 10 s; o site lê o resultado a cada 200 ms. Caixa de posições: placar pelo gameId oficial no canal de esportes (as mensagens não trazem slug, por isso não atualizava) e preço pelo canal da CLOB (melhor oferta de compra = valor de venda agora); quando fixada, usa um canal de esportes próprio que não pausa com a aba escondida (R52: um socket a mais só enquanto fixada).
- Tudo mais rápido (dona, 2026-11-24, "milissegundos", medido antes e depois): coletor 2.0.0 com assinatura em tempo real na Polygon (0,6 s depois do bloco; antes ~3 s); caminho rápido dos avisos (`fast-alerts.server.ts`: carteira marcada/seguida/reincidente e elite avisadas no momento em que a aposta chega, mesmas chaves do caminho completo, Telegram logo em seguida; antes ~54 s e ~2 min); a aposta nova entra na lista "Últimas operações" direto da linha do Realtime (`mergeLiveRow`), sem esperar a releitura; o sino roda as consultas em paralelo, sem a consulta de 5.000 linhas que não era mais usada, e compartilha 4 s a parte igual para toda a equipe; "é admin?" lembrado 60 s por servidor (só o sim; tirar o cargo vale em até 1 min).
- Limites tirados (dona, 2026-11-24, "tire todos os limites, de uma forma que não quebre"): a API do banco entrega no máximo 1 000 linhas por pedido e várias leituras pediam mais de uma vez (cortavam sem avisar): agora `fetchAllRows` (db-pages.server.ts) lê página a página até o fim, com teto de segurança de 500 mil só contra laço sem fim. Aplicado em: apostas on-chain de cada jogo (21 jogos tinham mais de 1 000), apostas da API (teto 20 mil -> sem teto prático), lista de operações do jogo (jogo inteiro, todas), reincidentes (2 397 eventos, só 1 000 contavam), total de US$ de 24 h da página inicial (~25 mil linhas), links de mercado (vão passar de 1 000 com os mapas ligados), sino (todos os eventos da janela e todas as marcações de lido), validação do índice. Telas: lista de operações, carteiras e mercados do jogo mostram tudo com "Mostrar mais"/"Ver todos" em vez de corte fixo; detecção de avisos passa por todos os jogos com aposta nova (antes os 25 primeiros). Mantidos de propósito: cotas e regras de serviços externos (Liquipedia 4 pedidos, OddsPapi e CitoAPI grátis, limite de pedidos da Polymarket), limites de dinheiro do copytrade (decisão da dona, ajustáveis na aba Copytrade) e prazos de segurança (20 s por rodada de detecção).
- Avisos por comportamento rápidos (dona, 2026-11-25, "menos de 1 segundo"): na chegada da aposta, `detectWalletMatchEvents` roda também restrita às carteiras que acabaram de apostar (todo o histórico delas no jogo, mesmas regras e chaves do cálculo completo: troca de lado, saída antes do jogo, compras altas repetidas, conta nova + aposta grande), em paralelo com o caminho rápido de carteiras conhecidas/elite; um envio de Telegram logo depois; o cálculo completo continua em seguida. Antes esses avisos levavam ~4 min (mediana).
- Velocidade rodada 3 (dona, 2026-11-25): apostas antes do bloco na lista "Últimas operações" pelo canal público da bolsa (CLOB `last_trade_price`, 0,4-1,2 s antes do bloco, sem carteira; a linha "confirmando…" sai quando o fill on-chain do mesmo token e tamanho chega ou em 20 s; só exibição, nunca gravada nem usada em aviso). O canal RTDS de atividades foi medido e descartado: chega 0,5-1,7 s depois do bloco. Sino carregado depois da primeira pintura (navegador ocioso, até 1,5 s). Página inicial: números guardados prontos no cache compartilhado (atualização em segundo plano a cada 60 s) e entregues junto com a página (loader, no máximo 1,5 s de espera). Limpeza: 7 arquivos sem nenhuma referência removidos (explicador de palpite, painel de palpite da Arena, cartão do ledger de ML, hook use-mobile, funções de servidor ai-identity, ai-pick-explainer e pandascore-title); `scripts/`, arquivos gerados pelo Lovable e dependências do package.json mantidos. O pacote do site não mudou (216 arquivos JS, 3,46 MB): arquivo sem uso nunca ia para o navegador.
- Velocidade rodada 4 (dona, 2026-11-25): página inicial com os números dentro do HTML gerado no servidor (loader com no máximo 1,2 s de espera no servidor; no navegador nunca segura a página) e terminal a 90 ms por linha; "Últimas operações", "Quem está apostando" e "Mercados do jogo" no cache compartilhado entre servidores com entrega imediata do último resultado e recálculo em segundo plano (antes só memória do próprio servidor, quase sempre vazia); as apostas novas continuam chegando pelo Realtime.
- Velocidade rodada 5 (dona, 2026-11-25, autorizou guardar dados da equipe no navegador): lista de operações, quem está apostando, mercados do jogo, sino, carteiras elite e faixa de atraso passam a usar o cache salvo no navegador (R32: preso ao id do usuário, apagado ao trocar de conta, 24 h), então abrem na hora com o último resultado e atualizam por trás; a marcação de carteira suspeita continua sem cache. A leitura das apostas de 24 h da página Alertas (~25 mil linhas, 4,7 s por pessoa) passa a ser compartilhada entre a equipe (15 s, entregue na hora e atualizada em segundo plano). Gerar no servidor a primeira tela de Fixers/Ao vivo/Operações ficou para depois: com o cache do navegador só ajudaria na primeira abertura de cada navegador.
- Primeira abertura da partida (dona, 2026-11-25; antes 6-15 s): a lista "Últimas operações" chega primeiro com as apostas mais recentes (últimas ~3 000 linhas, 300 operações) e "Mostrar mais"/"Mostrar o jogo inteiro" busca o jogo todo (nada fica de fora; o volume do mercado encerrado aparece com o jogo inteiro); "Quem está apostando" não espera mais as idades de conta da Polymarket (até 40 consultas): elas rodam em segundo plano e aparecem na leitura seguinte, segundos depois.
- Organização do GitHub (dona, 2026-11-25): README reescrito para o 7x Intelligence; removidos 4 workflows de verificação única de branches antigas (radar-market-label-checks, terminal-friendly-ux, terminal-market-link-checks, wallet-detection-checks); o CI perdeu o gatilho `pull_request` de uma branch de refactor antiga e roda só no push em `main`; nomes dos workflows padronizados ("7x · …"); 41 relatórios sem referência foram para `docs/historico/`; bytecode Python saiu do repositório e entrou no `.gitignore`. Nenhum comportamento do site muda.
- Menu enxuto e contagem de uso (dona, 2026-11-25, "o site tem muita coisa que os usuários nem usam"; opção 3: cortar o óbvio e medir o resto): o 7x Predict (4 páginas de um bot pausado) e o "Resumo técnico" saíram do menu, com as rotas mantidas; redirecionamentos para `/painel` passam a ir para `/inicio`. Nova tabela `page_views` (migração 0203, aplicada antes do deploy) conta cada página aberta por conta aprovada; em 7 dias (até 2026-12-02) a leitura por página decide o que mais sai do menu ou é juntado (Radar, Carteiras, Para seguir, Fluxo, Sinais).
- Rastreamento a partir de US$ 100, fim de "compras altas repetidas" e avisos no Windows (dona, 2026-11-25): ver R68. Mudança de comportamento dos alertas: carteiras com só "compras altas repetidas" deixam de ser suspeitas e de contar como reincidentes; o índice de fix não usava essa etiqueta (versão continua `fix-v7`).
- Elite manual, regra de insider rigorosa, pop-up sem Tier S e "Resultados do dia" (dona, 2026-11-25): ver R69. O índice de fix passou a `fix-v8` (o redutor "elite" agora usa só a lista da dona); a validação recomeça do zero na versão nova. O robô de Estocolmo e o serviço polyshadow-a da dona não foram tocados.
- Achado do relatório do dia (2026-11-25): em 24/11, pelo pico do índice (que pode ser ao vivo ou depois do resultado) o "lado do dinheiro" acertava 29 de 35 (83%) e a simulação dava +58%; pela leitura no minuto do início (sem retrovisor) acertou 10 de 19 (53%), alertas 4 de 6 e a simulação deu −10%. O relatório usa só a leitura pré-jogo. A validação antiga do índice (`readFixValidation`, pico x vencedor) tem o mesmo viés e deve ser lida com isso em mente.
- Elite compartilhada, candidatas e elite como referência de suspeitos (dona, 2026-11-25): RN01, skippydev e 0x7763… adicionadas à elite a pedido da dona; lista aberta a qualquer conta aprovada (muda para todos); candidatas só como sugestão; `com_elite` e `perfil_elite` entram como famílias fortes da regra de insider (continua exigindo 3 famílias e US$ 300+). Pop-up de posição: fechar vale entre páginas e recargas, e mercados já decididos (≤1¢ ou ≥99¢) saem da caixa.
- Palpite do bot do monitor `fix-bot-v1` e aba Resultados (dona, 2026-11-25, "o bot analisa todas as partidas ao vivo e manda alerta para betar, conta como palpite dele, ROI com unidade de US$ 100, com o porquê e a análise no final"): ver R71. Regra pré-registrada antes de qualquer resultado: primeira "Suspeita alta" (pré ou ao vivo) → US$ 100 no lado do dinheiro, preço + 1¢, taxa taker, teto 95¢. Leitura honesta exigida pela dona: acerto sempre ao lado da chance que o mercado dava (vantagem em pp), nada relido com regra nova. Comparativo HeroFixeds: 88% de acerto com odd média 1,34 (mercado já dava ~75%), +13 pp em 41 sinais.
