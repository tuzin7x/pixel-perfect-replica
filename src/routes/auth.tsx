import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { Brand } from "@/components/brand";
import { Link } from "@tanstack/react-router";
import operatorImg from "@/assets/hero-operator.jpg";
import { HeroLogo, LiveScoreCard, pct, usePublicBotStats } from "@/components/landing/showcase";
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
  validateSearch: (s: Record<string, unknown>): { redirect?: string | undefined; mode?: "signup" | undefined } => ({
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
    mode: s["mode"] === "signup" ? "signup" : undefined,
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
  const { redirect, mode } = Route.useSearch();
  const stats = usePublicBotStats().data;
  const navigate = useNavigate();
  const target = safeRedirect(redirect);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  // Submit stays disabled until React has hydrated: before that a click made a
  // native GET with the password in the URL (bug hunter review 2026-11-09).
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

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
    const result = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin + "/auth" });
    if (result.error) toast.error("Não foi possível entrar com o Google.");
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#07050d]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: "linear-gradient(rgba(167,139,250,.8) 1px,transparent 1px),linear-gradient(90deg,rgba(167,139,250,.8) 1px,transparent 1px)", backgroundSize: "44px 44px" }} />
        <div className="lp-glow absolute -left-32 top-10 size-[460px] rounded-full bg-violet-700/25 blur-[110px]" />
        <div className="lp-glow absolute -right-32 bottom-0 size-[420px] rounded-full bg-fuchsia-600/20 blur-[110px]" style={{ animationDelay: "1.5s" }} />
      </div>
      <div className="relative mx-auto grid min-h-screen max-w-7xl items-center gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[1.1fr_minmax(0,26rem)]">
        {/* showcase */}
        <div className="relative hidden lg:block">
          <img src={operatorImg} alt="" className="pointer-events-none absolute -left-10 -top-24 h-[720px] w-full object-cover opacity-[0.18]"
            style={{ maskImage: "radial-gradient(ellipse 65% 65% at 40% 40%, #000 20%, transparent 70%)", WebkitMaskImage: "radial-gradient(ellipse 65% 65% at 40% 40%, #000 20%, transparent 70%)" }} />
          <div className="relative">
            <Link to="/" className="lp-up flex items-center gap-4" aria-label="7x Intelligence — início">
              <HeroLogo size={104} />
              <div>
                <p className="font-display text-3xl font-black tracking-tight"><span className="bg-gradient-to-r from-violet-300 to-fuchsia-400 bg-clip-text text-transparent">7x</span> Intelligence</p>
                <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-muted-foreground">Pro Terminal · CS2</p>
              </div>
            </Link>
            <h1 className="lp-up mt-8 max-w-xl font-display text-4xl font-black leading-tight tracking-tight" style={{ animationDelay: "0.1s" }}>
              Palpites gravados <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">antes do jogo</span>, conferidos pelo placar oficial.
            </h1>
            <div className="lp-up mt-8 max-w-xl" style={{ animationDelay: "0.2s" }}><LiveScoreCard s={stats} compact /></div>
          </div>
        </div>

        {/* form */}
        <div className="lp-up relative w-full" style={{ animationDelay: "0.15s" }}>
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/" className="flex items-center gap-3" aria-label="7x Intelligence — início"><HeroLogo size={56} /><span className="font-display text-xl font-black">7x Intelligence</span></Link>
            {stats?.winrate != null && <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-bold text-emerald-300 ring-1 ring-emerald-400/30">WinRate {pct(stats.winrate)}</span>}
          </div>
          <div className="lp-card rounded-3xl p-[1.5px]">
            <div className="rounded-3xl bg-[#0b0814]/95 p-6 backdrop-blur-xl sm:p-7">
              <Brand className="mb-5 hidden lg:flex" />
              {sent ? (
                <div className="space-y-2">
                  <h2 className="text-lg font-semibold">Confirme seu e-mail</h2>
                  <p className="text-sm text-muted-foreground">
                    Enviamos um link de confirmação para <span className="text-foreground">{sent}</span>. Depois de confirmar, entre com sua senha.
                  </p>
                  <Button variant="outline" className="mt-4 w-full" onClick={() => setSent(null)}>Voltar</Button>
                </div>
              ) : (
                <Tabs defaultValue={mode === "signup" ? "criar" : "entrar"}>
                  <TabsList className="mb-5 grid w-full grid-cols-2">
                    <TabsTrigger value="entrar">Entrar</TabsTrigger>
                    <TabsTrigger value="criar">Criar conta</TabsTrigger>
                  </TabsList>
                  <TabsContent value="entrar">
                    <h2 className="mb-1 font-display text-2xl font-black">Bem-vindo de volta</h2>
                    <p className="mb-4 text-sm text-muted-foreground">Entre para ver os palpites de hoje.</p>
                    <form method="post" action="/auth" onSubmit={signIn} className="space-y-3">
                      <Field id="si-email" name="email" label="E-mail" type="email" />
                      <Field id="si-pass" name="password" label="Senha" type="password" />
                      <Button type="submit" className="h-11 w-full bg-gradient-to-r from-violet-600 to-fuchsia-600 font-bold text-white shadow-[0_0_24px_-6px_#a855f7] hover:brightness-110" disabled={busy || !hydrated}>
                        {busy ? "Entrando…" : "Entrar"}
                      </Button>
                    </form>
                  </TabsContent>
                  <TabsContent value="criar">
                    <h2 className="mb-1 font-display text-2xl font-black">Crie sua conta</h2>
                    <p className="mb-4 text-sm text-muted-foreground">Grátis. Acompanhe o 7x e dispute o ranking da Arena.</p>
                    <form method="post" action="/auth" onSubmit={signUp} className="space-y-3">
                      <Field id="su-name" name="name" label="Nome" required={false} />
                      <Field id="su-email" name="email" label="E-mail" type="email" />
                      <Field id="su-pass" name="password" label="Senha (mín. 8 caracteres)" type="password" minLength={8} />
                      <Button type="submit" className="h-11 w-full bg-gradient-to-r from-violet-600 to-fuchsia-600 font-bold text-white shadow-[0_0_24px_-6px_#a855f7] hover:brightness-110" disabled={busy || !hydrated}>
                        {busy ? "Criando…" : "Criar conta"}
                      </Button>
                    </form>
                  </TabsContent>
                  <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" /> ou <span className="h-px flex-1 bg-border" />
                  </div>
                  <Button variant="outline" className="h-11 w-full" onClick={google}>Continuar com Google</Button>
                </Tabs>
              )}
              <p className="mt-5 text-center text-[11px] text-muted-foreground">Beta fechado · não é recomendação de aposta.</p>
            </div>
          </div>
        </div>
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
