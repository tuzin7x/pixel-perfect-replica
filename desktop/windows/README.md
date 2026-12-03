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
