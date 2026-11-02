# CS2 Intelligence

Plataforma privada de acompanhamento e análise quantitativa de Counter-Strike 2.

**Aplicativo publicado:** https://screenshot-to-story-504.lovable.app  
**Editor Lovable:** https://lovable.dev/projects/92cb60c8-1618-48f6-bd01-8230b0446f24

## Funcionalidades

- Agenda, resultados, torneios e fase via PandaScore, com atualização agendada no GitHub Actions
- Central de CS2 ao vivo (transmissão e dados CitoAPI) para usuários autenticados
- Partidas concluídas removidas das listas principais e mantidas no histórico oficial
- Rankings oficiais Valve VRS, separados do Elo usado pelo modelo estatístico
- Previsão pré-jogo Elo independente de odds e regressão logística Elo + forma com validação cronológica
- Detector de azarões, retrospecto, confrontos e projeção por mapas com vetos confirmados
- Histórico imutável de previsões, Brier Score, Log Loss e backtests com corte temporal
- Favoritos/avisos com consentimento e painel de Administração com status de provedores, logs e modelo

O sistema só exibe métricas quando os registros reais permitem calculá-las. Não inventa scores, vetos,
lineups ou probabilidades para preencher a interface. Regressão treinada exige amostra suficiente
e validação fora da amostra; na ausência disso, permanece com o baseline Elo.

## Fontes e segredos

