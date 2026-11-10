# Os 3 passos gratuitos que só a dona consegue fazer

Preparado em 2026-11-10. O site já tem o que roda depois de cada passo; nada disso custa dinheiro.
Os nomes dos botões nos portais de terceiros podem variar um pouco.

## Passo 1 — Webhook da FACEIT (escalação e mapas minutos antes do jogo)
**O que liga:** quando uma partida oficial da ESEA / ESL Challenger League for criada ou ficar pronta, a FACEIT avisa o site, que lê os 5 jogadores de cada lado e os mapas escolhidos e grava com o nosso horário (tabela `faceit_match_observations`). Só coleta: não muda palpite.

1. Entre em https://developers.faceit.com com a sua conta FACEIT e abra o **App Studio**.
2. Crie um app (qualquer nome, por exemplo "7x") ou use um que já exista.
3. No app, abra **Webhooks** e crie uma assinatura (subscription) com:
   - **URL de destino (callback):** `https://screenshot-to-story-504.lovable.app/api/public/webhooks/faceit`
   - **Eventos:** `match_object_created`, `match_status_ready`, `match_status_finished`, `match_status_cancelled`
   - **Restrição por organizador (organizer):** `08b06cfc-74d0-454b-9a51-feda4b6b18da` (ESEA)
   - **Cabeçalho de segurança (header):** nome `x-cs2-faceit-webhook-token`, valor = o mesmo texto do segredo `FACEIT_WEBHOOK_TOKEN` do Lovable.
4. O segredo `FACEIT_WEBHOOK_TOKEN` já existe no Lovable. Se você não lembrar o valor, crie um novo (32 caracteres ou mais, letras e números), salve no Lovable (projeto → Settings → Secrets) e use o mesmo no passo 3.

**Como saber que funcionou:** em poucas horas a tabela começa a receber linhas. Consulta: `SELECT status, team1_name, team2_name, maps_picked, observed_at, match_id FROM faceit_match_observations ORDER BY observed_at DESC LIMIT 10`. No Admin, o contador de eventos FACEIT sai de 0.

## Passo 2 — Chave gratuita do OddsPapi (odds de outras casas)
**O que liga:** acesso a odds de Pinnacle, bet365 e outras casas (plano grátis: 250 requisições por mês, com histórico).

1. Crie a conta gratuita em https://oddspapi.io e copie a sua chave (API key) na área da conta.
2. No Lovable: projeto → Settings → Secrets → novo segredo com o nome exato `ODDSPAPI_API_KEY` e a chave como valor.
3. Me avise (ou só mande "chave do OddsPapi pronta").

**Importante:** este passo ainda precisa de uma passada minha depois da chave. O site já tem o cliente e uma sonda só para admin (`/api/admin/oddspapi-probe`), mas o coletor automático só é escrito depois de eu ver as respostas reais (ids do CS2, das casas e do mercado de vencedor), para não gastar a cota pequena com palpite de formato. Você não precisa fazer mais nada além de avisar.

## Passo 3 — GitHub Actions (religar o ML e a âncora diária dos selos)
Os minutos gratuitos do repositório privado acabaram em 09/11. Escolha UMA opção:

- **A. Tornar o repositório público** (mais simples; minutos ilimitados e grátis). GitHub → repositório → Settings → General → no fim da página, "Danger Zone" → Change repository visibility → Public. O código fica visível para qualquer pessoa; as chaves não ficam no código, mas confira antes se há algo que você não quer expor.
- **B. Runner no seu PC** (o código continua privado; só roda com o PC ligado). GitHub → repositório → Settings → Actions → Runners → New self-hosted runner, siga os comandos que a página mostra. Depois: Settings → Secrets and variables → Actions → aba Variables → New repository variable, nome `ACTIONS_RUNNER`, valor `self-hosted`. Os workflows do ML e da âncora já leem essa variável. Em Windows, o runner precisa do Git Bash, `jq` e Python 3.13 instalados.
- **C. Esperar 1º de dezembro.** A cota zera e o ML volta sozinho, já no ritmo que cabe nos minutos grátis (previsão a cada 2 h, treino 1 vez por dia).

**Como saber que funcionou:** em até 2 h aparece uma execução nova com sucesso em `ml_runs` (`SELECT kind, status, started_at FROM ml_runs ORDER BY started_at DESC LIMIT 3`) e a página do repositório mostra o workflow "CS2 Intelligence ML" verde.

## O que já roda sozinho, sem nenhum desses passos
- Feed de jogos, liquidação, palpites e pesquisa (agendador do Lovable).
- Verificação FACEIT de jogadores, importação de elencos e agentes de modelo (agendador do Lovable, a cada 20 min; antes dependiam do GitHub).
- Veto antes do jogo e linhas por mapa depois do jogo pelo plano grátis da CitoAPI, dentro da cota de 500 por mês.
