# Polymarket CS2: preços de mercado com fonte e horário

Atualizado em 2026-11-03 (Etapa 5).

## Fontes (públicas, somente leitura, sem chave)
- Gamma `/events?series_id=10310` (CS2): descoberta de eventos e mercados.
- CLOB `POST /books`: livro de ofertas por token (best bid/ask, profundidade).
- CLOB WebSocket `wss://ws-subscriptions-clob.polymarket.com/ws/market`: deltas ao vivo.

Nenhum serviço pago, nenhuma carteira, nenhuma ordem. Odds nunca entram no modelo.

## Diagnóstico (antes) — causas reproduzidas com dados reais
1. **Livros válidos descartados como "velhos".** O `timestamp` do CLOB (REST e
   snapshot do WebSocket) é a *última modificação* do livro, não a hora da
   observação. O código recusava livros sem mudança há mais de 10 min. Medido:
   8 de 58 mercados vinculados apareciam "suspensos" via REST e 22 de 134
   snapshots do WebSocket eram ignorados (esses mercados nunca recebiam preço ao vivo).
2. **Descoberta frágil.** Gamma mantém ~300 eventos CS2 antigos como "abertos";
   a busca usava 2 consultas de 100 sem paginação. A cobertura dependia da ordenação.
3. **Preço escondido sem explicação.** Quando o spread era largo, a tela mostrava
   "—" sem ASK/BID/spread; 39 de 58 cards ficavam vazios.
4. **Jogos "em verificação" sumiam da aba** (ex.: FURIA × NAVI adiado sem confirmação).
5. **Sem mercados não vinculados, sem encerrados, sem palpite registrado, sem idade do preço.**
6. **Renderização**: cada delta do WebSocket (~50/s) redesenhava a página inteira.

## Depois
- Gamma paginado (até 6×100), série de CS2 apenas; mercados de mapa, totais e
  handicap ignorados e contados no diagnóstico (`sportsMarketType=moneyline`).
- Vínculo só com equipes (aliases explícitos), formato BO e horário (±150 min).
  Ambíguo ou um mercado reivindicado por dois jogos oficiais → recusado.
  Troca de adversário → sem vínculo. Mercados sem jogo oficial aparecem em
  "Não vinculados", sem odd e sem palpite.
- Livros por `POST /books` em lotes de 50 (cache 40 s). Token sem livro → "Sem livro".
- Estados de preço: negociável (spread ≤ 12¢ nos dois lados, ASK 2–98¢),
  spread largo, um lado só, sem livro, desatualizado (> 2 min sem confirmação),
  mercado encerrado (evento `market_resolved`). Odd decimal só no estado negociável.
- Idade do preço = hora da observação; com WebSocket conectado, livros recebidos
  pelo feed são reconfirmados a cada quadro. Feed caído → aviso + REST a cada 45 s,
  reconexão com espera crescente (1 s → 30 s), PING a cada 10 s, watchdog 35 s,
  atualizações agrupadas em 1 por segundo, cancelamento ao sair da página.
- Fase do jogo só pela fonte oficial: futuro, ao vivo, em verificação. Encerrados
  saem da lista ativa e ficam no filtro "Encerrados" (48 h) com palpite registrado,
  odd pré-jogo gravada (se houver) e vencedor oficial.
- Palpite registrado (ledger imutável) aparece no card com horário; probabilidade
  só para modelo registrado; "diferença bruta" modelo − ASK só com preço negociável,
  nunca chamada de edge líquido (taxas/slippage não verificados).
- Quote "em verificação" nunca habilita stake nem publicação (`verifiedPolymarketMarket`).
- Sem histórico de preços armazenado: nenhum gráfico é exibido.

## Limites
- Direitos de redistribuição comercial dos dados públicos não confirmados.
- Resolução financeira do mercado nunca liquida palpites.
- Sem armazenamento de série histórica de preços.

Referências: https://docs.polymarket.com · https://polymarket.com/tos
