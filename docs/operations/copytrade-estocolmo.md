# Copytrade no servidor de Estocolmo (dona, 2026-11-24)

O bot copia, em tempo real e 24 h por dia (pode desligar o PC), as carteiras seguidas em **Operações › Copytrade**
nos mercados de **Bitcoin 5 minutos**. A chave da Polymarket fica **só no servidor** (`/etc/7x-copytrade.env`, legível
só pelo root); o site nunca recebe a chave. Ele vê a compra pelo canal de negociações em tempo real da Polymarket e,
de reserva, pela blockchain (Polygon), e manda a ordem FAK na hora, dentro dos seus limites.

Começa em **modo teste**: decide tudo e mostra no site o que teria comprado, sem mandar ordem.

## 1. Instalar (uma vez, no terminal do servidor, como root)

```bash
mkdir -p /opt/7x-copytrade && cd /opt/7x-copytrade && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/exec/bot -o bot.mjs && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/exec/package -o package.json && npm install --omit=dev
```

## 2. Guardar a chave e o token (só neste servidor)

```bash
nano /etc/7x-copytrade.env && chmod 600 /etc/7x-copytrade.env
```

Conteúdo do arquivo (troque os valores; o token é o mesmo `LIVE_INGEST_TOKEN` do coletor):

```
LIVE_INGEST_TOKEN=...
POLYMARKET_PRIVATE_KEY=...
POLYMARKET_FUNDER_ADDRESS=0x...
POLYMARKET_SIGNATURE_TYPE=1
LIVE_MODE=test
```

`POLYMARKET_SIGNATURE_TYPE`: 1 = conta criada com e-mail/Google (padrão); 2 = carteira de navegador (MetaMask).
Nunca cole a chave em chat, e-mail ou no site.

## 3. Ligar como serviço (reinicia sozinho)

```bash
printf '[Unit]\nDescription=7x copytrade\nAfter=network-online.target\n[Service]\nEnvironmentFile=/etc/7x-copytrade.env\nWorkingDirectory=/opt/7x-copytrade\nExecStart=/usr/bin/node bot.mjs\nRestart=always\nRestartSec=3\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/7x-copytrade.service && systemctl daemon-reload && systemctl enable --now 7x-copytrade
```

## 4. Acompanhar

```bash
journalctl -u 7x-copytrade -f
```

O log diz `modo teste`, o país que a Polymarket vê (tem que ser **liberado**) e cada cópia com o atraso em ms.
No site, **Operações › Conta do 7x** mostra "Servidor de Estocolmo · ligado · modo teste".

## Passar para o modo real (você decide)

1. No servidor: `sed -i 's/^LIVE_MODE=.*/LIVE_MODE=live/' /etc/7x-copytrade.env && systemctl restart 7x-copytrade`
2. No site: ligar **Ordens reais** e **Copytrade real**.

Limites de teste: US$ 2 por ordem, US$ 10 por dia, cópia só de compras originais de US$ 20+ (mude no site).
**Parar tudo na hora:** botão de emergência no site, ou `systemctl stop 7x-copytrade` no servidor.

## Atualizar o bot

```bash
cd /opt/7x-copytrade && curl -fsSL https://screenshot-to-story-504.lovable.app/api/public/exec/bot -o bot.mjs && systemctl restart 7x-copytrade
```

## Regras que o bot nunca quebra

- Só manda ordem com `LIVE_MODE=live` **e** os dois botões ligados no site **e** a Polymarket dizendo que o servidor
  pode operar (geoblock). Nada disso é contornado.
- Valor fixo pelos seus limites (nunca o tamanho da carteira copiada); preço máximo = preço da carteira + a folga.
- Cada cópia (feita, recusada ou só registrada em teste) fica gravada no site e nunca é apagada.
