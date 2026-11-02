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
