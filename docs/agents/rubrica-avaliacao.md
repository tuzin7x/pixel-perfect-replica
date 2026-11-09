# Rubrica de avaliação dos agentes — v1 (congelada em 2026-11-09, ~19h UTC)

Pedido da dona (2026-11-09): ciclo contínuo de auditoria → correção → reavaliação, com
critérios **objetivos, fixos e verificáveis definidos antes da rodada**. É proibido
manipular notas, flexibilizar critérios ou mudar a metodologia para chegar a 10.

## Regras da metodologia (valem para todas as áreas)

1. **Nota = número de critérios aprovados** (10 critérios por área, 1 ponto cada, sem meio
   ponto, sem bônus, sem "nota por esforço"). Um critério só é aprovado com evidência
   reproduzível anexada: a consulta SQL, o comando ou o script **e** a saída obtida na rodada.
   Sem evidência = reprovado.
2. **Resultado conta.** Critérios de resultado (vantagem estatística, amostra mínima, dado que
   depende de fonte paga não contratada) ficam **reprovados** enquanto não forem cumpridos,
   mesmo que o mecanismo esteja certo. O revisor registra o impedimento (o que falta, por quê,
   quando poderia ser cumprido) na seção "Impedimentos" do relatório. A frase "não tira nota por
   falta de amostra", usada nas rodadas 1 e 2, **não vale mais**: as notas daquelas rodadas
   foram dadas com critério mais brando e não são comparáveis com as da v1.
3. **Independência.** Quem avalia uma área nunca é a mesma instância de agente que
   implementou a correção dela, e começa sem o contexto de quem implementou. O avaliador
   reexecuta as verificações por conta própria e não aceita relatórios de implementação como
   evidência. Testes automatizados novos precisam falhar no código antigo (ou o avaliador
   mostra por que isso não se aplica).
4. **Exploração obrigatória.** Além dos 10 critérios, cada rodada faz pelo menos 3 sondagens
   novas fora da lista (casos de borda, dados reais recentes, telas não visitadas). Todo
   defeito confirmado entra no relatório com severidade (alta / média / baixa). O critério
   10 de cada área ("sem defeito aberto de severidade média ou alta") reprova se qualquer
   sondagem achar um.
5. **Congelamento.** Esta rubrica não muda durante uma rodada. Mudança só em nova versão
   (v2, v3…), com entrada no diário (`docs/agents/diario-decisoes.md`) explicando o motivo,
   e nunca para facilitar um critério que esteja reprovado. Se um critério se mostrar
   tecnicamente errado (mede a coisa errada), a correção vale da rodada seguinte em diante e
   o diário mostra a nota pelas duas versões.
6. **Somente leitura na avaliação.** Avaliadores não editam código nem banco. No banco, só
   SELECT leve com LIMIT e filtro de tempo (banco Small, outros agentes ativos).
7. **Janela de medição.** Salvo indicação no critério, "nas últimas 24 h" é contado até o
   início da rodada, em UTC.

## Cientista Quantitativo
1. Nenhuma previsão sombra liquidada gravada em ou depois do início real (últimos 30 dias): 0 linhas.
2. Todo `data_cutoff_at` respeita o embargo documentado no AGENTS.md por família (0 violações em 30 dias).
3. Calibração dos palpites oficiais: ECE ≤ 0,05 com n ≥ 100 liquidados (bins de 10 pp).
4. Placar contra o mercado usa um único fechamento (`closingFromTicks`) em banner, /modelos e ML `vsMarket` (teste automatizado + consulta que reproduz os três números iguais).
5. Promoção ML: só família, só `PIPELINE_REV`, checkpoints pré-registrados, B ≥ 20 000 (testes em `ml/` e TS passam; nenhuma promoção fora da regra no registro).
6. Todo número exibido como comparação tem IC95 e o veredito vem do intervalo, nunca do ponto (inspeção de código + teste).
7. A sombra de referência `market-correction-v1/beta0` grava para ≥ 90% dos jogos com mercado nas últimas 24 h.
8. **Resultado:** algum modelo (ou correção β ≠ 0) bate o fechamento da Polymarket em log loss, Δ pareado com IC95 superior < 0, em ≥ 150 jogos prospectivos.
9. **Resultado:** o palpite oficial tem log loss ≤ o do mercado no mesmo conjunto (n ≥ 150, IC95).
10. Sem defeito aberto de severidade média ou alta na área (exploração da rodada).

