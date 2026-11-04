# 7x Intelligence: migração Lovable Cloud → Supabase próprio

**Referência temporal:** 2026-11-03 BRT / 2026-11-04 UTC.
**Origem:** Lovable project `92cb60c8-1618-48f6-bd01-8230b0446f24`.
**Destino:** Supabase `pokureiuqwtemdynrqsw`, `sa-east-1`.
**Estado:** estrutura e snapshot de dados de domínio importados; nova conta de Auth confirmada, perfil/admin/Arena/Coins migrados com mapeamento de UUID verificado. Login pelo site, credenciais, delta final e cutover ainda NÃO realizados.

## Estrutura verificada

Origem e destino: 37 tabelas `public`, 441 colunas, 89 índices, 215 constraints, 87 políticas RLS, 22 funções, 27 triggers. As definições de colunas, índices, constraints, policies, funções e triggers foram comparadas por chave e conteúdo, sem discrepâncias. As permissões de tabelas e colunas para `anon`, `authenticated` e `service_role` também foram comparadas, sem divergências. Todas as tabelas de aplicação mantêm RLS ativo. Realtime publicações em 6 tabelas preservadas. `pg_cron` e `pg_net` habilitados nas mesmas versões e schemas de origem.

As migrations de GitHub foram aplicadas na ordem de dependência. A função `derive_match_winner()`/trigger e a proteção contra DELETE de `predictions` foram restauradas das definições efetivas de origem, pois arquivos antigos não as reproduziam integralmente.

## Dados de domínio copiados para public (IDs originais preservados)

| Tabela | Registros |
| --- | ---: |
| backtest_results | 4 |
| bot_catalog_signals | 194 |
| bot_pick_reviews | 7 |
| bot_picks | 21 |
| enriched_model_audits | 105 |
| external_ids | 4.354 |
| faceit_player_candidates | 15 |
| matches | 3.454 |
| model_versions | 3 |
| pandascore_roster_observations | 21 |
| players | 200 |
| predictions | 81 |
| pregame_analyses | 155 |
| pregame_opinions | 111 |
| rosters | 200 |
| shadow_forecasts | 64 |
| teams | 699 |
| tournaments | 484 |
| **Total de registros de domínio** | **10.172** |

`public.data_sources` contém 5 registros já criados pelas migrations, **mantidos desconectados** até reconfiguração validada. A configuração original foi arquivada para consulta, não aplicada como se a nova instância já tivesse credenciais.

**Integridade de dados:** igualdade completa de digests de linhas em 15 das 18 tabelas acima. Nas tabelas em atualização contínua (`teams`, `tournaments` e `matches`), os digests dos campos estáveis coincidiram após excluir somente timestamps de atualização/coleta (`fetched_at`, `updated_at`; e `live_updated_at` de `matches`). As contagens de 3.454 partidas, 2.483 terminadas e 2.480 vencedores derivados coincidiram no instante da conferência. Como o banco original permanece ativo, é necessária sincronização delta final antes do cutover.

Registros históricos de `pregame_analyses`, `pregame_opinions` e `shadow_forecasts` preservaram horário e IDs originais por importação administrativa transacional com `SET LOCAL session_replication_role=replica`, restaurado na mesma transação. Depois foi confirmado `session_replication_role=origin`, sem referências ausentes às partidas e com **zero** horários inválidos (`recorded_at/computed_at/created_at < scheduled_at`, `data_cutoff_at <= created_at`). Triggers e RLS permanecem ativos. Não foram fabricadas novas previsões ou odds.

## Arquivo privado fora da API pública

Schema `legacy_archive`, RLS habilitada e USAGE negado a `anon`:

- `data_sync_logs`: 868 registros históricos até o cutoff **2026-11-04 00:33:52.105753+00**. Não misturar logs de crons do Lovable com telemetria de futuros crons Supabase.
- `data_sources`: 5 configurações históricas originais.
- `profiles`: 1; `user_roles`: 2; `arena_profiles`: 1; `arena_picks`: 1; `arena_coin_claims`: 1. **Total de registros vinculados a identidade: 6**, preservados em staging privado também após sua restauração na conta nova, para conferência e rollback.

Nenhum dado foi alterado ou apagado no banco de origem. A conta de Auth foi **criada manualmente no destino**, com senha definida diretamente pelo usuário. Não foram migrados hashes de senha, sessões, tokens, ou segredos de integração.

