# Rentabilidade do 7x: diagnóstico, causas e regra financeira fin-v1 (2026-11-14)

Missão da dona: priorizar lucro líquido sem perder os palpites. Tudo aqui é **simulação**: nenhuma ordem, carteira ou dinheiro. A Polymarket é só preço de referência (bloqueada no Brasil, R46). Consultas somente leitura em `scripts/research/rentabilidade-fin-v1.sql` e `scripts/research/placar-populacoes.sql`. A regra é aplicada pelo código da produção em `scripts/research/rentabilidade-fin-v1.ts`.

## 1. A perda confirmada

**População.** São os palpites oficiais (`kind = recorded_model`, bases model/moderate/consensus/ml/ensemble/lean) já decididos (won/lost), com odd gravada (`reference_odds > 1`) e probabilidade numérica gravada antes do jogo. É a P5 de `placar-populacoes.sql`, somada às inclinações p11 (nenhuma decidida ainda): **67 palpites**, de 03/11 a 14/11 (recorded_at).

**Custo e stake.** Stake fixa de 1 unidade na melhor oferta gravada no registro (ask). "Líquido" desconta a taxa de taker da Polymarket para esportes, 0,05 × p × (1 − p) por share. A taxa foi conferida em 14/11 nas duas fontes:

- a documentação oficial (docs.polymarket.com/trading/fees, tabela "Sports");
- um mercado CS2 ao vivo (moneyline `cs2-omega1-is-2026-11-15`, campos `feesEnabled: true`, `feeSchedule.rate 0.05`, `exponent 1`, `takerOnly`, `feeType sports_fees_v3`).

A Polymarket não cobra depósito nem saque. Rebates de taker foram ignorados (leitura conservadora).

| Leitura | n | Vitórias | ROI bruto | ROI líquido | Unidades líquidas |
|---|---|---|---|---|---|
| Todos | 67 | 38 (56,7%; IC95 44,8–67,9%) | −20,3% | **−21,5%** (IC95 −38,5% a −4,2%) | **−14,39** |
| Antes de 11/11 11h | 27 | 16 | −19,3% | −20,4% | — |
| Janela do defeito do dataset do ML (11/11 11h a 14/11 19:18Z) | 40 | 22 | −21,1% | −22,2% | — |
| Depois da correção (coorte pós-correção, r6) | 0 decididos | — | — | — | — |

O "−18,8% em 64 palpites" relatado antes é a mesma conta **bruta**, num instante anterior (3 palpites a menos decididos).

**Por base e revisão.**

- Por base:
  - validado: 26 palpites, 19 vitórias, ROI −5,2% bruto e −6,3% líquido;
  - consenso: 8 palpites, 5 vitórias, ROI −10% bruto e −11,3% líquido;
  - ML: 27 palpites, 12 vitórias;
  - ensemble: 3 palpites, 1 vitória;
  - moderado: 3 palpites, 1 vitória.
- ML por revisão: r3 7/13, r4 1/3, r5 2/6, sem revisão 2/5.
- Nenhum palpite r6 nem inclinação p11 está decidido ainda.

**Preço de decisão contra o fechamento.**

- CLV líquido contra o fechamento oficial (R47, `closingFromTicks`), em 56 palpites com fechamento: **−6,5%** (IC95 −10,0% a −3,4%).
- O mercado andou contra o palpite depois do registro, de forma sistemática.
- Este é o sinal mais forte da amostra: o intervalo não inclui zero.

**Simulação contra execução real.** Não existe execução real. Todo número é simulado no ask gravado, com stake fixa de US$ 10 por unidade.

## 2. Rastreamento de uma amostra (previsão → time → mercado → preço → hora → custo → resultado → fechamento)

