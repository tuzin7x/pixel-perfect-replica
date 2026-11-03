# Aurora e PARIVISION ausentes no Bot WinRate

Relato: o usuário viu o bot escolher Aurora e PARIVISION, os times venceram,
mas os dois confrontos não aparecem nem em “Todos”. Na imagem existem 4 vitórias,
3 derrotas e 2 anulações; ela não permite identificar os jogos anulados.
O usuário confirmou os confrontos **Aurora x G2** e **PARIVISION x Liquid**, ambos
ausentes inclusive em “Todos”. Os horários exatos ainda precisam ser conferidos.

## Evidência obtida pelo Codex

- Fonte revisada em `main` no commit `ada31f5`.
- `getPregameOpinionHistory` lista e conta apenas `pregame_opinions`.
- Também existem registros imutáveis em `bot_picks`, `bot_catalog_signals` e
  previsões em `predictions`. A presença em outra tabela ainda é hipótese;
  não foi confirmada para esses dois jogos.
- O texto de cobertura usa o início de `pregame_opinions`; não é prova de que
  nunca houve palpite anterior em outro registro.
- Consulta real de leitura bloqueada no proxy: `Tunnel connection failed:
  403 Forbidden`. Destino: backend do projeto Lovable. Não foi possível testar
  a autorização do banco nem ler os registros de Aurora/PARIVISION.
- Não há conector Lovable disponível para encaminhar esta investigação.

## Próxima ação no Lovable ou em sessão autorizada do banco

Executar [a consulta somente leitura](missing-aurora-parivision-picks.sql).
Ela reúne os jogos oficiais e os registros existentes dos quatro históricos,
com IDs, equipes escolhidas, horários originais e liquidação. Não inclui tokens
nem dados pessoais e não executa INSERT/UPDATE/DELETE.

Para cada jogo, determinar:

1. Qual linha prova a escolha antes do início? Mostrar o ID e o horário real.
2. O confronto e o resultado oficial correspondem às mesmas equipes?
3. O palpite está em outro histórico, pendente, anulado ou nunca foi persistido?
4. Se há registro válido em outro histórico, corrigir a leitura para que ele seja
   acessível sem criar um novo palpite retroativo nem duplicar o mesmo jogo.
   Separar modos legados e previsões sem escolha explícita; não somar tudo ao
   winrate atual sem uma regra de identidade, proveniência e deduplicação.
5. Se está pendente, corrigir a causa da liquidação e repetir o reconciliador
   existente. Se já foi anulado por erro, preservar a linha original e decidir
   uma correção auditável; não burlar o gatilho de imutabilidade.
6. Se só foi exibido no Painel e nunca gravado, não fabricar a vitória depois.
   Corrigir a gravação dos próximos palpites e explicar o que pode ser provado
   sobre esses jogos a partir de evidência anterior ao início.

Aceite: cada jogo deve ser localizado e ter causa documentada. Uma vitória só
entra com registro anterior ao jogo e resultado oficial confirmado; lista e
contadores devem concordar. Incluir teste do caso real antes de publicar.

Estado desta entrega: diagnóstico preparado, **não executado no banco**, sem
alteração no aplicativo, nos contadores ou nos resultados. Nenhuma tarefa foi
enviada ao Lovable. O domínio do backend foi acrescentado ao rascunho de rede,
preservando os domínios anteriores; o runtime continua sem essa liberação.
