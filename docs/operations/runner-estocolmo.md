# Executor do GitHub no servidor de Estocolmo (dona, 2026-11-24)

Com o repositório privado, as tarefas do GitHub (testes, montagem do site, âncora do histórico, sincronizações) rodam
no servidor `polybot` (2 vCPUs, 4 GB) em vez dos servidores do GitHub: sem limite de minutos, sem custo extra.
O executor roda num usuário separado (`runner`), sem acesso à chave da Polymarket (`/etc/7x-copytrade.env`, só root),
com prioridade baixa e no máximo 1 das 2 CPUs: o coletor e o copytrade nunca ficam sem processador.

## 1. Preparar (no terminal do servidor, como root)

```bash
apt-get update && apt-get install -y jq unzip git curl build-essential && id runner || useradd -m -s /bin/bash runner
```

## 2. Pegar o código de registro no GitHub

GitHub › repositório › **Settings › Actions › Runners › New self-hosted runner** › Linux › x64.
A página mostra os comandos "Download" e "Configure" com um **token** (vale 1 hora). Não mande o token no chat.

## 3. Instalar como usuário `runner`

```bash
su - runner
```

Cole os comandos de **Download** da página do GitHub (mkdir actions-runner, curl…, tar…). Depois o **Configure**,
acrescentando o rótulo do 7x:

```bash
./config.sh --url https://github.com/tuzin7x/pixel-perfect-replica --token TOKEN_DA_PAGINA --name polybot --labels 7x --unattended
```

```bash
exit
```

## 4. Ligar como serviço, com prioridade baixa (de volta como root)

```bash
cd /home/runner/actions-runner && ./svc.sh install runner && ./svc.sh start
```

```bash
S=$(systemctl list-units --type=service --all | grep -o 'actions.runner[^ ]*service' | head -1) && mkdir -p /etc/systemd/system/$S.d && printf '[Service]\nNice=15\nCPUWeight=20\nCPUQuota=100%%\nMemoryMax=3G\nIOWeight=20\n' > /etc/systemd/system/$S.d/limits.conf && systemctl daemon-reload && systemctl restart $S && systemctl status $S --no-pager | head -5
```

## 5. Ligar no GitHub

GitHub › repositório › **Settings › Secrets and variables › Actions › Variables › New repository variable**:
nome `ACTIONS_RUNNER`, valor `self-hosted`. A partir daí todas as tarefas rodam no servidor.
Para voltar aos servidores do GitHub, apague a variável.

## 6. Deixar o repositório privado

GitHub › **Settings › General › Danger Zone › Change repository visibility › Private**.
Executor próprio só é seguro com repositório privado.

## Conferir

```bash
journalctl -u 'actions.runner*' -f
```

A página Settings › Actions › Runners mostra "polybot · Idle" (verde) quando está pronto.
