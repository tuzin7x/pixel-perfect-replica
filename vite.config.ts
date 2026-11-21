// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort). For
//     local development without MCP on Windows, the MCP plugin is disabled.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Importar o plugin MCP apenas se não estiver em Windows ou se for modo de build específico
let mcpPlugin = null;
try {
  // O plugin pode falhar no Windows devido a problemas de path - tentar importar dinamicamente
  const { mcpPlugin: loadedPlugin } = require("@lovable.dev/mcp-js/stacks/tanstack/vite");
  mcpPlugin = loadedPlugin;
} catch (e) {
  console.warn("Aviso: Plugin MCP não carregado (possível incompatibilidade de ambiente):", e.message);
}

export default defineConfig({
  plugins: mcpPlugin ? [mcpPlugin()] : [],
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    // Also split route loaders and pending components out of the main bundle
    // (default splits only component/error/notFound): the Painel's pending view
    // and loaders pulled the signed-in shell, queries and Supabase into the
    // landing's first load (performance review 2026-11-09).
    router: {
      codeSplittingOptions: {
        defaultBehavior: [["loader"], ["component"], ["pendingComponent"], ["errorComponent"], ["notFoundComponent"]],
      },
    },
  },
});