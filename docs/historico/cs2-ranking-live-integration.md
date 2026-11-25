# Runbook: rankings CS2 no site

## O que alimenta a página /ranking
- Duas fontes separadas, obtidas via CitoAPI com chave CITO_API_KEY mantida no servidor:
  - GET https://api.citoapi.com/api/v1/cs2/rankings/world?limit=100&page=1
  - GET https://api.citoapi.com/api/v1/cs2/rankings/vrs?limit=100&page=1
- Ambas usam a data de edição enviada pela API e movimentação diretamente informada por ela.
- A interface é restrita a usuários autenticados. Nunca expõe a chave de API nem a resposta bruta como serviço de terceiros.
- O servidor usa cache de 12 horas por instância para diminuir consultas e consulta a cota mensal antes de pedir ranking. Reserva 100 consultas para outras funções. Sem chave/cota/cobertura, mostra aviso explícito.
- A interface não diz que a CitoAPI é a HLTV ou a Valve. CitoAPI é agregador independente.
- Por motivos de direitos, somente logos já presentes no banco de equipes são exibidos; nenhum logo da API externa é importado.
- A CitoAPI permite exibição dos dados na própria aplicação com atribuição, ressalvadas permissões de terceiros e as condições do plano. Para produção comercial, consulte seus termos e o detentor dos direitos.

## Firecrawl World Ranking
- Monitor 01a19c4f-40dd-71a0-a85e-beeae5b88b1c.
- Monitora URLs HLTV World e HLTV Valve VRS separadamente.
- Webhook POST: https://screenshot-to-story-504.lovable.app/api/webhooks/firecrawl-ranking
- GET do mesmo endereço oferece apenas uma confirmação pública da existência da rota.
- FIRECRAWL_WEBHOOK_SECRET recebe o segredo de assinatura do Firecrawl (não é a API key).
- Todo POST assinado e reconhecido é registrado em data_sync_logs com job_type ranking_webhook_receipt e details.verifiedSignature=true. O painel Administração mostra o último recebimento.
- Webhook verificado não significa ranking importado. Eventos monitor.page normalmente contêm diferenças, sem uma tabela completa e validada.
- Não publique/importe classificações da HLTV sem direito de coleta e republicação. Os termos HLTV proíbem scraping, e o bloqueio HLTV_RANKING_REUSE_APPROVED continua desabilitado por padrão.
- O monitor pode seguir ativo para diagnóstico privado, mas não é exigido para o ranking CitoAPI.

## Verificação
1. Confirme CITO_API_KEY em Secrets do Lovable e que a cota/rota de ranking está disponível no plano.
2. Abra /ranking com usuário autenticado e confira aba Mundial, aba Valve VRS, data e atribuição.
3. Acesse GET /api/webhooks/firecrawl-ranking; deve responder JSON status ready sem informar nenhum segredo.
4. Após a próxima verificação do monitor, confira em Firecrawl > Checks se notificationStatus.webhook.attempted é true e se houve sucesso HTTP. No site Admin, compare Último webhook autenticado.
5. Não dispare novas verificações apenas para atualizar a página /ranking; ela não depende delas.

## Limites
- Sem conexão direta às chaves do servidor neste ChatGPT, presença e permissões não podem ser confirmadas apenas lendo o código.
- A CitoAPI é fonte não oficial e pode ter atraso ou cobertura parcial; a data exibida evita confundir snapshot com classificação instantânea.
- No VRS, mais de um elenco da mesma organização pode aparecer em posições diferentes. O validador aceita nomes repetidos apenas nesta categoria, nunca posições repetidas.
- Quando o VRS da CitoAPI falha, o servidor tenta a última edição oficial datada no repositório ValveSoftware/counter-strike_regional_standings. A tela distingue explicitamente a fonte ValveSoftware da CitoAPI; os pontos oficiais nunca são apresentados como ranking dinâmico atualizado em tempo real.
- O parser exige ao menos 10 times ordenados, posição única, pontos íntegros e data. Não aceita edições misturadas.
