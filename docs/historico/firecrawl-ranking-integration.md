# Integração Firecrawl Monitor: rankings CS2

A página /ranking substitui o ranking antigo. Mostra exclusivamente snapshots validados de HLTV World e Valve VRS dinâmico publicado na HLTV, sem usar a integração anterior da Valve como fallback.

## Monitor existente
- ID: 01a19c4f-40dd-71a0-a85e-beeae5b88b1c
- Páginas: https://www.hltv.org/ranking/teams e https://www.hltv.org/valve-ranking/teams
- A categoria VRS é a versão dinâmica da HLTV, não um documento oficial da Valve.

## Habilitação pelo proprietário
1. Confirme que a coleta automatizada e a republicação dos dados da HLTV são permitidas. Por padrão, a integração não ingere nem publica os dados.
2. Em Secrets no backend, configure FIRECRAWL_WEBHOOK_SECRET com o segredo de assinatura da sua conta Firecrawl (Settings > Advanced). Não use a chave da API no lugar.
3. Em World Ranking > Notifications > Webhook no Firecrawl, marque monitor.page e use:
   https://screenshot-to-story-504.lovable.app/api/webhooks/firecrawl-ranking
4. Configure FIRECRAWL_API_KEY no servidor para leitura opcional de checks existentes via Administração. Não exponha essas chaves ao navegador ou ao chat.
5. Após confirmar os direitos de coleta e distribuição, habilite HLTV_RANKING_REUSE_APPROVED=true. É apenas um bloqueio técnico, não prova de licença.
6. Confira o quadro em Administração > Integração Firecrawl Monitor. O botão de importar verificação existente faz GET à API, não inicia nova consulta cobrada. ID da primeira verificação conhecida: 01a19c4f-426f-728a-8afd-6f32bf88a9b2.

## Fluxo e validação
O endpoint recebe eventos Firecrawl monitor.page e verifica a assinatura HMAC-SHA256 do corpo bruto com X-Firecrawl-Signature. Exige URL HTTPS da HLTV, ID de monitor correto, snapshot.json completo, categoria compatível, pelo menos 10 equipes, posições únicas e cobertura não muito inferior ao snapshot anterior. Nunca importa dados inferidos apenas do diff.

Snapshots validados ficam na tabela existente data_sync_logs, com job_type ranking_hltv_world ou ranking_valve_vrs. Cada ID é derivado de checkId mais categoria para impedir duplicações em retries. A consulta da página é autenticada e os logs brutos continuam restritos. O histórico compara snapshots da mesma categoria; não inventa times removidos, pontuações, elencos ou probabilidades.

O Firecrawl Monitor não é uma API de partidas ou de estatísticas esportivas. Uma verificação sem snapshot.json suficiente não popula o ranking e a interface mostra dados indisponíveis. Não aumenta os créditos de monitoramento ao ler um check já concluído, mas o provedor pode ter limites de acesso à API.

Referência: https://docs.firecrawl.dev/features/monitoring
