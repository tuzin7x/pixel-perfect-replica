# Nova HUD 7x Intelligence (baseada na imagem de referência do usuário)

Base: `68271c1`. Não publicado. Sem mudança em picks, banco, RLS, auth, odds, cron, liquidação ou integrações.

## Interface nova
- **Shell (`app-shell.tsx`)**
  - barra superior com logo grande e subtítulo, navegação horizontal (Início, Partidas, Odds, 7x Bot, Prediction Arena NOVO, Rankings), slot de Coins "em breve" e menu da conta;
  - menu lateral com item ativo preenchido em roxo e card artístico "A inteligência que te dá vantagem no CS2";
  - abaixo de 2xl o menu lateral vira só ícones, para os jogos caberem em uma linha.
- **Painel**
  - hero editorial "PREVISÕES PROFISSIONAIS PARA CS2" com botão "Ver partidas ao vivo (n)" e 3 destaques;
  - card "Performance do 7x Bot" com dados reais: winrate geral sobre V+D, barras por BO1/BO3/BO5;
  - abas grandes em pílula com contadores, busca e botão "Filtros" que abre torneio, data, formato e mercado.
- **Linha de partida (`match-row.tsx`, `MatchRowView`)**
  - status e BO, campeonato, logos, caixa de placar e horário com contagem;
  - caixa "Palpite 7x Bot" com logo e % verde só quando há modelo registrado;
  - caixa "Odds (Polymarket)" só com cotação real;
  - botão **"Fazer palpite · unidades virtuais"**, que abre a ficha direto no palpite da Arena. Jogos ao vivo ou fechados mostram "Acompanhar" ou "Ver ficha"; jogos só da Polymarket mostram "Sem jogo oficial".
  - A linha se adapta ao espaço disponível (container queries): uma linha, duas linhas ou empilhada.
- **Coluna direita**
  - "Seu saldo" e "Recompensa diária" (Seg–Dom bloqueados) como placeholders explícitos, sem valores;
  - card da Prediction Arena com o histórico privado do usuário;
  - fontes de dados e modelo.
- Fonte de títulos trocada para Exo 2 (itálico); badges sem quebra de linha.

## Diferenças em relação à imagem (intencionais)
- Sem saldo "125 Coins", "+5 Coins", "Comprar Coins" ou custo "10 Coins": não existe backend de Coins (9C.2).
- Sem página FACEIT, Calendário ou Recompensas: não existem.
- Sem sino de notificações: não há sistema de notificações.
- Sem "Mapa 2 · 8:4": rounds por mapa não são coletados.
- Logos de times só quando a fonte oficial fornece.

## Verificação
- 643 testes, typecheck, build e eslint OK.
- 1440 px e 390 px sem rolagem horizontal e 0 erros. Telas testadas:
  - abas: Encerradas com 41 linhas; Próximas com 24, escondendo Ao vivo;
  - busca sem resultado mostra o estado vazio;
  - clicar numa linha abre a ficha;
  - "Fazer palpite" abre a ficha com o painel da Arena visível;
  - todas as páginas abrem com o shell novo.
- Capturas: Files → `nova-hud/`.

## Próximo
Bot WinRate, Arena, Odds e a ficha da partida ainda usam o layout interno anterior dentro do shell novo.
