# Palpites com histórico de 2026 + jogos recém-encerrados

## Acesso aos dados

A página /painel e a ficha de cada jogo usam `getPregameInsights`, uma função autenticada que lê o Supabase. Ela consulta apenas os times dos confrontos solicitados, e usa resultados finalizados cuja data de início é >= 2026-01-01 UTC e < instante da consulta. Todos os IDs de origem são preservados; resultados duplicados são removidos. Não consulta uma API paga da PandaScore por visualização de página.

A rotina histórica `history_2026` continua preenchendo o mesmo banco; não é necessário aguardar toda a coleta para produzir resumos quando o confronto já tiver amostra suficiente. O painel consulta novas análises a cada três minutos, incorporando o que foi salvo desde a última visita.

## Segurança temporal e evidências
- Nunca usar partidas em andamento, apenas agendadas, canceladas, empatadas ou sem dois adversários como resultados finalizados.
- Resultado de 2026 importa para treino e contexto, mas a forma recente recebe peso exponencial, meia-vida de 45 dias. Uma equipe sem resultados confirmados nos últimos 120 dias não decide o palpite apenas por forma histórica.
- Comparar forma de ambos os lados, confronto direto e Valve VRS datado, quando disponível. Sinais conflitantes podem gerar "Jogo equilibrado" sem escolha.
- A forma ponderada usa escala 0 a 100 como indicador descritivo. **Não é probabilidade de vitória.** Percentuais de vitória são exibidos apenas quando previstos por modelo registrado e validado.
- Ao encerrar jogo e receber resultado oficial via cron PandaScore de status live, o serviço grava o placar e o cron avalia se precisa registrar novas previsões. Probabilidades registradas antes do jogo permanecem imutáveis.
- Jogos recém-encerrados atualizam o palpite qualitativo independentemente de o modelo estatístico ter atingido as 50 séries mínimas.

## Limites

O histórico de 2026 está em importação progressiva. A análise usa somente registros já existentes e válidos no banco, não inventa cobertura para equipes sem jogos oficiais disponíveis na fonte. O leitor traz uma amostra recente por grupo de oito equipes (até 500 jogos no grupo) para evitar baixar milhares de linhas no navegador; isso pode limitar confrontos diretos muito antigos.

Próximos incrementos: mapa confirmado e resultado por mapa, trocas de elenco comprovadas, mais granularidade no histórico de força dos oponentes e backtests anuais por tipo BO1/BO3/BO5.