## Auditor
1. Corpo de cada função guarda no banco (`guard_pregame_opinion`, `guard_shadow_forecast`, `protect_prediction`, `guard_value_bet_paper`, `guard_value_bet_paper_opp`, `guard_bank_bet`) é idêntico ao da migração mais recente que a define (comparação de `pg_get_functiondef`).
2. 0 palpites gravados após o início; 0 V/D com vencedor ≠ oficial ou jogo não terminado (todo o histórico).
3. 0 linhas de papel com CLV, janela de fechamento ou P&L fora da fórmula (todo o histórico).
4. 0 apostas de banca fora das regras da própria banca (todo o histórico).
5. Nenhuma tabela append-only com TRUNCATE/UPDATE/DELETE indevido concedido a `service_role`, `authenticated` ou `anon`.
6. Cadeias de selo v1, resultados e v2: todos os dias selados recalculam igual a partir dos textos públicos e `prev_chain` é contínuo (amostra: todos os dias, não 2).
7. Âncora externa: último commit da branch `ledger-anchor` com menos de 26 h e cobrindo o último dia selado.
8. Nenhuma recusa 23514 inesperada nos logs de produção das últimas 24 h (toda recusa tem causa documentada e esperada).
9. **Resultado:** evidência de vantagem auditável: ≥ 150 entradas oficiais de papel com CLV líquido e IC95 inferior > 0.
10. Sem defeito aberto de severidade média ou alta na área.

## Gestor de Banca
1. Cada regra de cada banca ativa é imposta pelo gatilho do banco e tem teste que tenta violá-la (lista regra → teste).
2. Saldo, exposição e P&L exibidos batem com o recálculo SQL independente (diferença ≤ US$ 0,01).
3. IC95 do ROI é bootstrap da razão Σpnl/Σstake e o ponto cai dentro do intervalo (teste).
4. Regra de parada imposta no banco onde declarada (teste que tenta apostar após 20% de queda).
5. Pior caso (todas as abertas perdem) exibido para cada banca e correto (recálculo).
6. Portão de dinheiro real usa somente a série líquida e o texto exige validação em casa .bet.br.
7. Nenhuma aposta acima da profundidade do livro ou com livro > 30 min (todo o histórico das bancas ativas).
8. **Resultado:** portão de evidência líquido aprovado (≥ 150 apostas, CLV líquido IC95 inferior > 0).
9. **Resultado:** preços de pelo menos uma casa legal no Brasil (.bet.br) coletados e comparados com a Polymarket em ≥ 50 jogos.
10. Sem defeito aberto de severidade média ou alta na área.

## Analista de Apostas
1. EV exibido é líquido da taxa e usa o justo sem margem do mesmo livro (teste + 3 jogos reais conferidos à mão).
2. Odd mínima exibida = 1,03/p e coerente com o EV em 100% dos cards ativos (consulta/script).
3. Movimento de linha desde a abertura correto em 3 jogos reais conferidos contra os ticks.
4. Liquidez (US$ no melhor ask) exibida ou "liquidez desconhecida", nunca número inventado (inspeção + 3 jogos).
5. Spread largo / diverge do mercado substituem o número quando aplicável (teste).
6. ≥ 90% dos jogos das próximas 24 h que têm mercado na Polymarket têm tick com menos de 2 h.
7. Horário de entrada sugerido/registrado respeita a janela pré-registrada (first_sight / T-90..T-30).
8. **Resultado:** comparação com ≥ 2 casas (melhor preço disponível) nos jogos das próximas 24 h.
9. **Resultado:** CLV líquido positivo com IC95 inferior > 0 em ≥ 150 entradas oficiais.
10. Sem defeito aberto de severidade média ou alta na área.

## Analista Esportivo
1. Escalação observada (< 24 h) para ≥ 90% dos times com jogo nas próximas 24 h.
2. Mapas por time (90 dias, Liquipedia) para ≥ 80% dos times com jogo nas próximas 24 h.
3. LAN/online conhecido para ≥ 95% dos jogos das próximas 24 h.
4. Descanso/carga (48 h) e bandeiras vermelhas presentes em 100% dos dossiês, com fonte e data.
5. Todo fato do dossiê tem fonte e data visíveis (inspeção de 5 dossiês reais).
6. Veto provável sempre rotulado "inferido por frequência, não é veto" (inspeção + teste).
7. Notícias recentes (Firecrawl) carregam sem bloquear o palpite e mostram data/fonte.
8. **Resultado:** veto real (não inferido) disponível antes do início para ≥ 80% dos jogos (depende de Cito Pro).
9. **Resultado:** escalação confirmada pelo torneio/fonte oficial (não só observada) para ≥ 80% dos jogos.
10. Sem defeito aberto de severidade média ou alta na área.

