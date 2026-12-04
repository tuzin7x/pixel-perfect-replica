import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { Board } from './Board';
import type { Snapshot } from './data';
import './approved.css';
import './ports.css';

function App() {
  const [account, setAccount] = useState('');
  const [data, setData] = useState<Snapshot>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const [update, setUpdate] = useState('');
  const password = useRef<HTMLInputElement>(null);
  const desktop = '__TAURI_INTERNALS__' in window;
  useEffect(() => {
    if (!desktop) return;
    void invoke<string | null>('saved_account').then(value => setSaved(value ?? '')).catch(e => setError(String(e)));
    void invoke<string | null>('check_update').then(value => setUpdate(value ?? '')).catch(() => {});
  }, [desktop]);
  useEffect(() => {
    if (!account || !desktop) return;
    let valid = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await invoke<{ data: Snapshot; error: string }>('snapshot');
        if (valid) { setData(value.data); setError(value.error); }
      } catch (e) { if (valid) setError(String(e)); }
      finally { if (valid) timer = setTimeout(poll, 7000); }
    }
    void poll();
    return () => { valid = false; clearTimeout(timer); };
  }, [account, desktop, revision]);

  async function login(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!event) { setAccount(await invoke<string>('resume')); return; }
      const fields = new FormData(event.currentTarget);
      const input = { email: String(fields.get('email')).trim(), password: String(fields.get('password')), remember: fields.has('remember') };
      if (password.current) password.current.value = '';
      setAccount(await invoke<string>('sign_in', input));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    try {
      await invoke('sign_out');
      setAccount(''); setData({}); setSaved(''); setError('');
    } catch (e) { setError(String(e)); }
  }

  if (account || !desktop) return <Board account={account} data={data} error={error} reload={() => refresh(r => r + 1)}
    signOut={() => void signOut()} update={update} installUpdate={() => void invoke('apply_update').catch(e => setError(String(e)))} />;
  return <main className="port-login"><form className="panel" onSubmit={login}><img width="44" src="/brand.png" alt="" />
    <h1>7x Intelligence</h1><p className="sub">Entre com sua conta 7x.</p>
    {saved && <button disabled={busy} type="button" className="ibtn" onClick={() => void login()}>Continuar como {saved}</button>}
    <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
    <label>Senha<input name="password" ref={password} type="password" autoComplete="current-password" required /></label>
    <label className="port-check"><input type="checkbox" name="remember" /> Lembrar neste PC</label>
    <button disabled={busy} className="ibtn" type="submit">{busy ? 'Conectando…' : 'Entrar'}</button>
    {error && <p role="alert" className="neg">{error}</p>}
  </form></main>;
}

createRoot(document.getElementById('root')!).render(<App />);
