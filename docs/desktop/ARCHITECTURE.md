# Arquitetura do app Windows 7x Intelligence

## Implementação Tauri 2

O port em `desktop/tauri` usa React e TypeScript para a interface e Rust para login, autorização, polling e operações permitidas. Os dados chegam pelos endpoints HTTPS já usados pelo WinForms. `design.mjs` extrai o CSS e o markup do HTML aprovado, as rotinas de desenho de `brain-demo.html` e uma versão isolada da sala a partir do HTML original. A sala recebe apenas dados da partida pelo bridge com a janela React. O Cérebro acende as fontes conforme o modo do registro e apresenta as evidências do feed.

No Windows, o `keyring` lê e grava bytes UTF-8 no mesmo alvo `7x Intelligence/session`. O cache usa DPAPI do usuário, vincula a cópia à conta e é limpo no logout. O renderer recebe dados e o e-mail da sessão, enquanto o Rust mantém os tokens. O updater Tauri usa o feed de releases configurado no build assinado. O instalador NSIS é por usuário e embute o bootstrapper do WebView2.

Os WebSockets da Cito e da Polymarket terminam nos coletores existentes da VPS. O cliente recebe o placar via `/events`, atualiza as odds ao receber um evento do livro de ofertas e usa polling como reserva. Agenda e encerrados vêm de consultas com vínculo verificado à Polymarket. O cliente cruza essa mesma lista com os feeds do Bot 7x e do motor de integridade. A análise detalhada do Fix usa o endpoint autenticado já utilizado pelo WinForms.

O código C# e o backend permanecem no repositório enquanto a paridade e o ciclo de instalação, sessão e desinstalação são validados. O [guia do port](../../desktop/tauri/README.md) lista o estado das verificações.

## Implementação C#

| Camada | Tecnologia | Onde |
|---|---|---|
| Linguagem / runtime | C# 5+, .NET Framework 4.8 (ja vem no Windows 10 1903+ e no 11) | `desktop/windows/*.cs` |
| UI | WinForms com desenho proprio em GDI+ (cards, placar ao vivo, graficos, animacao do login) | `SevenXWindow.cs`, `LiveBoard.cs`, `FixLive.cs`, `LoginIntro.cs`, `BotViews.cs`... |
| Sala da partida | WebView2 (Chromium/Edge) embutido, HTML/CSS/JS | `MatchRoom.cs` + `backend/match-room.html` |
| Fontes | IBM Plex Sans + JetBrains Mono embutidas como recurso | `fonts/`, `SiteFonts.cs` |
| Dados | API 7x na VPS (GoTrue + PostgREST + canal de eventos) por HTTPS | `NativeClient.cs` |
| Sessao | Gerenciador de Credenciais do Windows (CredWrite, generico, so o refresh token) | `RememberedSignIn.cs` |
| Cache local | ultima pagina de cada aba cifrada com DPAPI do usuario | `AppCache.cs` (`%LOCALAPPDATA%\7x Intelligence\pages.dat`) |
| Instalador / update | o proprio `.exe` se instala no perfil do usuario, cria atalho e desinstalador; update baixado da VPS | `Setup.cs`, `AppUpdate.cs` |
| Build | `csc.exe` do .NET Framework via `build.ps1` (sem Visual Studio), WebView2 SDK 1.0.2792.45 baixado do NuGet com SHA-256 fixo | `build.ps1` |

**Por que foi mantido:** e o app que esta em uso, ja entrega login aprovado pelo servidor, ao vivo, Fix,
Predict, Laboratorio, alertas e auto-update num unico `.exe` de ~2 MB, sem runtime extra para instalar.
Reescrever agora jogaria fora ~7 mil linhas funcionando.

**Limite honesto:** GDI+ desenha bem cards, graficos de linha e animacoes simples, mas efeitos avancados
(blur, sombras suaves, transicoes de layout, graficos ricos em tempo real) custam muito codigo. Por isso a
sala da partida ja e HTML no WebView2.

## Arquitetura alvo: Tauri 2 + React + TypeScript (+ Rust)

Preferencia do dono, e a recomendada para a v2 do desktop:

- **Tauri 2** usa o mesmo WebView2 que o app ja usa → mesma compatibilidade Windows 10/11, binario pequeno.
- **React + TypeScript** reaproveita os componentes, tema e graficos do site (`src/`), e libera
  CSS moderno, **Framer Motion** (animacoes), **Recharts / lightweight-charts / ECharts** (graficos em
  tempo real) e **Three.js/WebGL** se quiser efeitos 3D.
- **Rust** para o nativo: cofre de credenciais (`keyring` crate → Credential Manager), auto-update
  assinado (`tauri-plugin-updater`), janela "sempre no topo", notificacoes do Windows, tray.
- Instalador: `tauri build` gera MSI (WiX) e NSIS; WebView2 Evergreen bootstrapper incluido.

Migracao proposta (sem parar o app atual):
1. Criar `desktop/tauri/` com o shell Tauri e a tela de login + cofre via Rust.
2. Portar uma aba por vez (Ao vivo → Fix → Predict → Laboratorio) reaproveitando `src/`.
3. Mesmo backend e mesmas regras de acesso; o app C# continua sendo o canal de update ate a v2 cobrir tudo.

## Seguranca (o executavel pode ser inspecionado)

- Nada de segredo no cliente: o `.exe` so conhece a URL publica da API. Chave da Cito, token do Telegram,
  chave do banco simulado, JWT e senhas do Postgres ficam **so na VPS** (`backend/vps-credentials.example`
  lista os arquivos, sem valores), entregues por `systemd LoadCredential`.
- Logica estrategica (modelo, trava de coerencia, memoria privada do bot `native_7x.bot_memory`,
  `sevenx_bot_calls`) roda no Postgres/runners da VPS. Essas tabelas tem `revoke` para `anon`/`authenticated`:
  a API nunca as entrega ao app.
- O servidor so libera dados para conta aprovada (RLS + checagem de aprovacao no login).
- Sessao lembrada: Credential Manager do Windows (alvo `7x Intelligence/session`); a versao antiga em
  `session.dat` (DPAPI) e migrada e apagada na primeira abertura.
- Auditoria antes do push: varredura do repo contra os valores reais das credenciais da VPS e padroes
  (JWT, token Telegram, chave privada, URL com senha) + varredura do `.exe` gerado: 0 ocorrencias.

## Windows testado de verdade

| Windows | Arquitetura | O que foi testado |
|---|---|---|
| Windows 11 Home 10.0.26300 | x64 (AMD64) | build completo, cofre de credenciais (salvar/ler/apagar), app em uso diario |

Nao testados nesta maquina: Windows 10, x86 e ARM64. O build inclui o WebView2Loader de x64, x86 e arm64 e
compila AnyCPU, entao deve rodar neles, mas isso **nao foi verificado**.