## Bloqueadores deliberados para publicar ou trocar de banco

1. **Auth:** a nova instância tem 1 usuário confirmado com e-mail igual ao original, mas UUID diferente. O perfil foi migrado, os cargos `admin` e `user` estavam presentes pelo trigger de cadastro, e os registros de Arena/Coins foram restaurados via transação com remapeamento de UUID. Confirmação de RLS autenticado positiva. **Ainda falta testar o login e sessão reais no site apontado ao destino**.
2. **Provider credentials:** reconfigurar PandaScore, FACEIT, Firecrawl etc., respeitando licenças, rate limits e sem publicar secret/service_role.
3. **Agendadores:** antigo banco tem 3 jobs (`cs2-sync-live`, `cs2-sync-full`, `cs2-settle-ledgers`); destino tem **0 jobs**. Não ativar sem ter migrado Auth, reconfigurado APIs, validado endpoint e prevenido duplicação.
4. **Última sincronização:** congelar/suspender fonte por janela curta e executar delta por PK + timestamps antes de trocar; reconferir contagem, hashes estáveis, foreign keys, histórico de apostas e resultados. Não considerar a cópia atual como espelho em tempo real.
5. **Segurança:** revisar warnings do advisor `pg_net` em public, `has_role`/ `claim_daily_coins` como SECURITY DEFINER acessíveis a authenticated. Não conceder acessos mais amplos como atalho.
6. **Testes e publicação:** CI do commit alvo, teste como usuário não-admin em desktop/mobile, observação de emissão/settlement prospectivo, realtime e rollback. `is_published=true` do Lovable não comprova que novo backend esteja ativo.

**Regra operacional:** manter Lovable Cloud como origem ativa até autenticação, sincronização delta, endpoints, cron e smoke tests serem aprovados. Nunca ativar dois agendadores concorrentes.

## Atualização pós-cadastro do usuário (2026-11-03 BRT)

- Destino: 1 `auth.users` verificado, com uma identidade `email`; e-mail comparado à origem sem expor senhas ou hashes.
- `public.profiles`: 1 perfil migrado; `public.user_roles`: cargos `admin` e `user` presentes no novo UUID.
- `public.arena_profiles`: 1, `public.arena_picks`: 1, `public.arena_coin_claims`: 1. Os três registros e perfil preservam todos os campos originais exceto o UUID do proprietário.
- Auditoria verificou 0 palpites retroativos, 0 referências de partidas ausentes, 0 escolhas de equipe inválidas e 0 claims inválidos. `session_replication_role=origin` confirmado após importação transacional.
- Teste SQL em transação com `ROLE authenticated` e claims do UUID confirmado: admin=true, visibilidade de Arena/palpites/claims 1/1/1. Um UUID estranho não consegue ver esses registros e não ganha admin. Isto não substitui smoke test com sessão real.
- Saldo de Coins calculado: **5**, igual ao banco original. Não foi emitido bônus extra nem alterado qualquer palpite.
- O checklist de preparação de Google OAuth foi compilado e passou em CI na PR #38, ainda em draft, sem deploy.


## Hospedagem e homologação: atualização operacional

A documentação oficial do Lovable em https://docs.lovable.dev/integrations/supabase explica que **não há migração automática** de projeto com backend integrado para Supabase externo. O botão de conectar um projeto existente a Supabase aparece apenas nos projetos **ainda sem backend**. O 7x Intelligence original já usa Lovable Cloud. Portanto a etapa de hosting deve usar uma **nova instância com Supabase externo escolhido na criação**, ou outro host compatível com TanStack Start / SSR. O banco de destino não hospeda o frontend por si só.

A branch de preparação do Google OAuth e das verificações de configuração é `migration/external-supabase-auth-guard-20261103`, na [PR #38](https://github.com/tuzin7x/pixel-perfect-replica/pull/38), mantida em draft. As checagens de CI incluem compilação com o modo `VITE_AUTH_BACKEND=external-supabase` e chave pública **fictícia**, sem deploy e sem segredos. O build recusa conexões inconsistentes entre frontend e servidor.

**Ação de homologação ainda pendente:** o operador deve criar uma instância externa de teste, usando o **mesmo código** do repositório, configurar suas chaves em variáveis privadas do host e validar login real, Arena e rotinas. Até isso ocorrer, o site público do Lovable Cloud deve permanecer o único backend ativo. Não ligar os crons do novo Supabase.
