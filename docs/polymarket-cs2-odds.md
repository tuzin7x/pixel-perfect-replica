# Polymarket CS2: preços de mercado com fonte e horário

A API pública da Polymarket é dividida em:
- Gamma: descoberta de eventos, série oficial de CS2 id 10310.
- CLOB: livros de ofertas de cada token de uma equipe.

A função no servidor consulta até 100 eventos por ordenação, valida somente mercados "Match Winner" com as mesmas duas equipes, o formato BO1/BO3/BO5 e horário compatível. Se duas partidas diferentes forem igualmente possíveis, nenhum preço é atribuído. A melhor ASK é o preço de compra mais baixo com profundidade mínima disponível, nunca uma odd teórica do modelo.

O site oferece aba Odds CS2, cards no Painel e ficha de cada jogo. O navegador verifica novas informações a cada 60 segundos. O servidor limita concorrência e reutiliza um cache curto para evitar chamadas externas em cada renderização.

As cotações são brutas e informativas, não garantem execução nem incluem taxas. Uma API pública gratuita não significa necessariamente direitos irrestritos de redistribuição comercial. Antes de habilitar operações financeiras virtuais, confirmar os direitos de uso aplicáveis.

O motor de palpites permanece independente dos preços de mercado. Por padrão, os três bots têm stake virtual 0u. Somente depois de aprovação adequada para o uso dos dados, o responsável pode ativar a configuração de servidor POLYMARKET_PAPER_QUOTES_RIGHTS_APPROVED e usar snapshots das melhores ofertas para o cálculo de stakes com os limites e validações já existentes.

Referências oficiais:
- https://github.com/Polymarket/agent-skills/blob/main/market-data.md
- https://docs.polymarket.com
- https://polymarket.com/tos

Limite atual: atualização por polling, não streaming WebSocket por tick. Uma fase posterior poderá centralizar a captura de snapshots e habilitar gráfico de evolução das odds após validar os requisitos de uso e armazenamento.