Credenciais **somente no backend**, nunca no navegador ou Git:
- \`PANDASCORE_API_KEY\` e autorização contratual para o uso pretendido
- \`CITO_API_KEY\` para o painel ao vivo autenticado
- \`FIRECRAWL_API_KEY\`, caso use pesquisa web manual

HLTV: conteúdo automatizado somente com direitos e autorização compatíveis.

O cron usa **OIDC assinado pelo GitHub** e não necessita de \`CS2_CRON_SECRET\`.

## CS2 Intelligence AI V2: bot único com agentes agendados

- Apenas o modo `ai` gera novos sinais e palpites; `sniper`, `analyst`
  e `underdog` permanecem no banco somente como registros legados imutáveis.
- O modelo de controle continua sendo Elo/regressão logística, treinados em
  séries reais antes do início de cada confronto. Um challenger `cs2-enriched-evidence-v2`
  acrescenta **somente snapshots com coleta datada e identidade verificada**.
- FACEIT: vinculação manual de perfis da API com ID permanente de equipe/jogador
  da base; coletor revalida esses IDs e armazena estatísticas como observações
  imutáveis a cada seis horas por entidade. Exige `FACEIT_API_KEY` no backend.
- Awpy: além do JSON de um jogo concluído, exige atribuição manual de SteamIDs
  às duas equipes e auditoria de quando essa associação ficou disponível.
  Demos `.dem` ficam no computador do operador.
- **Sem vazamento temporal:** para uma partida às T, só entram resultados
  maturados há 24h e observações externas registradas antes de T-24h.
  O challenger usa os 70% cronologicamente anteriores para treino e os últimos
  30% como holdout. Só ativa ao superar tanto Elo quanto Elo + forma em
  Brier, LogLoss e acurácia, com limites de incerteza positivos e variedade
  de equipes (>=12 no treino, >=8 no teste), pelo menos 150 jogos de treino
  e 80 de teste. Sem evidência suficiente, continua inativo.
- Previsões estatísticas são registradas independentemente da existência
  de mercado Polymarket. O bot prioriza partidas próximas que ainda não
  têm previsão. Quando não há cotação licenciada válida, stake virtual é 0u.
- Auditorias imutáveis passam a registrar cada ciclo, não apenas uma linha
  por dia. Migração adicional: `0008_ai_model_audit_history.sql`.
- Agentes finitos: GitHub Actions a cada quatro horas em
  `.github/workflows/cs2-ai-agents.yml`. Não há processo de IA rodando 24h
  continuamente nem custo de GPU. Agendamento sujeito ao GitHub.
- Aplicar `drizzle/migrations/0007_single_ai_bot.sql`, `drizzle/migrations/0007a_verified_training_sources.sql` e `drizzle/migrations/0008_ai_model_audit_history.sql` (nessa ordem) à base
  Supabase **antes** de habilitar a coleta e importar vínculos. Não altera
  previsões anteriores. Chaves e direitos de redistribuição são necessários.

## Confiabilidade: quatro indicadores que dependem de evidências

A Administração consulta o banco em tempo real e NÃO pode declarar confiabilidade
elevada apenas porque a aplicação compilou. Os quatro critérios são independentes:

- **Software:** sincronizações frequentes bem-sucedidas e agente OIDC executado
  recentemente (além do CI obrigatório para a publicação).
- **Previsões:** >=250 palpites históricos efetivamente registrados antes da
  partida, validação dos placares, calibração com erro <=5 pontos percentuais
  e melhoria pareada sobre Elo com limite inferior aproximado de 95% positivo.
- **Fontes:** >=20 vínculos manuais FACEIT, >=200 snapshots, >=50 demos com os
  cinco jogadores de cada lado atestados, cobertura histórica suficiente e
  modelo enriquecido aprovado em teste posterior.
- **Histórico:** >=150 palpites, >=100 liquidações reais, sem inconsistências
  detectadas ou pendências antigas inexplicadas.

Isso representa critérios internos para uma confiança MAIS ALTA, não uma taxa de
acerto garantida. Um erro ou amostra insuficiente mantém o indicador pendente.
A auditoria do painel é limitada às 1.200 previsões/palpites mais recentes; se
atingir esse limite, o histórico não será considerado inteiramente auditado.

A ligação FACEIT é atômica por função SQL restrita ao backend. Há proteção por
índices únicos e triggers que rejeitam amostras sem identidade revisada ou
demos atribuídas a outras equipes. A migração de proveniência é
`0007a_verified_training_sources.sql`, executada antes da 0008.

## FACEIT e Awpy (opcionais)

- FACEIT Data API v4: configure `FACEIT_API_KEY` **somente no servidor**
  (App Studio: chave Server-side). Em Administração, pesquise pelo nickname
  exato de um jogador ou equipe FACEIT. Sem chave, a busca informa que está
  pendente. FACEIT não substitui o histórico profissional PandaScore.
- Awpy: Python >=3.11, `python -m pip install awpy`. Com uma demo CS2
  **obtida legalmente**, escolha o ID de uma partida já concluída no site e rode:

  ```bash
  python scripts/awpy_extract.py caminho/partida.dem --match-id UUID_DA_PARTIDA --output report.json
  ```

- No Supabase, aplique **manualmente** a migração
  `drizzle/migrations/0005_awpy_demo_reports.sql`. GitHub não aplica DDL.
  Entre em Administração, importe o JSON gerado (máximo 64 KB). A demo
  original não é transmitida ao site. O resumo aparecerá na partida concluída.
- A identificação FACEIT/Steam/torneio ainda **não é automaticamente
  vinculada** à PandaScore. Dados de FACEIT e Awpy são pesquisa descritiva,
  sem alteração silenciosa de previsões pré-jogo, unidades ou histórico.
- Confirme termos e direitos de uso das fontes e gravações.

## Execução local

Requer Node.js e npm.

\`\`\`bash
npm install
npm run dev
npm run build
npm test
\`\`\`

O banco PostgreSQL/Supabase já está conectado ao projeto Lovable. Consulte \`roadmap.md\`
para verificar o que está implementado e as pendências dependentes de licenças/dados.
Veja \`AGENTS.md\` antes de editar o repositório conectado.

## Observações

- Licenças PandaScore/CitoAPI podem restringir redistribuição e uso comercial.
- As 500 chamadas do plano Free CitoAPI são uma cota compartilhada entre todos os usuários.
- A análise não constitui garantia de resultado nem recomendação de aposta.
