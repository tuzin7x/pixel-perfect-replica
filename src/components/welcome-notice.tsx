import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Monogram } from "@/components/brand";

const NEVER_KEY = "7x-welcome-never-v2"; // v2 (2026-11-18): the p13 scope changed the text, show it once more
const SESSION_KEY = "7x-welcome-seen-v2";
const read = (s: Storage | undefined, k: string) => { try { return s?.getItem(k) ?? null; } catch { return null; } };
const write = (s: Storage | undefined, k: string, v: string) => { try { s?.setItem(k, v); } catch { /* storage blocked: just close */ } };

/** Welcome / disclaimer pop-up shown once per visit; "Não me lembrar mais" hides it for good on this browser. */
export function WelcomeNotice() {
  const [open, setOpen] = useState(false);
  const [never, setNever] = useState(false);
  useEffect(() => {
    if (read(window.localStorage, NEVER_KEY) || read(window.sessionStorage, SESSION_KEY)) return;
    // Open only after the fonts of its text are in (max 3 s): on a phone with 4G the
    // Google fonts arrived after the pop-up and the text reflow alone scored CLS
    // 0,11-0,13 on every first page of a visit (performance review round 2, 2026-11-09).
    let cancelled = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const show = () => { if (!cancelled) t = setTimeout(() => setOpen(true), 450); };
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts?.load) show();
    else Promise.race([
      Promise.all(['400 14px "IBM Plex Sans"', '600 14px "IBM Plex Sans"', '800 24px "Exo 2"'].map((f) => fonts.load(f))),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).then(show, show);
    return () => { cancelled = true; if (t) clearTimeout(t); };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const close = () => {
    write(window.sessionStorage, SESSION_KEY, "1");
    if (never) write(window.localStorage, NEVER_KEY, "1");
    setOpen(false);
  };
  if (!open) return null;
  const B = ({ c, children }: { c: string; children: React.ReactNode }) => <b className={c}>{children}</b>;
  return (
    <div className="welcome-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      role="dialog" aria-modal="true" aria-labelledby="welcome-title" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="welcome-card relative w-full max-w-lg rounded-3xl p-[1.5px]">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b0814] px-6 pb-6 pt-7 sm:px-8">
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-violet-600/30 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.7) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.7) 1px,transparent 1px)", backgroundSize: "26px 26px" }} />
          <button type="button" onClick={close} aria-label="Fechar aviso"
            className="absolute right-3 top-3 z-10 flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-muted-foreground transition hover:rotate-90 hover:bg-white/10 hover:text-foreground">
            <X className="size-4" aria-hidden="true" />
          </button>

          <div className="relative flex flex-col items-center text-center">
            <span className="welcome-logo relative flex size-24 items-center justify-center">
              <span aria-hidden="true" className="welcome-ring absolute inset-0 rounded-full" />
              <span aria-hidden="true" className="absolute inset-2 rounded-full bg-[#120b22]" />
              <Monogram className="relative size-16 drop-shadow-[0_0_14px_#8b5cf6]" />
            </span>
            <p className="welcome-item mt-4 text-[11px] font-bold uppercase tracking-[0.3em] text-violet-300" style={{ animationDelay: "0.15s" }}>Beta fechado</p>
            <h2 id="welcome-title" className="welcome-item mt-1 font-display text-2xl font-black tracking-tight sm:text-3xl" style={{ animationDelay: "0.25s" }}>
              Bem-vindo ao <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">7x Intelligence</span>
            </h2>
          </div>

          <ul className="relative mt-5 space-y-3 text-sm leading-6 text-foreground/85">
            {[
              <>O <B c="text-violet-300">7x</B> analisa as partidas de CS2 e grava o palpite <B c="text-emerald-300">antes do jogo começar</B>. Nada é editado depois.</>,
              <>O bot só dá palpite nos <B c="text-amber-300">tiers S, 1, 2 e 3</B>. Jogos do Tier D aparecem como <B c="text-foreground">fora do escopo</B> e não contam no placar.</>,
              <><B c="text-amber-300">Acertar não é lucrar:</B> compare o acerto do bot com o que o mercado já esperava no aviso <B c="text-foreground">bot × mercado</B> no topo do Painel.</>,
              <><B c="text-rose-300">Não é recomendação de aposta.</B> A Arena usa apenas <B c="text-yellow-300">coins virtuais</B>.</>,
            ].map((t, i) => (
              <li key={i} className="welcome-item flex gap-3" style={{ animationDelay: `${0.35 + i * 0.1}s` }}>
                <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-gradient-to-br from-violet-400 to-cyan-300 shadow-[0_0_8px_#a78bfa]" />
                <span>{t}</span>
              </li>
            ))}
          </ul>

          <div className="welcome-item relative mt-6 flex flex-wrap items-center justify-between gap-3" style={{ animationDelay: "0.8s" }}>
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
              <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)}
                className="size-4 cursor-pointer rounded border-border accent-violet-500" />
              Não me lembrar mais
            </label>
            <button type="button" onClick={close}
              className="rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-6 py-2.5 text-sm font-bold text-white shadow-[0_0_24px_-6px_#a855f7] transition hover:brightness-110 active:scale-95">
              Entendi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
