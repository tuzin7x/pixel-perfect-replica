# 7x Intelligence para Windows

O instalador WinForms abre uma janela própria e usa a API 7x na Vultr. Para compilar no Windows, execute `desktop/windows/build.ps1` com Windows PowerShell 5.1 e o .NET Framework 4.x. O instalador inclui o ícone do projeto e cria um atalho no menu Iniciar.

O login usa a conta 7x com e-mail e senha. O servidor consulta a aprovação da conta antes de liberar dados. A opção **Lembrar minha conta neste PC** guarda a sessão com a proteção do usuário do Windows. **Continuar** retoma o acesso e **Sair da conta** remove a sessão local. O ícone de alfinete mantém a janela acima das outras janelas.

Quando há uma nova versão, o botão de atualização aparece no app. Clique para baixar e aplicar a versão pelo próprio 7x.

## Dados e palpites

- A CitoAPI fornece placar, telemetria de jogadores, veto, mapas e histórico conforme a cobertura de cada partida. O bot passa no modo Ao vivo se a telemetria dos jogadores estiver desatualizada ou fora do mapa e do round corrente.
- A Polymarket fornece odds, liquidez e movimentações. O Laboratório exibe compras, vendas e filtros para carteiras de elite e indícios de mercado.
- O 7x Predict mostra as evidências dos modos Pré-match, Ao vivo e Fix. Os palpites, entradas, vendas e resultados do bot usam uma banca simulada.

As telas históricas carregam até 100 registros por página. Em **Ajustes → Fontes e histórico**, confira o volume de dados e o último registro das fontes. O canal autenticado envia avisos imediatamente após o banco confirmar a gravação. O app atualiza a primeira página em resposta ao aviso e consulta a VPS a cada 15 segundos se o canal cair. Entradas de notificações pessoais continuam sendo consultadas pelo feed da conta.

## VPS

A configuração em `desktop/windows/backend` usa a rede Docker `7x-platform`. Restaure o arquivo PostgreSQL indicado no script e mantenha a cópia original. A configuração exclui sessões antigas e impede a execução automática dos jobs do banco de origem.

Rode `deploy-7x-native-api.sh` com `native-7x.sql` em `/opt/7x-intelligence/native-platform`. Valide o login com `smoke_7x_api.py` antes de incluir o arquivo de vhost do 7x no Caddy. As portas do Auth, REST e Storage ficam no loopback.

O runner local em `scripts/7x-vps-jobs.ts` usa os módulos do repositório para inferência de ML, fix, liquidação e importação. A unidade de systemd recebe o segredo por `LoadCredential`. Ajuste os caminhos da versão e do Python ao instalar. Valide cada job isoladamente antes de habilitar seu agendamento. O modo de importação requer as credenciais e a aprovação de licença exigidas pelo provedor existente.

Para disponibilizar o histórico expandido e o canal ao vivo, copie `scripts/7x-vps-events.ts` para a pasta de scripts da versão na VPS e execute `deploy-7x-history-events.sh` com os arquivos SQL e o vhost deste diretório. O canal usa um usuário de banco dedicado com acesso de conexão e transmite somente a identificação da coleção alterada. Os dados continuam sujeitos ao controle de acesso existente.

## Rodar, compilar e gerar o instalador

Pasta do app: `desktop/windows/`. Requisitos: Windows 10/11, Windows PowerShell 5.1, .NET Framework 4.8 (ja vem no Windows) e o WebView2 Runtime (ja vem no Windows 11). Nao precisa de Visual Studio.

```powershell
cd desktop\windows
powershell -NoProfile -ExecutionPolicy Bypass -File .uild.ps1
```

O build baixa o SDK do WebView2 1.0.2792.45 (SHA-256 conferido) para `.build-webview2/` e gera `7x Intelligence.exe` nesta pasta. Esse `.exe` **e o instalador**:

- Duplo clique (ou `& ".x Intelligence.exe"`) → instala em `%LOCALAPPDATA%\Programsx Intelligence`, cria o atalho no menu Iniciar e o desinstalador em Aplicativos.
- Rodar sem instalar: `& ".x Intelligence.exe" --launch`
- Desinstalar: `& "$env:LOCALAPPDATA\Programsx Intelligencex Intelligence.exe" --uninstall`
- Saida em outro caminho: `.uild.ps1 -OutputPath C:\saidax.exe`

O `.exe` e o SDK baixado ficam fora do git (`.gitignore`). Arquitetura, seguranca e Windows testados: `docs/desktop/ARCHITECTURE.md`.

## Bot 7x na VPS (memoria privada e palpites)

- `scripts/sevenx_bot_memory.py` + `backend/sevenx-bot-memory.{service,timer}` (a cada 5 min): le todos os mercados CS2 da Polymarket (gamma, series 10310) e chama `native_7x.bot_memory_ingest`, depois `native_7x.refresh_bot_calls()`.
- `backend/native-7x-bot-memory.sql`: tabela `native_7x.bot_memory` (cada analise: mercado, lado, odd de referencia, decisao `palpite_real`/`palpite_interno`/`passar`, motivo, resultado e revisao com carteiras/placar). Trava de coerencia por caminhos da serie (`series_paths`, `pick_scores`, `paths_prob`) para BO1/BO3/BO5: nunca dois palpites incompativeis na mesma partida.
- `backend/native-7x-bot-calls.sql`: `public.sevenx_bot_calls` (1 palpite por jogo e modo pre_match/live/fix, com revisao).
- Privado: as duas tabelas tem `revoke` para `anon`/`authenticated`; nunca vao ao app nem ao Telegram. So entradas reais (`scripts/sevenx-telegram-bank.ts`) aparecem no app e no Telegram, com tipo (ML, Handicap, Over/Under mapas, Vencedor do mapa), lado e odd exata.
- Credenciais da VPS: so arquivos listados em `backend/vps-credentials.example`, nunca no repositorio.
