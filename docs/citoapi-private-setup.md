# CitoAPI no CS2 Intelligence (modo de teste privado)

O código da API está implementado, mas **não há chave instalada pelo GitHub**. A CitoAPI usa o cabeçalho \`x-api-key\`, e a credencial deve existir somente no backend hospedado.

## Configuração segura

1. Crie ou recupere sua chave CitoAPI usando seu próprio painel. Não envie a chave pelo chat nem por commit.
2. Em **Lovable → Settings → Secrets**, salve o nome exato \`CITO_API_KEY\` com o valor da chave.
3. Abra o site publicado e entre na conta **administradora**. No painel Administração, use **CitoAPI ao vivo → Consultar partidas ao vivo**.
4. Selecione uma partida e faça consultas manuais a **Estado**, **Scoreboard**, **Jogadores**, **Vetos** para verificar os campos.
5. A consulta nunca é feita do browser: passa por server function autenticada e exige a função \`has_role(..., 'admin')\`.

## Proteção de cota e licença

- **Atualização automática privada ligada somente na página de partida**, quando o administrador abre um jogo ao vivo ou próximo do horário de início. A aplicação busca automaticamente a partida correspondente na CitoAPI, desde que haja correspondência única dos nomes dos dois times. Se houver ambiguidades, solicita seleção manual, evitando misturar jogos.
- Ao abrir a partida, carrega sequencialmente os 5 conjuntos disponíveis (mapas/rounds, scoreboard, jogadores, veto e estado). Depois, **uma consulta a cada 5 minutos**, alternando overview e scoreboard, enquanto a aba está aberta. A lista de partidas é reconsultada a cada 15 minutos. A API oferece 60 segundos de delay, mas o intervalo de exibição também depende das consultas.
- O backend consulta `GET /api/v1/health` (gratuito), e **suspende as chamadas automáticas quando restarem 100 ou menos**. O total restante vale para o plano/account inteiro, inclusive usos externos; não existe franquia reservada por site. Consultas manuais continuam disponíveis.
- A camada existente mantém cache por processo de 120 segundos; servidores diferentes podem ter caches diferentes. Em múltiplas abas e instâncias do servidor, o provedor continua sendo a fonte final do limite, portanto não é garantido consumo exato de apenas uma consulta por intervalo.
- Para receber dados a cada 60 segundos continuamente durante muitas horas, são necessárias mais requisições do que o Free comporta. Não ative SSE, que consome requisições continuamente.
- Os dados da Cito não são gravados nas tabelas públicas nem exibidos nas páginas públicas.
- Você mencionou licença sem uso comercial. Antes de disponibilizar os dados aos visitantes, confirme o que sua licença permite quanto a publicação, uso pessoal, armazenamento e redistribuição.
- Os dados Free/Starter podem chegar cerca de 60 segundos atrasados. A API também devolve \`X-Cito-Data-Delay-Seconds\`, apresentado quando disponível.
- Não use SSE contínuo no plano gratuito: a própria documentação informa cobrança equivalente a uma consulta a cada 15 segundos. Em 500 chamadas mensais, isso esgota a cota rapidamente.
- Não há relação automática entre o ID PandaScore e o ID CitoAPI. Para combinar jogos com segurança será preciso validar equipes, torneio e horário em vez de adivinhar IDs.
- Não coletamos odds nem inserimos os dados Cito em modelos de probabilidade neste estágio.

## MCP

A funcionalidade REST funciona sem configurar um servidor MCP adicional. A instalação do **MCP local** é independente da implantação do site. O script de setup oferecido pelo provedor não foi executado neste projeto porque não foi possível baixá-lo com segurança no ambiente de execução.

Referências: https://citoapi.com/docs/quickstart/ e https://citoapi.com/docs/api/cs2/live/ .
