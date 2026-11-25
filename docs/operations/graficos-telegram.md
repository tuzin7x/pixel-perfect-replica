# Imagens dos palpites no Telegram (servidor de Estocolmo)

Dona, 2026-11-25. O site monta o cartão de cada palpite do bot (`fix-bot-v1`) em SVG
(`src/lib/engine/chart-card.ts`): na hora do palpite e de novo com o resultado, quando a partida termina. O serviço
`7x-charts`, no servidor de Estocolmo, pergunta ao site a cada 20 s se há cartão esperando, converte em PNG
(`@resvg/resvg-js`) e devolve. Quem envia ao Telegram é o site (`sendPhoto`), para cada chat que quer aquela
categoria. O token do Telegram nunca vai para o servidor; o serviço usa só o `LIVE_INGEST_TOKEN` que já está em
`/etc/7x-live.env` (só lê o arquivo; o serviço 7x-live não é tocado). Rotas: `/api/public/charts/next`,
`/api/public/charts/done`, código em `/api/public/charts/service` e `/api/public/charts/package`.

Não mexe em 7x-live, 7x-copytrade, no runner do GitHub nem no polyshadow-a.

## Instalar (uma vez)

```bash
ssh root@70.34.199.35
```

```bash
apt-get install -y fonts-dejavu-core
```

```bash
mkdir -p /opt/7x-charts && cd /opt/7x-charts && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/charts/service -o charts.mjs && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/charts/package -o package.json && npm install --omit=dev
```

Teste (uma rodada; mostra "7x-charts ligado" e, se houver palpite recente, para quantos chats foi):

```bash
cd /opt/7x-charts && set -a && . /etc/7x-live.env && set +a && node charts.mjs --once
```

Deixar ligado sempre:

```bash
printf '[Unit]\nDescription=7x charts (imagens do Telegram)\nAfter=network-online.target\n[Service]\nEnvironmentFile=/etc/7x-live.env\nWorkingDirectory=/opt/7x-charts\nExecStart=/usr/bin/node charts.mjs\nRestart=always\nRestartSec=5\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/7x-charts.service && systemctl daemon-reload && systemctl enable --now 7x-charts
```

Ver o log:

```bash
journalctl -u 7x-charts -n 30 --no-pager
```

## Atualizar o código

```bash
cd /opt/7x-charts && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/charts/service -o charts.mjs && systemctl restart 7x-charts
```

## Desligar

```bash
systemctl disable --now 7x-charts
```
