# 7x Intelligence para Windows

O instalador WinForms abre uma janela própria e usa a API 7x na Vultr. Para compilar no Windows, execute `desktop/windows/build.ps1` com Windows PowerShell 5.1 e o .NET Framework 4.x. O instalador inclui o ícone do projeto e cria um atalho no menu Iniciar.

O login usa a conta 7x com e-mail e senha. O servidor consulta a aprovação antes de liberar dados. As notificações chegam pelo feed individual a cada 30 segundos enquanto o app estiver aberto. A simulação do fix usa a estratégia registrada `fix-paper-v1` e mostra até 20 entradas.

`Lembrar minha conta neste PC` guarda a sessão com a proteção do usuário do Windows. Na próxima abertura, `Continuar` retoma o acesso. `Sair da conta` remove a sessão local. O botão `Fixar` pede a confirmação do Windows em versões compatíveis e mostra o caminho manual nas demais.

As telas históricas carregam até 100 registros por página. Em **Ajustes → Fontes e histórico**, confira o volume de dados e o último registro das fontes. O canal autenticado envia avisos imediatamente após o banco confirmar a gravação. O app atualiza a primeira página em resposta ao aviso e consulta a VPS a cada 15 segundos se o canal cair. Entradas de notificações pessoais continuam sendo consultadas pelo feed da conta.

## VPS

A configuração em `desktop/windows/backend` usa a rede Docker `7x-platform`. Restaure o arquivo PostgreSQL indicado no script e mantenha a cópia original. A configuração exclui sessões antigas e impede a execução automática dos jobs do banco de origem.

Rode `deploy-7x-native-api.sh` com `native-7x.sql` em `/opt/7x-intelligence/native-platform`. Valide o login com `smoke_7x_api.py` antes de incluir o arquivo de vhost do 7x no Caddy. As portas do Auth, REST e Storage ficam no loopback.

O runner local em `scripts/7x-vps-jobs.ts` usa os módulos do repositório para inferência de ML, fix, liquidação e importação. A unidade de systemd recebe o segredo por `LoadCredential`. Ajuste os caminhos da versão e do Python ao instalar. Valide cada job isoladamente antes de habilitar seu agendamento. O modo de importação requer as credenciais e a aprovação de licença exigidas pelo provedor existente.

Para disponibilizar o histórico expandido e o canal ao vivo, copie `scripts/7x-vps-events.ts` para a pasta de scripts da versão na VPS e execute `deploy-7x-history-events.sh` com os arquivos SQL e o vhost deste diretório. O canal usa um usuário de banco dedicado com acesso de conexão e transmite somente a identificação da coleção alterada. Os dados continuam sujeitos ao controle de acesso existente.
