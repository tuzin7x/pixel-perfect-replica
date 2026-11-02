# CitoAPI no CS2 Intelligence (modo de teste privado)

O código da API está implementado, mas **não há chave instalada pelo GitHub**. A CitoAPI usa o cabeçalho \`x-api-key\`, e a credencial deve existir somente no backend hospedado.

## Configuração segura

1. Crie ou recupere sua chave CitoAPI usando seu próprio painel. Não envie a chave pelo chat nem por commit.
2. Em **Lovable → Settings → Secrets**, salve o nome exato \`CITO_API_KEY\` com o valor da chave.
3. Abra o site publicado e entre na conta **administradora**. No painel Administração, use **CitoAPI ao vivo → Consultar partidas ao vivo**.
4. Selecione uma partida e faça consultas manuais a **Estado**, **Scoreboard**, **Jogadores**, **Vetos** para verificar os campos.
5. A consulta nunca é feita do browser: passa por server function autenticada e exige a função \`has_role(..., 'admin')\`.

## Proteção de cota e licença

- **Sem auto polling** ou importação em massa neste estágio. Cada clique pode gastar uma chamada; existe cache por processo de 120 segundos, mas servidores diferentes podem ter caches diferentes.
- Os dados da Cito não são gravados nas tabelas públicas nem exibidos nas páginas públicas.
- Você mencionou licença sem uso comercial. Antes de disponibilizar os dados aos visitantes, confirme o que sua licença permite quanto a publicação, uso pessoal, armazenamento e redistribuição.
- Os dados Free/Starter podem chegar cerca de 60 segundos atrasados. A API também devolve \`X-Cito-Data-Delay-Seconds\`, apresentado quando disponível.
- Não use SSE contínuo no plano gratuito: a própria documentação informa cobrança equivalente a uma consulta a cada 15 segundos. Em 500 chamadas mensais, isso esgota a cota rapidamente.
- Não há relação automática entre o ID PandaScore e o ID CitoAPI. Para combinar jogos com segurança será preciso validar equipes, torneio e horário em vez de adivinhar IDs.
- Não coletamos odds nem inserimos os dados Cito em modelos de probabilidade neste estágio.

## MCP

A funcionalidade REST funciona sem configurar um servidor MCP adicional. A instalação do **MCP local** é independente da implantação do site. O script de setup oferecido pelo provedor não foi executado neste projeto porque não foi possível baixá-lo com segurança no ambiente de execução.

Referências: https://citoapi.com/docs/quickstart/ e https://citoapi.com/docs/api/cs2/live/ .
