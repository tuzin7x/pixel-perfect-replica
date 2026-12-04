# 7x Intelligence

## App para Windows

O port para Tauri 2 está em [`desktop/tauri`](desktop/tauri/README.md). O [design aprovado](desktop/design/app7x.html) é a referência da interface. A migração do instalador e da sessão ainda precisa passar na validação Windows antes da retirada do C#.

O aplicativo acompanha partidas de CS2 com mercado confirmado na Polymarket. Ele usa a API do 7x na VPS para login, agenda, histórico, alertas e análises. Consulte o [guia do app para Windows](desktop/windows/README.md) para instalar, atualizar ou compilar.

| Área | O que mostra |
| --- | --- |
| **Ao vivo** | Placar da série e do mapa, rounds, jogadores, HP, armas, log e transmissões disponíveis. |
| **Resultados** | Desempenho da banca simulada, partidas encerradas e mercados da Polymarket. |
| **Fixers** | Laboratório do 7x com veto, histórico por mapa, evidências e fluxo de carteiras. O índice indica padrões de mercado que merecem investigação. |
| **Operações** | Carteiras e movimentações com links para a Polymarket. |
| **7x Predict** | Entradas simuladas, decisões de passar e evidências dos modos Pré-match, Ao vivo e Fix. |

O 7x usa a CitoAPI para dados esportivos e a Polymarket para odds, liquidez e movimentações. A previsão pré-jogo aproveita a regressão logística calibrada, com Elo como alternativa. No modo Ao vivo, o motor exige dados recentes dos jogadores alinhados ao mapa e ao round. A odd, as taxas e a liquidez entram na avaliação do valor esperado. O resultado da banca é simulado.

## Aplicação web legada

Monitor de integridade para partidas de CS2 com mercado na Polymarket. O site acompanha o dinheiro que entra em cada
partida em tempo real, aponta comportamento suspeito de carteiras (possível manipulação de resultado) e permite operar
pela conta de cada usuário, sem que o servidor guarde chaves privadas.

Site: https://screenshot-to-story-504.lovable.app (fechado: cada conta nova espera aprovação da dona).

## O que o site faz

| Área | O que mostra |
| --- | --- |
| **Início** | Resumo público do monitor (partidas acompanhadas, volume, alertas). |
| **Partidas** | Página de cada série: placar, mapas e rounds ao vivo, odds, mercados encerrados com vencedor e volume, últimas operações (inclusive as que ainda não entraram no bloco). |
| **Fixers** | Índice de manipulação (`fix-v7`) em 6 passos, carteiras suspeitas, contas novas pela idade real, reincidentes, alertas no sino e no Telegram. |
| **Operações** | Carteiras seguidas, copytrade (observar, simular ou copiar dentro dos limites), aposta rápida e posição fixável em picture-in-picture. |
| **7x Predict** | Histórico do bot de palpites (pausado desde a política p14) e liquidação dos registros antigos. |

Tudo o que é índice, alerta ou "smart money" é exibição: nunca vira palpite, resultado ou liquidação.

## Arquitetura

```
src/                 aplicação TanStack Start (React + funções de servidor) publicada pelo Lovable
  routes/            páginas e rotas de API (/api/public/* para coletores e jobs agendados)
  features/          telas por área (terminal, operations, …)
  lib/               regras puras e acesso ao banco (engine/ = matemática testada, polymarket/ = leitura da Polymarket)
services/
  live-collector/    coletor em tempo real (logs OrderFilled da Polygon por WebSocket) → /api/public/live/fills
  copytrade/         executor de ordens da conta principal (servidor próprio, chave só no servidor dele)
ml/                  pesquisa de modelos em Python (fora de produção desde a política p12)
drizzle/migrations/  migrações SQL do Supabase, numeradas e só aditivas
scripts/             testes de travas do banco, rubrica, âncora do ledger e utilitários
docs/                regras, operações, pesquisa e diário de decisões (docs/historico/ guarda relatórios antigos)
```

Banco: Supabase (Postgres com RLS; só o service role escreve). Hospedagem e publicação: Lovable.

## Regras do projeto

As regras valem para qualquer pessoa ou agente que mexa no código:

- [`AGENTS.md`](AGENTS.md): lista curta e obrigatória (R00–R67).
- [`docs/regras/regras-detalhadas.md`](docs/regras/regras-detalhadas.md): texto completo de cada regra.
- [`docs/agents/diario-decisoes.md`](docs/agents/diario-decisoes.md): decisões e pré-registros datados.

Pontos que não mudam: custo adicional zero sem autorização (R00), nada de dado simulado (R10), tabelas de histórico
só aceitam inserção (R22), chaves privadas nunca no site nem no banco em texto puro (R58, R66).

## Rodar localmente

```bash
bun install
```

```bash
bun run dev
```

```bash
bun run test
```

As variáveis de ambiente ficam no Lovable e no Supabase; nenhum segredo é versionado. Os testes não precisam de rede.

## Publicação

1. Commit na branch de desenvolvimento e PR para `main` (o CI roda no push em `main`).
2. `main` → `feature/7x-wallet-tracker-v2` (branch conectada ao Lovable).
3. Migrações novas aplicadas antes do deploy, cada uma terminando com `NOTIFY pgrst, 'reload schema';`.
4. Deploy pelo Lovable.

Não reescreva o histórico publicado (sem force push nem rebase): o Lovable perde o histórico do projeto.

## Branches fixas

| Branch | Uso |
| --- | --- |
| `main` | código revisado |
| `feature/7x-wallet-tracker-v2` | sincronizada com o Lovable (publicação) |
| `ledger-anchor` | âncoras das cadeias de selos do ledger (R34) |
| `lovable-sync` | sincronização do Lovable |