## Engenheiro de Dados
1. Feed: sync com sucesso há < 60 min no momento da avaliação e nenhum intervalo > 60 min nas últimas 24 h.
2. Liquidação: sucesso a cada ≤ 30 min nas últimas 24 h (nenhum buraco maior).
3. 0 jogos `live` com início > 6 h; 0 palpites pendentes de jogo terminado há > 2 h.
4. 0 times duplicados ativos (mesmo nome normalizado, jogo nos últimos 30 / próximos 7 dias).
5. ≥ 95% dos jogos das próximas 24 h com mercado Polymarket vinculado têm ticks no ritmo declarado.
6. Toda tabela de entidade nova tem `source_id`, `source_url`, `fetched_at` (inspeção de schema).
7. Mudanças de horário registradas em `fixture_schedule_changes` (consulta: toda mudança de `scheduled_at` das últimas 24 h aparece lá).
8. Vínculo Cito: job de link roda no plano free e armazena só o id (consulta + log).
9. **Resultado:** fonte de veto/lineup oficial ativa (Cito Pro ou equivalente) com webhook recebendo eventos.
10. Sem defeito aberto de severidade média ou alta na área.

## Engenheiro de Desempenho
Medições: Playwright, celular (4G, CPU 4x), 3 execuções, mediana; site publicado.
1. Painel: LCP ≤ 2,5 s.
2. Página da partida: palpite visível ≤ 2,5 s e LCP ≤ 2,5 s.
3. CLS ≤ 0,1 em Painel, partida, Bot WinRate, /modelos e landing.
4. TBT ≤ 300 ms em Painel e partida.
5. Agregados com cache compartilhado (`getModelLab`, `getMarketReality`, `getBotWinrateDashboard`, `getBankrolls`, `getPregameOpinionHistory`): p50 ≤ 400 ms em 3 visitas seguidas.
6. JS transferido na primeira carga ≤ 300 KB (landing) e ≤ 450 KB (páginas de membro).
7. 0 jobs com timeout/"worker encerrado" nas últimas 24 h.
8. 0 linhas `running` > 10 min em `data_sync_logs` nas últimas 24 h.
9. Carga do banco medida por diferença de `pg_stat_statements` em 1 h: nenhuma consulta da aplicação > 20% do tempo total sem justificativa registrada.
10. Sem defeito aberto de severidade média ou alta na área.

## Caçador de Bugs
1. `bunx tsc --noEmit` sem erros.
2. `bunx vitest run` 100% verde; `cd ml && python -m pytest -q` 100% verde.
3. `bun run build` sem erros.
4. 0 erros (`status='error'`) em `data_sync_logs` nas últimas 24 h sem causa externa documentada.
5. 0 erros de console e 0 respostas 5xx de funções de servidor no passeio por landing, Painel, partida, Bot WinRate, /modelos, /auditoria, Admin (logado).
6. Todo bug corrigido nas últimas 2 rodadas tem teste de regressão que falha no código antigo.
7. Fluxo Arena (palpitar, ver em /meus-palpites) funciona ponta a ponta (logado).
8. Endpoints públicos (`/api/public/ledger*`, webhooks) respondem como documentado, incluindo rejeição de assinatura inválida.
9. Nenhum TODO/FIXME novo sem issue registrada no diário.
10. Sem defeito aberto de severidade média ou alta na área (exploração da rodada).

## Designer
Medições: Playwright + axe-core, larguras 360 px e 1440 px.
1. axe: 0 violações sérias/críticas em landing, Painel, partida, Bot WinRate, /modelos, /auditoria.
2. Contraste WCAG AA (4,5:1 texto normal) em 100% do texto dessas páginas (axe color-contrast = 0).
3. Alvos de toque ≥ 44 px em 360 px (0 exceções em botões/links interativos).
4. Sem rolagem horizontal em 360 px.
5. Todo componente com dados tem estados carregando, vazio e erro (lista componente → estado, inspeção de código).
6. Texto visível 100% em pt-BR (0 strings em inglês na UI das páginas listadas).
7. Hierarquia do card de jogo: o palpite e o número principal são os elementos mais proeminentes (maior peso tipográfico) — verificado por inspeção de estilos computados.
8. No máximo 4 chips/selos por card de jogo em 360 px.
9. Consistência: cores via tokens (0 cores hex soltas novas em componentes desde a rodada anterior).
10. Sem defeito aberto de severidade média ou alta na área.

## Formato obrigatório do relatório do avaliador
- Tabela critério → aprovado/reprovado → evidência (comando/consulta + saída resumida).
- Nota = soma.
- Impedimentos (critérios de resultado ou de infraestrutura que não dependem de código).
- Sondagens de exploração (≥ 3) e defeitos achados com severidade.
- Lista do que corrigir para aprovar cada critério reprovado que dependa de código.
