# Mapa do repositório

| Pasta | O que tem |
|---|---|
| `desktop/tauri` | **App desktop 7x (Tauri)**: o app usado hoje. Rust em `src-tauri/src` (api, main, vault), TS em `src`. Publicar: `npm run release`. |
| `desktop/windows`, `desktop/design` | App Windows antigo e o HTML de design de referência (não editar `app7x.html`). |
| `src` | Site web (TanStack/React) + motor e provedores em `src/lib` (código também usado pelos jobs da VPS). |
| `scripts` | Jobs da VPS (`7x-vps-jobs.ts`, `sevenx-wallet-live.ts`), utilitários e `check-caddy-allowlist.sh`. |
| `supabase` | Migrations SQL e funções do banco. |
| `services`, `ml` | Serviços auxiliares e estudos de modelo. |
| `docs` | Roadmap, auditorias (`audits/`), histórico e specs. |

VPS: ver `/root/LEIA-ME.md` no servidor.
