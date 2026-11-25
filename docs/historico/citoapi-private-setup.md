# CitoAPI no CS2 Intelligence (testes com login)

O aplicativo já possui adaptador de backend para CitoAPI. Não coloque a chave em commits: mantenha `CITO_API_KEY` apenas em **Lovable → Settings → Secrets**.

## Acesso

- **Todos os usuários autenticados**, administradores ou não, podem consultar CitoAPI na página de uma partida ao vivo ou perto do início.
- **Visitantes anônimos** não conseguem chamar as funções CitoAPI; o backend exige o token Supabase válido antes de executar consultas.
- **Administração** continua acessível somente ao administrador, incluindo o painel de testes manuais.
- Os dados Cito **não são persistidos** nas tabelas públicas e não há endpoint aberto para os visitantes.
- O site tem **cadastro público e login social** neste momento. Se outras pessoas criarem contas, também poderão ver a CitoAPI, não só os dois usuários previstos. Para restringir estritamente às duas contas, depois que seu amigo concluir o cadastro, desabilite novos cadastros no Supabase/Lovable ou implemente uma lista de contas autorizadas no backend. Esconder apenas o botão de cadastro não impede acesso por API.

## Como utilizar

1. Faça login e abra uma partida que esteja `AO VIVO` ou perto do horário inicial.
2. O app consulta a CitoAPI e compara os nomes dos dois times. Somente uma correspondência única ativa a importação de dados automaticamente.
3. Carrega em sequência mapas/rounds, scoreboard, jogadores, vetos e estado. Se a fonte não trouxer algum campo, mostra indisponibilidade e não inventa valores.
4. Depois alterna rounds/mapas e scoreboard com **uma chamada a cada cinco minutos** enquanto a aba estiver aberta; atualiza a lista de jogos a cada 15 minutos.
5. Se não houver correspondência única, você pode selecionar manualmente a partida certa.

## Cota e licença

- O plano Free permite 500 chamadas a cada período de 30 dias, compartilhadas por **todas as contas e chaves da CitoAPI**, não 500 por usuário.
- O backend verifica `GET /api/v1/health` e interrompe consultas automáticas quando restarem 100 chamadas ou menos; requisições manuais ainda podem consumir a reserva.
- Duas pessoas assistindo durante várias horas podem chegar rapidamente ao limite. O cache é por processo e não é compartilhado entre diferentes instâncias do servidor.
- Informações live podem ter cerca de 60 segundos de atraso; além disso, o intervalo de consulta adiciona atraso à tela.
- A CitoAPI permite exibição em aplicativos com atribuição, sujeita ao plano e direitos de terceiros. Não revenda nem exponha a API como serviço público. Este projeto permanece destinado a testes pessoais, sem comercialização.
- Para acesso comercial, redistribuição de feed ou um produto relacionado a apostas, revise os direitos e as licenças antes de publicar esse uso.

Referências: https://docs.citoapi.com/terms/ e https://docs.citoapi.com/docs/rate-limits/
