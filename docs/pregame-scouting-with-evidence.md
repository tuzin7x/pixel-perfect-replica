# CS2 Intelligence · leitura pré-jogo com fontes reais

## Publicação versus aposta virtual
- Cada partida CS2 futura com mercado de vencedor da série correspondente, fresco e líquido na Polymarket recebe **análise informativa**, mesmo quando o algoritmo não encontrou um lado com vantagem.
- Cada card exibe distribuição 50/50 neutra ou um **índice exploratório** derivado de resultados reais, com encolhimento estatístico, e as decisões independentes de Sniper, Analista e Caçador de Zebras.
- O índice de forma é propositalmente limitado a 44–56% e **não é uma probabilidade calibrada nem um win rate observado**. Quando nenhum dos dois times tiver 3 séries anteriores válidas, é 50/50 neutro. Por decisão conservadora, o ranking e preço da Polymarket nunca modificam esse percentual.
- Se existe modelo registrado **antes** do jogo e ainda ativo, prioriza-se a previsão originalmente gravada.
- O Sniper só aponta lado com modelo registrado acima de 68% e histórico de 10 partidas recentes por equipe; o Analista considera vantagem da estimativa verificada/índice; o Caçador só sugere azarão quando a previsão registrada já o favorecia. A classificação identifica o azarão, não o motivo técnico.
- O histórico oficial de Bot WinRate e ROI **não é povoado por índices informativos**. Ele só recebe snapshots pré-jogo após todos os filtros estatísticos e de uso de odds, e nunca usa jogos já concluídos para inventar acertos.

## Fundamentação factual
O resumo apresenta vitórias/derrotas recentes, retrospecto direto (quando existente), formato da série, modalidade LAN/online se confirmada na ficha e riscos de escalação, vetos e condições do dia. Nunca inventar jogadores ausentes, mudanças de elenco, data de notícia, travel fatigue, mapas jogados ou estatísticas individuais.

Na ficha da partida, somente sob solicitação explícita `includeNews:true`, a busca Firecrawl do servidor descobre artigos atuais e, caso falhe, links indexados de redes sociais. Os links incluem título e domínio para checagem manual. **Manchete ou post não confirmado jamais altera a probabilidade**, pois nem todo resultado fornece data de publicação, autenticidade da conta ou evidência de que o evento impacta a equipe atual. A plataforma não apresenta alegação sem fonte como um fato. Nenhuma busca automática é executada ao abrir o painel geral.

Busca com cache de 60 minutos, no máximo 24 consultas por dia por processo do servidor, respeitando os limites do Firecrawl. A lista não tem garantia de cobrir todas as redes. Quando não houver fonte, registra a ausência, sem fabricar explicação. A chave permanece somente no servidor.

## Próximas evidências úteis para melhorar a previsão
- Histórico datado de elencos, substituições e stand-ins confirmados, com fonte oficial verificável.
- Resultados por mapa, vetos realmente confirmados, taxa de escolha e lado CT/T com data e adversário.
- Força dos adversários enfrentados por equipe, calculada no **momento histórico** de cada partida, sem vazamento temporal.
- Validação cronológica de cada estratégia separada por BO1/BO3/BO5 e por região.
- Calibração por Brier, Log Loss, acurácia e comparação com Elo. Um modelo só entra em uso quando supera a referência de forma conservadora. Alta taxa de acerto isolada não garante retorno.

## Limites operacionais
Mercados adicionais dependem de cobertura da Gamma, precisão de nomes e data/formato; a busca está limitada a 80 livros por atualização e não afirma que mercados ausentes não existam. A importação histórica segue o cron de histórico oficial PandaScore. Atualização de odds em tempo real é distinta de atualização de resultados e de treino.

As avaliações exploratórias não são aconselhamento financeiro nem garantem uma vantagem estatística.
