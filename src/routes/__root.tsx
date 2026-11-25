import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { errorText } from "../lib/error-text";
import { Toaster } from "@/components/ui/sonner";
import { friendlyErrorMessage } from "@/lib/friendly-error";
import { prepareFirstPaint } from "@/lib/first-paint/prepare";
import { installSessionMirror } from "@/lib/first-paint/session-mirror";
import { noteCacheOwner } from "@/lib/query-persist";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-primary">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

/** A tab opened before the last publish asks for page files that no longer exist: reload once to get the new site. */
export const STALE_BUILD = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|ChunkLoadError|Unable to preload CSS/i;
function reloadOnceForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem("7x-stale-reload") ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem("7x-stale-reload", String(Date.now()));
  } catch { /* no storage: still reload once */ }
  window.location.reload();
  return true;
}
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (e) => { e.preventDefault(); reloadOnceForNewBuild(); });
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    // Owner 2026-11-25 ("quando eu aperto quebra"): an old tab after a publish reloads itself instead of breaking.
    if (STALE_BUILD.test(String((error as Error)?.message ?? error)) && reloadOnceForNewBuild()) return;
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ocorreu um erro. Tente novamente ou volte ao início.
        </p>
        <p className="mt-2 text-xs text-destructive">{friendlyErrorMessage(error)}</p>
        {/* Supabase query errors are plain objects ({ code, message }), not `Error`s:
            `String(error)` printed "[object Object]" (bug hunt 2026-11-09). The technical
            cause stays available, collapsed, under the pt-BR message (designer v1). */}
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer">Detalhe técnico</summary>
          <p className="mt-1 break-words font-mono">{errorText(error, 300)}</p>
        </details>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Server only (a no-op in the browser): for a document request of /painel or /partidas/<id>
  // carrying the access-token mirror, prepares the server-rendered first paint from the
  // visitor's own RLS reads. Returns nothing and never throws or redirects (lib/first-paint).
  beforeLoad: ({ context, location }) => prepareFirstPaint(context.queryClient, location.pathname),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "7x Intelligence — Análise quantitativa de CS2" },
      {
        name: "description",
        content:
          "Plataforma de análise e previsão de partidas de Counter-Strike 2 baseada em dados.",
      },
      { property: "og:title", content: "7x Intelligence" },
      {
        property: "og:description",
        content: "Análise e previsão de partidas de CS2 baseada em dados, independente de odds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    // Loaded lazily so public pages (landing) don't download Supabase up front.
    let unsubscribe: (() => void) | null = null, cancelled = false;
    void import("@/integrations/supabase/client").then(({ supabase }) => {
      if (cancelled) return;
      // The cookie only mirrors the session kept in localStorage (first-paint/cookie.ts): on
      // every auth event (login, token refresh, logout) and once for the session found at boot.
      const stopMirror = installSessionMirror(supabase.auth);
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        // Re-audit F08: the cached data belongs to one account. Any event whose session user differs
        // from the cache's owner (A->B without an observed SIGNED_OUT, an expired session replaced by
        // another account) empties the cache before anything renders; the same user keeps it.
        const switched = noteCacheOwner(queryClient, session?.user?.id ?? null);
        if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") {
          if (switched) void router.invalidate();
          return;
        }
        // Never keep a verified-user cache after a session or identity change.
        if (event === "SIGNED_OUT") {
          queryClient.clear();
        } else {
          queryClient.removeQueries({ queryKey: ["auth", "verified_user"] });
          // Avoid refetching every match, ranking and dossier on a routine auth event.
          void queryClient.invalidateQueries({ queryKey: ["me"] });
        }
        void router.invalidate();
      });
      unsubscribe = () => { stopMirror(); data.subscription.unsubscribe(); };
    });
    return () => { cancelled = true; unsubscribe?.(); };
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster theme="dark" richColors />
    </QueryClientProvider>
  );
}
