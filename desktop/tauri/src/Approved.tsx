// Tela do app: o design aprovado (app7x.html) rodando de verdade, com dados reais.
// Dois iframes em revezamento: o novo carrega escondido, recebe a aba/seleção atual e só então aparece (sem piscar).
import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { adapt, sanitize } from './approved-adapter';
import { buildDocument } from './approved-runtime';
import { usePolyLive, withPolyOdds } from './polylive';
import type { Row, Snapshot } from './data';

type FrameApi = { state(): { tab?: string; room?: boolean; fx?: string; q?: string; busy?: boolean }; restore(s: unknown): void };
const api = (f: HTMLIFrameElement | null) => (f?.contentWindow as unknown as { __7x?: FrameApi } | null)?.__7x;
const desktop = '__TAURI_INTERNALS__' in window;

async function openExternal(href: string) {
  if (!/^https:\/\/(polymarket\.com|polygonscan\.com|(www\.)?(twitch\.tv|youtube\.com|youtu\.be|kick\.com))\//.test(href)) return;
  if (desktop) { const { openUrl } = await import('@tauri-apps/plugin-opener'); await openUrl(href); }
  else window.open(href, '_blank', 'noopener');
}

export function Approved({ data, error, account, connected, reload, signOut, update, installUpdate }: {
  data: Snapshot; error: string; account: string; connected: boolean; reload(): void; signOut(): void; update: string; installUpdate(): void;
}) {
  const [detail, setDetail] = useState<Record<string, Row>>({});
  const [rooms, setRooms] = useState<Record<string, Row>>({});
  const [activeTab, setActiveTab] = useState('live');
  const [selectedFixId, setSelectedFixId] = useState('');
  const lastSwap = useRef(0);
  const forceSwap = useRef(false);
  const [docs, setDocs] = useState<[string, string]>(['', '']);
  const [shown, setShown] = useState(0);
  const frames = [useRef<HTMLIFrameElement>(null), useRef<HTMLIFrameElement>(null)];
  const pending = useRef<{ slot: number; doc: string } | null>(null);
  const last = useRef('');
  const pinned = useRef(false);
  const tellPin = () => frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-pinned', on: pinned.current }, '*'));
  const tellConn = (slot = shown) => frames[slot].current?.contentWindow?.postMessage({ type: '7x-conn', connected }, '*');

  // Detalhe do Fix em tempo real: carrega IMEDIATAMENTE a partida selecionada (a cada 4s na aba Fixers)
  // e atualiza as demais progressivamente sem travar em Promise.all.
  const topFixId = useMemo(() => {
    const sorted = (data.fix ?? []).slice().sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0));
    return String(sorted[0]?.matchId ?? '');
  }, [(data.fix ?? []).map(r => `${r.matchId}:${r.score}`).join()]);
  const currentFixId = selectedFixId || topFixId;

  useEffect(() => {
    if (!desktop || !currentFixId) return;
    let alive = true;
    const loadOne = () => {
      if (document.hidden) return;
      void invoke<Row>('integrity_detail', { id: currentFixId })
        .then(v => { if (alive && v && Object.keys(v).length) setDetail(d => ({ ...d, [currentFixId]: v })); })
        .catch(() => {});
    };
    loadOne();
    const t = setInterval(() => { if (activeTab === 'fix' && !document.hidden) loadOne(); }, 4000);
    return () => { alive = false; clearInterval(t); };
  }, [currentFixId, activeTab]);

  useEffect(() => {
    if (!desktop || activeTab !== 'fix') return;
    const ids = (data.fix ?? []).slice()
      .sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0) || Number(b.score ?? 0) - Number(a.score ?? 0))
      .map(r => String(r.matchId ?? '')).filter(id => id && id !== currentFixId).slice(0, 8);
    let alive = true;
    const loadRest = () => {
      if (document.hidden) return;
      for (const id of ids) {
        void invoke<Row>('integrity_detail', { id })
          .then(v => { if (alive && v && Object.keys(v).length) setDetail(d => ({ ...d, [id]: v })); })
          .catch(() => {});
      }
    };
    loadRest();
    const t = setInterval(loadRest, 25000);
    return () => { alive = false; clearInterval(t); };
  }, [(data.fix ?? []).map(r => r.matchId).join(), activeTab, currentFixId]);

  // Sala da partida (sevenx_cito_match_room): histórico dos times e transmissões das partidas ao vivo.
  useEffect(() => {
    if (!desktop) return;
    const ids = (data.live ?? []).filter(r => r.status === 'live' && r.id).map(r => String(r.id));
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      const got = await Promise.all(ids.map(id => invoke<Row>('match_room', { id }).then(v => [id, v] as const).catch(() => null)));
      if (alive) setRooms(d => { const n = { ...d }; for (const g of got) if (g) n[g[0]] = g[1]; return n; });
    };
    void load();
    const t = setInterval(load, 120000);
    return () => { alive = false; clearInterval(t); };
  }, [(data.live ?? []).filter(r => r.status === 'live').map(r => r.id).join()]);

  const poly = usePolyLive(data.live);
  const model = useMemo(() => Object.keys(data).length ? sanitize(adapt({ ...data, live: withPolyOdds(data.live, poly) ?? [] }, detail, Date.now(), rooms)) : null, [data, detail, rooms, poly]);
  const doc = useMemo(() => model ? buildDocument(model) : '', [model]);

  // Sala aberta bloqueia a troca de documento: manda só os dados da sala para o frame atual (log, relógio, placar ao vivo).
  useEffect(() => {
    const m = model as unknown as { ROOM?: { R?: unknown[] }; C?: unknown[]; FIX?: unknown[] } | null;
    if (m?.ROOM) frames[shown].current?.contentWindow?.postMessage({ type: '7x-room', R: m.ROOM.R ?? [], C: m.C ?? [] }, '*');
    if (m?.FIX) frames[shown].current?.contentWindow?.postMessage({ type: '7x-fix-live', FIX: m.FIX }, '*');
  }, [model, shown]);

  // Troca de documento: espera a tela estar "livre" (sem digitação nem sala aberta) para não atrapalhar.
  useEffect(() => {
    if (!doc || doc === last.current) return;
    const swap = () => {
      const s = api(frames[shown].current)?.state();
      if (!forceSwap.current && s && (s.busy || s.room || s.tab === 'fix' || s.tab === 'teams' || (s as { finOpen?: boolean }).finOpen || (s as { scrolled?: boolean }).scrolled)) return false;
      forceSwap.current = false;
      if (last.current && Date.now() - lastSwap.current < 45000) return false;
      lastSwap.current = Date.now();
      last.current = doc;
      const slot = docs[shown] ? 1 - shown : shown;
      pending.current = { slot, doc };
      setDocs(prev => { const n = [...prev] as [string, string]; n[slot] = doc; return n; });
      return true;
    };
    if (swap()) return;
    const t = setInterval(() => { if (swap()) clearInterval(t); }, 1000);
    return () => clearInterval(t);
  }, [doc]);

  function loaded(slot: number) {
    if (pending.current?.slot !== slot) return;
    const prev = api(frames[shown].current)?.state();
    if (slot !== shown) api(frames[slot].current)?.restore(prev);
    pending.current = null;
    const finish = () => {
      setShown(slot);
      if (slot !== shown) {
        setTimeout(() => {
          setDocs(prevDocs => {
            const next = [...prevDocs] as [string, string];
            next[1 - slot] = '';
            return next;
          });
        }, 350);
      }
      frames[slot].current?.contentWindow?.postMessage({ type: '7x-pinned', on: pinned.current }, '*');
      tellConn(slot);
    };
    if (slot !== shown) requestAnimationFrame(() => requestAnimationFrame(finish));
    else finish();
  }

  useEffect(() => { tellConn(); }, [connected, shown]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frames.some(f => f.current?.contentWindow === e.source)) return;
      const m = e.data as { type?: string; href?: string; tab?: string };
      if (m?.type === '7x-open' && m.href) void openExternal(m.href);
      if (m?.type === '7x-tab' && typeof m.tab === 'string') {
        setActiveTab(m.tab);
        if (m.tab === 'teams' && desktop) {
          void invoke<Row[]>('team_odd_profiles').then(rows => {
            frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] }, '*'));
          }).catch(() => { frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-teams-data', rows: [] }, '*')); });
        }
      }
      if (m?.type === '7x-teams-req' && desktop) {
        void invoke<Row[]>('team_odd_profiles').then(rows => {
          frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] }, '*'));
        }).catch(() => { frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-teams-data', rows: [] }, '*')); });
      }
      if (m?.type === '7x-fix' && typeof (m as { id?: string }).id === 'string') setSelectedFixId((m as { id: string }).id);
      if (m?.type === '7x-fin-open' && typeof (m as { id?: string }).id === 'string' && desktop) {
        const id = (m as { id: string }).id;
        if (id) {
          void Promise.all([
            invoke<Row>('integrity_detail', { id }).catch(() => ({})),
            invoke<Row>('match_room', { id }).catch(() => ({})),
          ]).then(([det, rm]) => {
            frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-fin-data', id, detail: det, room: rm }, '*'));
          });
        }
      }
      if (m?.type === '7x-refresh') { forceSwap.current = true; lastSwap.current = 0; last.current = ''; reload(); if (desktop) void invoke<Row[]>('team_odd_profiles').then(rows => { frames.forEach(f => f.current?.contentWindow?.postMessage({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] }, '*')); }).catch(() => {}); }
      if (m?.type === '7x-elite' && desktop) {
        const e = m as { op?: string; a?: string; n?: string; src?: string };
        const a = String(e.a ?? '').toLowerCase();
        if (/^0x[0-9a-f]{40}$/.test(a)) {
          const note = ('[' + (e.src === 'bot' ? 'bot' : 'manual') + '] ' + String(e.n ?? '')).slice(0, 120);
          const call = e.op === 'rm' ? invoke('remove_elite', { address: a }) : invoke('add_elite', { address: a, note });
          void call.then(() => { lastSwap.current = 0; last.current = ''; reload(); }).catch(err => console.error('elite', err));
        }
      }
      if (m?.type === '7x-pin') {
        const on = !!(m as { on?: boolean }).on;
        const done = desktop ? invoke<boolean>('pin_window', { on }) : Promise.resolve(on);
        void done.then(v => { pinned.current = v; tellPin(); }).catch(() => tellPin());
      }
    };
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  }, []);

  return <div className="approved-shell">
    {[0, 1].map(i => <iframe key={i} ref={frames[i]} title="7x" srcDoc={docs[i]} onLoad={() => loaded(i)}
      className={'approved-frame' + (i === shown ? ' on' : '')} />)}
    {!doc && <div className="approved-wait"><img src="/brand.png" width="44" alt="" /><span>{error || 'Carregando dados do 7x…'}</span></div>}
    <div className="approved-bar">
      {error && doc && <span className="neg" title={error}>sem conexão · tentando de novo</span>}
      {update && <button onClick={installUpdate}>Atualizar para {update}</button>}
      {account && <button onClick={signOut} title={account}>Sair</button>}
    </div>
  </div>;
}
