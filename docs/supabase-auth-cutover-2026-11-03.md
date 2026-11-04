# Migração Auth e cutover externo: etapa segura

**Atualizado:** 2026-11-03, ambiente de produção ativo no Lovable Cloud.
**Destino preparado:** Supabase `pokureiuqwtemdynrqsw` (São Paulo).
**Não publicado:** esta branch não muda o backend ativo.

## Estado real

- Fonte: 1 usuário confirmado por e-mail e senha; novo Supabase: 1 conta confirmada e 1 identidade `email`, criada manualmente com senha própria. E-mails confirmados correspondem; UUIDs são diferentes.
- Metadados de perfil, cargos, Arena e Coins continuam arquivados em `legacy_archive` com acesso público negado e já foram restaurados na conta de destino, com remapeamento do UUID.
- A tentativa inicial de importar hashes diretamente foi bloqueada. Posteriormente o usuário criou sua conta por interface oficial do Supabase, sem fornecer senha ao assistente. A restauração transacional do perfil e da Arena passou nas verificações de integridade e RLS; os cargos admin/user já eram atribuídos pelo trigger de cadastro.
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

1. **Pendente:** validar login real com o novo Supabase no site de homologação. Cadastro, perfil, permissões e teste SQL de RLS já concluídos; autenticação end-to-end ainda não comprovada.
2. **Concluído:** registros de `legacy_archive` vinculados à identidade restaurados com remapeamento e verificação de imutabilidade. Saldo Coins=5, igual à origem; verificar XP visualmente após o login real.
3. Configurar `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` no build e `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` no backend server (nomes verificados no código).
4. Reconfigurar APIs privadas, licenças, WebSocket de odds e testar conectividade.
5. Fazer delta final de resultados e histórico por IDs/timestamps depois de pausar atualizações antigas; validar igualdade dos dados.
6. Só então ativar os 3 crons no novo banco e desligá-los na origem, garantindo que nunca haja duas instâncias concorrentes.
7. Smoke tests: login/logout, painel, histórico/WinRate, Arena, previsões pré-jogo, liquidação, realtime e reversão.

**Aviso:** A primeira sincronização de dados competitivos terminou com 10.172 linhas de domínio. Uma tentativa posterior de refresh de 518 objetos mutáveis foi parcialmente aplicada: 190 equipes e 50 torneios atualizados; o restante foi bloqueado pelo conector. A origem segue ativa, logo estes números requerem nova conferência perto do cutover.

Não publicar nem trocar os valores de ambiente até os itens acima serem confirmados.

## Evidência da etapa de conta e Arena

- 1 usuário confirmado no destino, correspondência de e-mail com a conta original verificada sem divulgar credenciais; 1 identidade de e-mail.
- `public.profiles`: 1. `public.user_roles`: `admin` e `user`. `public.arena_profiles`, `arena_picks`, `arena_coin_claims`: 1 cada.
- Campos de perfil, apelido, palpite, horário e claim conferidos contra o arquivo original, com igualdade integral dos campos exceto `user_id`/`id` de conta.
- Teste com role `authenticated` no PostgreSQL confirmou acesso da conta correta e isolamento de um UUID aleatório, sem ampliar grants ou desabilitar RLS.
- `session_replication_role` retornou a `origin` após a importação do histórico. Nenhum cron ou API do novo projeto foi ativado.
- **Não declarar migração concluída** até real sign-in, configuração backend e providers, nova sincronização delta e cutover controlado.

## Hospedagem de homologação: limitação confirmada do Lovable (2026-11-03)

A documentação oficial do Lovable em https://docs.lovable.dev/integrations/supabase informa que:
- A conexão de um projeto existente em **Settings → General → External Supabase** aparece em projetos **sem backend configurado**.
- A passagem do **backend integrado** do Lovable para um Supabase próprio **não é automática**.
- A integração Supabase externa pode ser selecionada no momento de criar um projeto novo, após associar a organização Supabase ao workspace Lovable.

O projeto original 7x Intelligence **já tem Lovable Cloud habilitado**. Portanto, não pressupor que seja possível conectar esse projeto existente diretamente ao Supabase externo pelo botão Settings/General. O caminho seguro é:
1. Criar uma nova instância de homologação **com Supabase externo escolhido na criação**, sem publicar e sem desativar a original, ou configurar outro host SSR para o mesmo repositório.
2. Garantir que a nova instância execute **o mesmo código** do GitHub, antes de configurar variáveis, evitando recriar manualmente funcionalidades. Confirmar a capacidade da plataforma de importar/sincronizar o repositório existente antes de seguir.
3. Configurar URL, chave publicável e segredo do servidor **somente no ambiente dessa instância**. Definir `VITE_AUTH_BACKEND=external-supabase`, mantendo Google OAuth oculto até configurar o provedor. Nunca commitar valores secretos.
4. O build aborta se as variáveis `VITE_SUPABASE_URL`, `SUPABASE_URL`, `VITE_SUPABASE_PROJECT_ID`, `SUPABASE_PROJECT_ID`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY` não forem coerentes com o projeto `pokureiuqwtemdynrqsw`. O CI de homologação testa a compilação com uma chave **fictícia**, portanto **não comprova login real**.
5. Testar login real, RLS, Arena, admin, consultas e rotinas numa URL de homologação. Não iniciar crons no novo Supabase antes de desabilitar os originais e realizar delta final.

**Não confundir:** o sucesso dos builds GitHub significa compatibilidade do código, não que uma instância hospedada no Supabase já esteja no ar. O repositório e o banco não fazem deploy por conta própria.
