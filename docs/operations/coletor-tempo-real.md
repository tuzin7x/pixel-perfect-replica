# Coletor em tempo real (servidor do dono, 23/11/2026)

**O que faz:** lê da blockchain Polygon cada aposta (`OrderFilled`, bolsas CLOB V2 da Polymarket) nos mercados de CS2 que o 7x acompanha e manda ao site em ~1 s. Antes: ~4 min (API pública da Polymarket).

**Versão 2.0.0 (24/11/2026):** assinatura em tempo real no nó da Polygon (`eth_subscribe logs`, `POLYGON_WS`, padrão `wss://polygon-bor-rpc.publicnode.com`): cada aposta chega ~0,6 s depois do bloco (antes ~3 s, consulta a cada 1,5 s). A consulta periódica continua como reserva; nada é enviado duas vezes (tx:logIndex). Atualizar: `curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/live/collector -o /opt/7x-live/collector.mjs && systemctl restart 7x-live`.

**Peças**
- `services/live-collector/collector.mjs`: sem dependências, Node 18+. Guarda só o último bloco lido (`/var/lib/7x-live`). Não guarda chave de banco; só `LIVE_INGEST_TOKEN`.
- Site: `/api/public/live/tokens` (quais tokens vigiar), `/api/public/live/fills` (recebe logs brutos; o site decodifica com `polymarket/live-fill-decode.ts`, filtra e grava `live_fills`, migração 0193), `/api/public/live/collector` (entrega o arquivo do coletor).
- `live_fills` é append-only e separada de `wallet_trades`; `loadIntegrityInput` junta as duas sem contar em dobro (mesma transação + carteira + mercado + lado). A coleta de 1 min continua como reserva.
- Aviso na tela: Realtime em `wallet_match_events` e `live_fills` (só admin, aba visível).

**Instalação (Ubuntu 24.04, como root)**
1. Gere a senha no servidor: `openssl rand -hex 32` e copie.
2. No Lovable: Cloud › Secrets › adicione `LIVE_INGEST_TOKEN` com essa senha.
3. No servidor: ver os comandos no fim deste arquivo.

**Verificar:** `journalctl -u 7x-live -f` mostra "enviados N · gravados N · atraso X s".

**Desligar:** `systemctl disable --now 7x-live` (a coleta de 1 min continua sozinha).

## Comandos
```
apt-get update && apt-get install -y nodejs
mkdir -p /opt/7x-live
curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/live/collector -o /opt/7x-live/collector.mjs
printf 'LIVE_INGEST_TOKEN=%s\n' 'COLE_A_SENHA_AQUI' > /etc/7x-live.env && chmod 600 /etc/7x-live.env
cat > /etc/systemd/system/7x-live.service <<'UNIT'
[Unit]
Description=7x coletor em tempo real
After=network-online.target
Wants=network-online.target
[Service]
EnvironmentFile=/etc/7x-live.env
ExecStart=/usr/bin/node /opt/7x-live/collector.mjs
Restart=always
RestartSec=3
DynamicUser=yes
StateDirectory=7x-live
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload && systemctl enable --now 7x-live
journalctl -u 7x-live -f
```