| Registro | Base, p do lado | Mercado e preço no registro | Custo / livro | Resultado | Fechamento (lado) | Leitura |
|---|---|---|---|---|---|---|
| 12/11 22:03 → jogo 13/11 22:00 | ML 61,5% | série `cs2-…`, ask 0,21 (odd 4,76), preço justo ~0,20 | 8,78 shares = US$ 1,84 no ask | perdeu | 0,115 | ML da janela do defeito; 42 pp acima do mercado = erro do modelo, não valor |
| 14/11 15:00 → jogo 14/11 18:00 (início real 19:05) | ML 78,7% | ask 0,29 (odd 3,45), justo ~0,28 | US$ 196 no ask, spread 2 c | perdeu | 0,275 | 51 pp de divergência; ML ainda pré-correção |
| 14/11 06:03 → jogo 14/11 09:00 | ML 71,6% | ask 0,62 (odd 1,61), justo 0,615 | US$ 211, spread 1 c, taxa 1,9% da stake | ganhou | 0,725 | única com tudo certo: CLV líquido +14,8% |
| 11/11 23:39 → jogo 12/11 09:00 | ML 81,6% | ask 0,84 (odd 1,19) | 5 shares = US$ 4,20 | ganhou | 0,795 | ganhou só +0,18 líquido por unidade; o ponto de equilíbrio pede 85% de acerto |
| 03/11 03:14 → jogo 03/11 18:00 | validado 51,2% | odd 6,25, **sem cotação congelada** | desconhecido | perdeu | — | registro antigo, sem como verificar preço nem identidade |

O que foi conferido e não tem defeito:

- **Orientação** (time do tick contra o time escolhido): correta.
- **Odd:** é 1/ask da melhor oferta com pelo menos 5 shares (`decimalOdds`).
- **Mercado:** sempre o de série (moneyline `cs2-…`), nunca o de mapa.
- **Frescor:** cotação de no máximo 5 min (`verifiedPolymarketMarket`).
- **Reagendamentos:** seguem a R16/R47.

## 3. Causas quantificadas (mesmos 67 palpites, unidades brutas da medição anterior quando indicado)

