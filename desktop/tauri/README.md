# 7x Intelligence — Windows (Tauri 2)

A interface usa React, TypeScript e o CSS do [design aprovado](../design/app7x.html). O Rust autentica o usuário no mesmo backend do 7x e limita as operações aos endpoints usados pelo desktop. O código e o deploy da VPS são independentes deste build.

## Pré-requisitos

- Node.js LTS e npm.
- Rust stable com o alvo `x86_64-pc-windows-msvc`.
- Visual Studio Build Tools com **Desenvolvimento para desktop com C++**, MSVC e o SDK do Windows 10 ou 11.
- Redist WebView2 no Windows de desenvolvimento. O NSIS leva o bootstrapper para outros computadores.

## Compilar

```powershell
cd desktop\tauri
npm ci
npm run tauri dev
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

O instalador x64 é gerado em `desktop/tauri/src-tauri/target/release/bundle/nsis/`. Para ARM64, instale também as ferramentas ARM64 do MSVC e execute:

```powershell
rustup target add aarch64-pc-windows-msvc
npm run tauri build -- --target aarch64-pc-windows-msvc
```

### Atualização assinada

Na máquina de release, forneça `SEVENX_UPDATER_PUBLIC_KEY` (chave pública do Tauri), `SEVENX_UPDATER_ENDPOINT` (feed HTTPS independente), `TAURI_SIGNING_PRIVATE_KEY` e, se houver senha, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` pelo ambiente. Execute `npm run build:signed`. Publique apenas o artefato, a assinatura e o manifesto de atualização no canal administrado pela equipe. O botão aparece em **Ajustes** quando uma atualização é identificada.

### Verificação antes de publicar

```powershell
node scripts/scan.mjs --tracked
node scripts/scan.mjs src-tauri\target\release\bundle\nsis\<instalador.exe>
```

Os testes cobrem a normalização de odds, cálculo de acerto e histórico de resultados. O comparativo de interface deve usar o mesmo viewport e os mesmos dados dos dois lados. Valide instalação, login, reabertura com sessão lembrada, logout e desinstalação no Windows antes de remover os arquivos C# ou publicar o updater.
