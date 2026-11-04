import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { googleAuthFlow } from "@/lib/auth-provider-mode";
import { Brand } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function safeRedirect(r: unknown): string {
  if (typeof r !== "string") return "/painel";
  try {
    const u = new URL(r, "http://x");
    if (u.origin !== "http://x" && typeof window !== "undefined" && u.origin !== window.location.origin) return "/painel";
    const path = u.pathname + u.search;
    return path.startsWith("/") && !path.startsWith("//") && path !== "/auth" ? path : "/painel";
  } catch {
    return "/painel";
  }
}

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { redirect?: string | undefined } => ({
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Entrar — 7x Intelligence" },
      { name: "description", content: "Acesse sua conta na plataforma 7x Intelligence." },
      { property: "og:title", content: "Entrar — 7x Intelligence" },
      { property: "og:description", content: "Acesse sua conta na plataforma 7x Intelligence." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { redirect } = Route.useSearch();
  const navigate = useNavigate();
  const target = safeRedirect(redirect);
  const googleFlow = googleAuthFlow(import.meta.env["VITE_AUTH_BACKEND"], import.meta.env["VITE_GOOGLE_OAUTH_ENABLED"]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) navigate({ to: target, replace: true });
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) navigate({ to: target, replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [navigate, target]);

  const signIn = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: String(f.get("email")),
      password: String(f.get("password")),
    });
    setBusy(false);
    if (error) toast.error(error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : error.message);
  };

  const signUp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email"));
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email,
      password: String(f.get("password")),
      options: { emailRedirectTo: window.location.origin, data: { display_name: String(f.get("name") || "") } },
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (!data.session) setSent(email);
  };

  const google = async () => {
    if (googleFlow === "native") {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin + "/auth" },
      });
      if (error) toast.error("Google indisponível neste Supabase. Entre com e-mail e senha.");
      return;
    }
    if (googleFlow === "hidden") return;
    const result = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin + "/auth" });
    if (result.error) toast.error("Não foi possível entrar com o Google.");
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background bg-grid px-4">
      <div className="absolute inset-0 bg-hero" />
      <div className="relative w-full max-w-sm rounded-xl border bg-card p-6 shadow-card">
        <Brand className="mb-6" />
        {sent ? (
          <div className="space-y-2">
            <h1 className="text-lg font-semibold">Confirme seu e-mail</h1>
            <p className="text-sm text-muted-foreground">
              Enviamos um link de confirmação para <span className="text-foreground">{sent}</span>. Depois de confirmar, entre com sua senha.
            </p>
            <Button variant="outline" className="mt-4 w-full" onClick={() => setSent(null)}>
              Voltar
            </Button>
          </div>
        ) : (
          <Tabs defaultValue="entrar">
            <TabsList className="mb-4 grid w-full grid-cols-2">
              <TabsTrigger value="entrar">Entrar</TabsTrigger>
              <TabsTrigger value="criar">Criar conta</TabsTrigger>
            </TabsList>
            <TabsContent value="entrar">
              <form onSubmit={signIn} className="space-y-3">
                <Field id="si-email" name="email" label="E-mail" type="email" />
                <Field id="si-pass" name="password" label="Senha" type="password" />
                <Button type="submit" variant="signal" className="w-full" disabled={busy}>
                  Entrar
                </Button>
              </form>
            </TabsContent>
            <TabsContent value="criar">
              <form onSubmit={signUp} className="space-y-3">
                <Field id="su-name" name="name" label="Nome" required={false} />
                <Field id="su-email" name="email" label="E-mail" type="email" />
                <Field id="su-pass" name="password" label="Senha (mín. 8 caracteres)" type="password" minLength={8} />
                <Button type="submit" variant="signal" className="w-full" disabled={busy}>
                  Criar conta
                </Button>
              </form>
            </TabsContent>
            {googleFlow !== "hidden" && (
              <>
                <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> ou <span className="h-px flex-1 bg-border" />
                </div>
                <Button variant="outline" className="w-full" onClick={google}>
                  Continuar com Google
                </Button>
              </>
            )}
          </Tabs>
        )}
      </div>
    </div>
  );
}

function Field({ id, label, required = true, ...rest }: { id: string; label: string; name: string; type?: string; required?: boolean; minLength?: number }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} required={required} {...rest} />
    </div>
  );
}
