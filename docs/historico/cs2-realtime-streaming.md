# CS2 Intelligence | Atualização em tempo real

## Camada 1: Polymarket (eventos de mercado)

Usamos o WebSocket oficial e público do mercado de contratos da Polymarket:
`wss://ws-subscriptions-clob.polymarket.com/ws/market`.

O servidor identifica mercados de CS2 usando Gamma, valida equipes, formato e horário e obtém um snapshot inicial pelo CLOB REST. A página assinada usa os IDs públicos de ambos os outcomes para receber `book` e `price_change` imediatamente. O navegador envia `PING` a cada 10 segundos e reconecta com backoff. Não é necessário criar conta, chave privada ou carteira; o feed é estritamente de leitura.

Não usamos `last_trade_price` para inferir uma melhor oferta. Deltas de preço só são aplicados após um livro completo e substituem o tamanho do nível correspondente. Se a cotação ficar obsoleta, suspensa ou sem liquidez, não é exibida como executável.

O backend continua verificando e descobrindo mercados via Gamma/REST. Quando o WebSocket está ativo, o REST é um mecanismo de reconciliação de baixa frequência; se falhar, retorna automaticamente a consultas periódicas. A interface mostra a situação do stream, sem dizer que está conectada quando não está.

## Camada 2: Supabase Realtime (alterações confirmadas)

`drizzle/migrations/0002_cs2_realtime_publication.sql` publica as tabelas seguras `matches`, `match_maps`, `team_statistics`, `predictions`, `bot_picks` e `data_sources` para notificações Postgres Changes, preservando RLS.

Cada sessão autenticada cria um único canal e invalida as consultas existentes ao receber mudanças. O próprio cliente SQL via RLS recupera os registros atualizados: push de notificação, dados verificados por consulta. Atualizações em lote são reunidas com debounce curto para evitar tempestades de requests.

Este canal não acelera a origem dos dados: ele apenas transmite uma alteração assim que **ela é gravada no banco**. Se o serviço Realtime não estiver ativado no banco conectado, as consultas periódicas existentes continuam servindo como reserva.

## Limites reais dos provedores

- Odds Polymarket: eventos em tempo real, enquanto o mercado estiver aberto e WebSocket disponível.
- Placar e status PandaScore: **não são tick-by-tick no plano gratuito**. A sincronização existente consulta a fonte periodicamente e a atualização é exibida no site assim que o banco recebe dados confirmados. A API própria de WebSockets de jogo da PandaScore exige o plano Live pago.
- Estatísticas de jogo, mapas, jogadores e rankings sem uma origem de streaming só podem mudar quando o provedor atualizar e o pipeline importar.
- Histórico do Bot WinRate e previsões: notificação instantânea após registros e liquidações no Supabase, não previsões retroativas.
- Notas de versão: só aparecem após merge e implantação do arquivo no site; o feed estático ainda é consultado por intervalo curto.

### Publicação SQL obrigatória

O código WebSocket Polymarket independe de configuração extra. A publicação Supabase exige execução da migração `0002_cs2_realtime_publication.sql` **no banco Supabase vinculado**. Criar o arquivo GitHub não aplica o DDL. Verifique:

```sql
SELECT tablename FROM pg_publication_tables
WHERE pubname='supabase_realtime'
AND tablename IN ('matches','match_maps','predictions','bot_picks','team_statistics','data_sources');
```

Verifique também a permissão SELECT e RLS das tabelas para o usuário autenticado. O indicador de websocket conectado não prova que as notificações das tabelas estão publicadas; valide uma alteração real de teste em uma linha não sensível.

### Referências

- https://github.com/Polymarket/agent-skills/blob/main/websocket.md
- https://supabase.com/docs/guides/realtime/postgres-changes
- https://developers.pandascore.co/docs/introduction

## Ativação verificada no banco em 2026-11-02

A publicação `supabase_realtime` foi verificada diretamente no PostgreSQL conectado ao projeto e a migração `0002_cs2_realtime_publication.sql` foi aplicada em 2026-11-02, sem recriar tabelas nem modificar registros. Uma consulta posterior a `pg_publication_tables` confirmou as seis tabelas: `bot_picks`, `data_sources`, `match_maps`, `matches`, `predictions` e `team_statistics`. Todas tinham RLS ativado antes da migração.

A migração `0001_bot_winrate_ledger.sql` **já estava aplicada**: `bot_picks`, `bot_winrate_metrics`, a política RLS e o trigger `bot_picks_protect_update` estavam presentes, portanto não foram recriados. A função de métricas retornou os três modos com zero palpites reais registrados.

**Limite desta verificação:** publicação de tabelas não comprova que o deploy Lovable está na v0.16.0 ou que uma sessão autenticada esteja recebendo notificações. É necessário verificar o canal na versão publicada e um evento real antes de afirmar streaming ponta a ponta.
