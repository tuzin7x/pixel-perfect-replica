import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Channel, invoke } from '@tauri-apps/api/core';
import { Approved } from './Approved';
import { mergeBoard, mergeFrame, type Row, type Snapshot } from './data';
import './approved.css';
import './ports.css';
import './approved-shell.css';

function App() {
  const [account, setAccount] = useState('');
  const [data, setData] = useState<Snapshot>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const [update, setUpdate] = useState('');
  const [connected, setConnected] = useState(false);
  const connectedRef = useRef(false);
  const password = useRef<HTMLInputElement>(null);
  const desktop = '__TAURI_INTERNALS__' in window;
  useEffect(() => {
    if (!desktop) return;
    void invoke<string | null>('saved_account').then(value => setSaved(value ?? '')).catch(e => setError(String(e)));
    void invoke<{ data: Snapshot } | null>('cached_snapshot').then(v => { if (v?.data) setData(d => Object.keys(d).length ? d : v.data); }).catch(() => {});
    const checkUpd = () => { void invoke<string | null>('check_update').then(value => { if (value) setUpdate(value); }).catch(() => {}); };
    checkUpd();
    const updTimer = setInterval(checkUpd, 20 * 60 * 1000);
    return () => clearInterval(updTimer);
  }, [desktop]);
  useEffect(() => {
    // Só em `npm run dev` fora do Tauri: carrega public/dev-snapshot.json (local, fora do git) para ver o layout com dados.
    if (desktop || !import.meta.env.DEV) return;
    void fetch('/dev-snapshot.json').then(r => r.ok ? r.json() : {}).then(value => setData(value as Snapshot)).catch(() => {});
  }, [desktop]);
  useEffect(() => {
    if (!account || !desktop) return;
    let valid = true;
    let timer: ReturnType<typeof setTimeout>;
    let fails = 0;
    async function poll() {
      try {
        const value = await invoke<{ data: Snapshot; error: string }>('snapshot');
        if (valid) {
          setData(previous => ({...previous,...value.data,live:mergeBoard(previous.live ?? [],value.data.live ?? [])}));
          fails = value.error ? fails + 1 : 0;
          setError(fails >= 3 ? value.error : '');
        }
      } catch (e) { if (valid) { fails++; if (fails >= 3) setError(String(e)); } }
      finally {
        if (valid) {
          const delay = document.hidden ? 45000 : connectedRef.current ? 20000 : 7000;
          timer = setTimeout(poll, delay);
        }
      }
    }
    const onVisible = () => {
      if (!document.hidden && valid) { clearTimeout(timer); void poll(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    void poll();
    return () => { valid = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [account, desktop, revision]);

  useEffect(() => {
    if (!account || !desktop) return;
    let active = true;
    let quoteTimer: ReturnType<typeof setTimeout> | undefined;
    let changeTimer: ReturnType<typeof setTimeout> | undefined;
    const stream = new Channel<{kind:'ready'|'offline'|'frame'|'quotes'|'change';patch?:Row}>();
    stream.onmessage = event => {
      if (!active) return;
      if (event.kind === 'ready' || event.kind === 'offline') { const ok = event.kind === 'ready'; connectedRef.current = ok; setConnected(ok); return; }
      const patch = event.patch;
      if (event.kind === 'frame' && patch) {
        setData(prior => ({...prior,live:(prior.live ?? []).map(row => mergeFrame(row,patch))}));
      }
      if (event.kind === 'quotes' && !quoteTimer) {
        quoteTimer = setTimeout(() => {
          void invoke<Row[]>('live_board').then(live => {
            if (active) setData(prior => ({...prior,live:mergeBoard(prior.live ?? [],live)}));
          }).catch(() => {}).finally(() => { quoteTimer = undefined; });
        }, 450);
      }
      if (event.kind === 'change' && !changeTimer) {
        changeTimer = setTimeout(() => { changeTimer = undefined; if (active) refresh(r => r+1); }, 3000);
      }
    };
    void invoke('start_events', { channel: stream }).catch(() => {});
    return () => {
      active = false;
      clearTimeout(quoteTimer);
      clearTimeout(changeTimer);
      void invoke('stop_events').catch(() => {});
      connectedRef.current = false;
      setConnected(false);
    };
  }, [account, desktop]);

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
    } catch (e) {
      const msg = String(e);
      if (!event && /expirou|inválida/i.test(msg)) setSaved('');
      setError(msg);
    }
    finally { setBusy(false); }
  }

  async function signOut() {
    try {
      await invoke('sign_out');
      setAccount(''); setData({}); setSaved(''); setError('');
    } catch (e) { setError(String(e)); }
  }

  if (account || !desktop) return <Approved account={account} data={data} error={error} connected={connected}
    reload={() => refresh(r => r + 1)} signOut={() => void signOut()} update={update}
    installUpdate={() => void invoke('apply_update').catch(e => setError(String(e)))} />;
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
