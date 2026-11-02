# Bot WinRate | plano de entrega verificável

## Ordem recomendada

**Primeiro a infraestrutura auditável, depois a otimização dos três modos.**
Sem histórico pré-jogo registrado, métricas posteriores seriam reconstruções
com vazamento do resultado. Sem cotação real do instante da recomendação,
não existe ganho de unidades verificável.

### Disponível no código

- Página autenticada /bot-winrate, abaixo de Updates no menu.
- Três filtros: Sniper, Analista Equilibrado e Caçador de Zebras.
- Mesma estimativa probabilística de base, com critérios de seleção distintos.
- Histórico por modo: quem foi escolhido, qual modelo, justificativa original,
  data/hora, odds/fonte (quando houver), stake, status, resultado e P&L.
- Estatísticas de todos os resultados: winrate, wins/losses/pending/void,
  unidades líquidas, ROI, odds e stake médias e maior drawdown.
- Filtros 7, 30, 90 dias, total, 30 resultados por página e curva parcial
  claramente identificada como recorte.
- Banca inicial virtual de 100u por modo, limite de stake de 2u. Lucro nunca
  pode ser somado a previsões sem stake/odd anterior ao jogo.
- Gravação futura no cron PandaScore de registros imutáveis e liquidação
  automática por resultado verificado. Não preenche palpites históricos
  retroativamente para parecer que os bots previram os jogos de 2026.

### Banco: etapa separada e obrigatória

O PostgreSQL Supabase conectado precisa executar a migração
\`drizzle/migrations/0001_bot_winrate_ledger.sql\` uma única vez. O arquivo
GitHub NÃO aplica sozinho comandos DDL no banco do Lovable. O frontend
mostra "Ativação pendente" se a tabela/função não existir, sem exibir
históricos falsos. A cron de partida e modelo continuam funcionais.

As permissões são explícitas:
- SELECT da tabela e agregação por RLS para usuários autenticados;
- INSERT/UPDATE somente pelo backend service role;
- Trigger de imutabilidade para todos os campos de previsão, odds e stake,
  inclusive contra alterações acidentais com privilégios do serviço;
- Atualização do resultado permitida uma única vez após confirmação;
- Proibição de exclusão do histórico, inclusive via trigger.

### Precisamos de odds licenciadas

O sistema **não** usa odds manualmente anotadas por usuários como se fossem
cotações públicas verificadas. Até conectar provedor com autorização de
armazenar/publicar odds e campos de timestamp/proveniência, os bots podem
registrar *palpites* e acertar/errar, mas sua stake será **0u** e o ROI
permanece "—". A métrica de acerto não exige odd e continua válida.

Após obter cotações com licença e timestamp anterior ao palpite, implementar
uma ingestão verificada que alimente o \`QuoteSnapshot\` do módulo
\`src/lib/engine/bot-winrate.ts\`. Ela deve garantir capturas pré-jogo em até
15 minutos, antes de transformar uma seleção em aposta virtual.
O limite 0u / 0.5u / 1u / 1.5u / 2u é experimental. Não representa garantia
de vantagem e deverá ser calibrado em teste fora da amostra.

### Critérios dos bots (v1, experimentais)

- **Sniper**: regressão logística aceita na validação, holdout >=40,
  >=12 séries por time e vantagem probabilística >=70%, histórico suficiente.
- **Analista**: >=50 partidas, >=20 avaliações e >=5 jogos por time;
  distância a 50% de pelo menos 8 pontos percentuais.
- **Caçador**: ranking Valve VRS datado e não vencido (até 75 dias),
  pelo menos 12 posições de diferença e o Elo/modelo independente
  favorece o time pior classificado com >=53%.

Os filtros **não** produzem números diferentes para a mesma partida: mudam
somente os critérios para publicar uma escolha. Quando não houver amostra
suficiente, nenhum modo precisa dar palpite.

### Treinamento e validação

A importação de 2026 alimenta o Elo e a regressão logística já implementados.
A próxima fase deve medir os três modos por amostra, walk-forward com embargo
de 24h, validade das probabilidades e drift de elenco, sempre sem olhar para
odds para escolher o favorito do modelo. O registro de odds fica numa
camada separada de avaliação de valor e stake.

### Publicação e monitoramento

1. CI: bun build + tsc + testes.
2. Merge para main e atualização automática da aba Updates.
3. Publicação Lovable: verificar a rota /bot-winrate.
4. **Ativar a migração** no banco conectado e só então verificar que
   \`bot_winrate_metrics\` devolve 3 linhas vazias válidas.
5. Rodar cron com OIDC, verificar \`botLedgerReady\`, \`botPicksAdded\`,
   \`botPicksSettled\` em \`data_sync_logs.details\`.
6. Confirmar que um jogo futuro realmente gerou pick com hora anterior
   ao início e que seu encerramento muda apenas o resultado, não as odds,
   stake ou probabilidade.

Não afirmar histórico/ROI real antes de verificar os registros de produção.

### Opinião em toda partida vs. entrada validada

A interface agora exibe as três **opiniões editoriais** para confrontos com
dois lados nomeados. Isso não muda as regras rígidas do ledger de operações
virtuais do Bot WinRate:

- Modelo/histórico confiável: mostra leitura baseada na fonte identificada;
  apenas seleções que passem as condições técnicas entram no livro de stakes.
- Histórico escasso: mostra preferência de baixa confiança, sem percentual
  calibrado e sem promessa de EV positivo.
- Histórico inexistente ou equipes sem vínculo verificado: mostra **hipótese
  recreativa nominal**, sem significado preditivo; nunca exibir 50% como
  probabilidade calculada ou sugerir stake. Esta hipótese é uma convenção
  transparente de interface, não evidência de que o bot conhece as equipes.
- O catálogo auditável registra as opiniões apenas quando ambos os times
  possuem IDs reais na base e o evento ainda não começou. Sem esse vínculo
  não é possível liquidar honestamente a opinião nem declará-la vitória.

O modo Sniper pode ter uma opinião visível e ao mesmo tempo **nenhuma entrada
Sniper validada** para a mesma partida. A interface deve preservar essa
distinção para não inflar artificialmente o desempenho.
