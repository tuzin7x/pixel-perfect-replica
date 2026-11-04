# Migração Auth e cutover externo: etapa segura

**Atualizado:** 2026-11-03, ambiente de produção ativo no Lovable Cloud.
**Destino preparado:** Supabase `pokureiuqwtemdynrqsw` (São Paulo).
**Não publicado:** esta branch não muda o backend ativo.

## Estado real

- Fonte: 1 usuário confirmado com login por e-mail e senha bcrypt, 1 identidade `email`; novo Supabase: 0 usuários/identidades.
- Metadados de perfil, cargos, Arena e Coins estão arquivados em `legacy_archive` com acesso público negado; ainda não foram habilitados.
- Uma tentativa de importação de Auth pelo conector foi recusada por uma proteção da plataforma. **Nada foi escrito** em `auth.users`, `auth.identities` ou `public.profiles` do destino.
- Nunca transportar sessões, refresh tokens, chaves JWT ou senhas em texto puro; exigir novo login após a troca.

## Opções de migração de identidade

**Preferencial, com acesso autorizado aos dois bancos:** seguir o guia oficial de transferência Auth entre projetos em https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects, que cobre preservação dos hashes das senhas via export/import. Em ambiente administrativo privado, usar utilitários oficiais `pg_dump`/`psql` ou Supabase CLI; exportar somente `auth.users` e `auth.identities`, excluindo sessões/tokens de autenticação e objetos internos Supabase. **Não inserir URLs de banco, hashes, senhas ou dumps no GitHub, no chat, em logs ou em commits.** Validar dependências do gatilho `on_auth_user_created` e restaurar as linhas históricas de `legacy_archive` de forma transacional com IDs originais, evitando duplicação de perfil/cargo.

**Alternativa se o banco Lovable não fornecer exportação Auth:** administrador cria conta por convite no painel Auth do novo Supabase e define sua senha diretamente no provedor. Antes de restaurar registros vinculados, verificar posse de e-mail de ambos os lados e criar um mapeamento explícito de UUID, aplicando-o a `profiles`, `user_roles`, `arena_profiles`, `arena_picks`, `arena_coin_claims`. Nunca conceder admin por simples semelhança de nickname.

## Adaptação de Google OAuth

O site usa `lovable.auth.signInWithOAuth("google")` no backend atual. Para o externo, esta branch suporta:

| Configuração de build | Efeito |
|---|---|
| Sem `VITE_AUTH_BACKEND` | Mantém Google Lovable, sem mudança para site atual |
| `VITE_AUTH_BACKEND=external-supabase`, sem `VITE_GOOGLE_OAUTH_ENABLED` | Oculta Google, mantém email/senha |
| `VITE_AUTH_BACKEND=external-supabase` e `VITE_GOOGLE_OAUTH_ENABLED=true` | Usa `supabase.auth.signInWithOAuth` nativo |

Só ativar Google após configurar provedor, credenciais e URLs de callback no novo Supabase. Não expor `SUPABASE_SERVICE_ROLE_KEY` no cliente.

## Passos pendentes antes do cutover

1. Finalizar importação Auth e validar login real com a conta do proprietário, RLS e permissões de admin.
2. Restaurar os registros de `legacy_archive` vinculados à identidade e conferir Coins/XP, preservando histórico imutável.
3. Configurar `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` no build e `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` no backend server (nomes verificados no código).
4. Reconfigurar APIs privadas, licenças, WebSocket de odds e testar conectividade.
5. Fazer delta final de resultados e histórico por IDs/timestamps depois de pausar atualizações antigas; validar igualdade dos dados.
6. Só então ativar os 3 crons no novo banco e desligá-los na origem, garantindo que nunca haja duas instâncias concorrentes.
7. Smoke tests: login/logout, painel, histórico/WinRate, Arena, previsões pré-jogo, liquidação, realtime e reversão.

**Aviso:** A primeira sincronização de dados competitivos terminou com 10.172 linhas de domínio. Uma tentativa posterior de refresh de 518 objetos mutáveis foi parcialmente aplicada: 190 equipes e 50 torneios atualizados; o restante foi bloqueado pelo conector. A origem segue ativa, logo estes números requerem nova conferência perto do cutover.

Não publicar nem trocar os valores de ambiente até os itens acima serem confirmados.
