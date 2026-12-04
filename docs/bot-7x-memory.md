# Bot 7x na VPS — estado em 2026-12-04

Ponto de partida para continuar o trabalho (humano ou outro agente).

## Onde roda
- VPS: `/opt/7x-intelligence/` (scripts em `releases/bot-observer-v1/scripts`), Postgres no container `7x-platform-db`, banco `sevenx`.
- Units systemd: `desktop/windows/backend/*.service|*.timer` (copia fiel da VPS).
- Segredos: arquivos em `/opt/7x-intelligence/native-platform/` entregues via `LoadCredential` (nomes em `desktop/windows/backend/vps-credentials.example`). Nunca no git.

## Memoria privada do bot
- Coletor: `scripts/sevenx_bot_memory.py` (timer `sevenx-bot-memory`, 5 min). Le todos os mercados CS2 da Polymarket (gamma `series_id=10310`) e chama `native_7x.bot_memory_ingest(jsonb)` + `native_7x.refresh_bot_calls()`.
- SQL: `desktop/windows/backend/native-7x-bot-memory.sql` — `native_7x.bot_memory` (mercado, lado, odd de referencia, decisao `palpite_real|palpite_interno|passar`, motivo, liquidacao 1/0, revisao).
- Trava de coerencia: `series_paths(fmt)` enumera os placares possiveis (BO1/BO3/BO5), `pick_scores(...)` diz em quais caminhos cada palpite ganha e `paths_prob` exige que todos os palpites da partida possam ganhar juntos. Palpite incompativel vira `passar`.
- `desktop/windows/backend/native-7x-bot-calls.sql` — `public.sevenx_bot_calls`: 1 palpite por jogo e modo (`pre_match|live|fix`) + revisao e placar `native_7x.bot_calls_scoreboard`.

## Regras
- Memoria e palpites internos nunca vao ao app nem ao Telegram (sem grant a `anon`).
- So entradas reais (`scripts/sevenx-telegram-bank.ts`) aparecem, com tipo (ML/Handicap/Over-Under/Mapa), lado e odd exata.
- Nao inventar dados; nao versionar segredos.