| Causa | n | Resultado | Situação |
|---|---|---|---|
| Odd abaixo de 1,60 (média 1,327) | 42 | 28 vitórias (66,7%), ROI líquido −15,4%, −6,47 u | Estrutural: com odd 1,33 e a taxa, o equilíbrio pede ~76% de acerto. **Fora da estratégia financeira (fin-v1).** |
| Odd ≥ 2,00 | 8 | 0 vitórias, −8 u | Divergência de 16 a 50 pp; 5 eram ML, 3 deles da janela do defeito. **Barrado pela divergência e pela margem.** |
| Divergência modelo–mercado > 15 pp | 16 | 7 vitórias, −6,09 u bruto | **Barrada (fin-v1).** |
| Liquidez no ask < US$ 25 | 37 | 18 vitórias, −10,68 u bruto (≥ US$ 25: 22, 17 vitórias, +1,52 u) | Livro que não aceita a stake: **barrado abaixo de US$ 10**. US$ 25 fica na grade. |
| Spread > 5 c | 25 | −5,66 u bruto | **Barrado (fin-v1).** |
| Sem cotação congelada no registro | 8 | −4,47 u bruto | Registros de 03/11, anteriores à cotação congelada: **sem verificação = sem entrada**. |
| ML na janela do defeito do dataset | 21 | 9 vitórias, −8,05 u bruto | Corrigido (PR #221, r6). |
| Registro cedo (antecedência > 12 h) | 30 | ROI −26% bruto | Corrigido pela p9 (grava só a partir de T-3h). |
| Superconfiança do modelo | — | p médio acima do acerto nas odds altas; o mercado andou contra (CLV −6,5% líquido) | Não há correção validada (β = 0). A fin-v1 tira 3 pp da probabilidade e limita a divergência. |

## 4. Defeitos de métrica corrigidos (com regressão)

1. **"CLV médio · só admin" (histórico)** tinha três problemas:
   - usava um fechamento próprio (meio do livro bruto do último tick antes do jogo, sem a janela de 30 min, sem tirar a margem);
   - não descontava a taxa;
   - tinha um teto de 5 000 linhas que podia cortar jogos.

   Isso viola a R47 e a regra do engine ("um fechamento só"). Agora usa `loadMarketCloses` (R47) e `clvNet`, com o rótulo "CLV líquido médio (fechamento oficial)". Teste: `src/lib/clv-r47-unified.test.ts`.
2. **"CLV do movimento" (painel de qualidade)** era movimento de linha, de meio a meio do livro, apresentado como CLV, com a frase "bateram o fechamento". Agora o bloco se chama "Movimento da linha … com a linha a favor" e explica onde fica o CLV de verdade (mesmo teste).
3. Conferido sem defeito:
   - a taxa usada é a oficial;
   - o ROI dos membros não aparece (o histórico não tem stake, mostra "Indisponível"; R24);
   - os portões de amostra pequena já exigem n mínimo: placar de mercado, recorte de 85% v1.1 (PR #223), ledger de papel com 150 apostas.

## 5. Regra financeira fin-v1 (pré-registrada antes de qualquer resultado prospectivo)

`src/lib/engine/financial-eligibility.ts`, congelada em `pregame_opinions.inputs.financial` no momento do registro, com o preço desse momento e nunca um preço posterior, o fechamento ou o resultado. O palpite continua sempre; "sem entrada" nunca apaga o palpite.

**Entrada só com TODOS os critérios:**

1. Palpite qualificado: validado, moderado, consenso, ML ou ensemble. A inclinação p11 nunca entra, porque é palpite de baixa confiança.
2. Probabilidade numérica e calibrada do lado escolhido. Sem p, não há EV.
3. Mercado de série verificado (`verifiedPolymarketMarket`), com início a até ±6 h do jogo (tolerância da R16).
4. Odd executável (1/ask) ≥ **1,60** (decisão da dona). Odds de 1,10 a 1,20 ficam fora.
5. Spread ≤ 5 c (`BET_MAX_SPREAD`) e US$ 10 (stake fixa) cabendo no melhor preço, sem slippage.
6. Distância do modelo ao preço justo sem margem ≤ 15 pp (`MAX_DIVERGENCE`). Acima disso é tratado como provável erro, não oportunidade.
7. EV líquido da taxa positivo mesmo tirando 3 pp da probabilidade (incerteza de calibração): (p − 0,03) / (ask + taxa) − 1 > 0.

**Parâmetros:** vêm das constantes que já existiam (ledger de papel, R16), mais o mínimo de 1,60 da dona. Nenhum foi ajustado com resultado.

**Grade pré-registrada** (8 células, gravada em cada veredito e nunca exibida): margem {3, 5} pp × divergência máxima {15, 10} pp × US$ no ask {10, 25}. A primária é `b3-d15-l10`.

**Na tela:** o primeiro chip do `ValueBadge` mostra "entrada (simulação) @ odd · EV líq." ou "sem entrada: motivo". Todos os motivos ficam no título. Continuam no máximo 3 chips (R14). Registro sem veredito mantém o chip "EV de mercado".

## 6. Antes e depois, mesma população (DESCRITIVO: estes palpites já tinham sido examinados; não é teste)

| Mesmos 67 palpites | Entradas | Vitórias | ROI líquido | Unidades | CLV líquido |
|---|---|---|---|---|---|
| Apostar em todos | 67 | 38 | −21,5% (IC95 −38,5 a −4,2) | −14,39 | −6,5% (IC95 −10,0 a −3,4; n = 56) |
| Entradas fin-v1 (`b3-d15-l10`) | 2 | 2 | +65% (n = 2, sem valor estatístico) | +1,30 | +6,3% (n = 2) |
| Só os 48 avaliáveis (cotação gravada e outro lado no registro): todos | 48 | 30 | −11,5% (IC95 −32,0 a +8,2) | −5,54 | −4,3% (IC95 −7,8 a −1,2) |

- **Motivos de rejeição** (os 65 sem entrada; um palpite pode ter vários):
  - EV abaixo da margem: 44;
  - odd < 1,60: 42;
  - divergência: 36;
  - livro raso: 34;
  - spread: 30;
  - sem cotação verificável: 8.
- **Grade:** 0 a 2 entradas por célula; todas com "amostra insuficiente".
- **Faixas de odd (todos os palpites, ROI líquido):**
  - abaixo de 1,60: −15,4% (n = 42);
  - 1,60–1,80: +11,1% (n = 12, IC95 −31,7% a +53,3%);
  - 1,80–2,00: −24,9% (n = 5);
  - 2,00–2,50: −100% (n = 2);
  - acima de 2,50: −100% (n = 6).

**Resultado honesto:**

- Apostar em todo palpite é **negativo**, com o IC95 do ROI e do CLV abaixo de zero.
- A fin-v1 é **inconclusiva**: 2 entradas não provam nada.
- **Não há entrada financeira validada.** Os palpites continuam.

## 7. Protocolo prospectivo (a coorte que vale)

- **Coorte:** `pregame_opinions` com `inputs.financial.version = 'fin-v1'`, gravados a partir do deploy desta regra (horário no diário). Os 67 palpites acima nunca entram no teste.
- **Leitura:** pelo painel de qualidade (admin), bloco "Estratégia financeira fin-v1", com `engine/financial-metrics.ts`:
  - stake fixa de 1 u, valores líquidos da taxa e fechamento R47;
  - WinRate com IC95, ROI líquido com IC95, CLV líquido com IC95;
  - odd média, taxa média, drawdown, maior sequência de derrotas e cobertura.
  - A comparação é com todos os palpites com odd **da mesma coorte** (mesmos jogos).
- **Ritmo esperado:** ~3–4% dos palpites viram entrada (2 de 48 avaliáveis), ou seja, meses até 150 entradas.
- **Olhadas intermediárias, só de dano:** com 50 e 100 entradas decididas, se o limite superior do ROI líquido (nível Bonferroni 99,375%) ficar abaixo de zero, a leitura é "negativo". A proposta de suspender o chip vai para a dona; nada muda sozinho.
- **Confirmação:** com 150 entradas decididas e com fechamento (R46, `EVIDENCE_MIN_N`), "positivo" exige o limite inferior do IC95 do ROI líquido E do CLV líquido acima de zero. Abaixo disso é "inconclusivo" ou "negativo".
  - As 8 células da grade são lidas com Bonferroni (α = 0,05/8). Nenhuma vira regra exibida sem decisão da dona e nova versão.
- **Mudanças:** qualquer parâmetro novo é `fin-v2`, com nova coorte e sem reaproveitar a anterior.

## 8. Pendências exatas

1. Ler a taxa de cada mercado na Gamma (`feesEnabled`, `feeSchedule`) em vez da constante conferida. Hoje são iguais (0,05, expoente 1); se a Polymarket mudar, o veredito usará a taxa antiga até isso entrar.
2. Profundidade além do melhor preço: só o tamanho no ask é conhecido. A stake fixa de US$ 10 precisa caber nele; stakes maiores não foram simuladas.
3. Superconfiança do ML/Elo nas odds altas: nenhuma correção validada (β = 0). Só a coorte r6 pós-correção vai dizer se o ML melhorou.
4. Coorte p11 (inclinações): nenhuma decidida; entra no WinRate, nunca na estratégia financeira.

## 9. Deploy e rollback

- **Deploy:** merge no `main` → Lovable publica → conferir pelo `x-deployment-id`. Não há migração nem mudança de schema; o SQL harness não se aplica.
- **Rollback:** `git revert` do commit. O gravador para de escrever `inputs.financial`, e a tela volta ao chip "EV de mercado" para registros sem veredito. Os registros já gravados ficam intactos (append-only); nada é apagado ou regravado.
