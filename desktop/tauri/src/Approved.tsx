// Tela do app: o design aprovado (app7x.html) rodando em iframe único, atualizado em tempo real via postMessage (sem recriar iframe).
import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { adapt, sanitize, type Approved as ApprovedModel } from './approved-adapter';
import { buildDocument } from './approved-runtime';
import { usePolyLive, withPolyOdds } from './polylive';
import type { Row, Snapshot } from './data';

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
  const [initialDoc, setInitialDoc] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const booted = useRef(false);
  const loaded = useRef(false);
  const latestModel = useRef<ApprovedModel | null>(null);
  const pinned = useRef(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const lastHydrateAt = useRef(0);
  const hydrateTimer = useRef<number | null>(null);

  const post = (msg: unknown) => frame.current?.contentWindow?.postMessage(msg, '*');
  const tellPin = () => post({ type: '7x-pinned', on: pinned.current });
  const tellConn = () => post({ type: '7x-conn', connected });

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

  // Carrega o iframe UMA ÚNICA VEZ na abertura; todas as atualizações seguintes vão direto por postMessage (7x-hydrate).
  useEffect(() => {
    if (!model) return;
    latestModel.current = model;
    if (!booted.current) {
      booted.current = true;
      setInitialDoc(buildDocument(model));
      return;
    }
    if (loaded.current) {
      // Liveboard (7x-room) vai SEMPRE em tempo real (0ms de delay), sem passar pelo throttle de 2.5s das outras abas
      if (model.ROOM && Array.isArray(model.ROOM.R)) {
        post({ type: '7x-room', R: model.ROOM.R, C: (model.LIVE && model.LIVE.C) || [] });
      }
      const now = Date.now();
      const wait = Math.max(0, 2500 - (now - lastHydrateAt.current));
      if (hydrateTimer.current) window.clearTimeout(hydrateTimer.current);
      if (wait === 0) {
        lastHydrateAt.current = now;
        post({ type: '7x-hydrate', model });
      } else {
        hydrateTimer.current = window.setTimeout(() => {
          lastHydrateAt.current = Date.now();
          if (latestModel.current) post({ type: '7x-hydrate', model: latestModel.current });
        }, wait);
      }
    }
  }, [model]);

  const pushDeepweb = () => {
    if (!desktop) return;
    void invoke<Row>('deepweb_board').then(data => {
      post({ type: '7x-deepweb-data', data: data ?? {} });
    }).catch(() => {});
  };

  useEffect(() => {
    if (!desktop) return;
    const t = setInterval(() => { if (!document.hidden && loaded.current) pushDeepweb(); }, 30000);
    return () => clearInterval(t);
  }, []);

  function onLoaded() {
    if (!initialDoc) return;
    loaded.current = true;
    tellPin();
    tellConn();
    if (latestModel.current) post({ type: '7x-hydrate', model: latestModel.current });
    pushDeepweb();
  }

  useEffect(() => { if (loaded.current) tellConn(); }, [connected]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (frame.current?.contentWindow !== e.source) return;
      const m = e.data as { type?: string; href?: string; tab?: string };
      if (m?.type === '7x-open' && m.href) void openExternal(m.href).catch(err => console.error('openExternal', err));
      if (m?.type === '7x-tab' && typeof m.tab === 'string') {
        setActiveTab(m.tab);
        if (m.tab === 'deepweb' && desktop) pushDeepweb();
        if (m.tab === 'teams' && desktop) {
          void invoke<Row[]>('team_odd_profiles').then(rows => {
            post({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] });
          }).catch(() => { post({ type: '7x-teams-data', rows: [] }); });
        }
      }
      if (m?.type === '7x-deepweb-req' && desktop) pushDeepweb();
      if (m?.type === '7x-teams-req' && desktop) {
        void invoke<Row[]>('team_odd_profiles').then(rows => {
          post({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] });
        }).catch(() => { post({ type: '7x-teams-data', rows: [] }); });
      }
      if (m?.type === '7x-fix' && typeof (m as { id?: string }).id === 'string') setSelectedFixId((m as { id: string }).id);
      if (m?.type === '7x-fin-open' && typeof (m as { id?: string }).id === 'string' && desktop) {
        const id = (m as { id: string }).id;
        if (id) {
          void Promise.all([
            invoke<Row>('integrity_detail', { id }).catch(() => ({})),
            invoke<Row>('match_room', { id }).catch(() => ({})),
          ]).then(([det, rm]) => {
            post({ type: '7x-fin-data', id, detail: det, room: rm });
          });
        }
      }
      if (m?.type === '7x-refresh') {
        lastHydrateAt.current = 0;
        reloadRef.current(); pushDeepweb();
        if (desktop) void invoke<Row[]>('team_odd_profiles').then(rows => {
          post({ type: '7x-teams-data', rows: Array.isArray(rows) ? rows : [] });
        }).catch(() => {});
      }
      if (m?.type === '7x-elite' && desktop) {
        const e = m as { op?: string; a?: string; n?: string; src?: string };
        const a = String(e.a ?? '').toLowerCase();
        if (/^0x[0-9a-f]{40}$/.test(a)) {
          const note = ('[' + (e.src === 'bot' ? 'bot' : 'manual') + '] ' + String(e.n ?? '')).slice(0, 120);
          const call = e.op === 'rm' ? invoke('remove_elite', { address: a }) : invoke('add_elite', { address: a, note });
          void call.then(() => reload()).catch(err => console.error('elite', err));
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
    {initialDoc && <iframe ref={frame} title="7x" srcDoc={initialDoc} onLoad={onLoaded} className="approved-frame on" />}
    {!initialDoc && <div className="approved-wait"><img src="/brand.png" width="44" alt="" /><span>{error || 'Carregando dados do 7x…'}</span></div>}
    <div className="approved-bar">
      {error && initialDoc && <span className="neg" title={error}>sem conexão · tentando de novo</span>}
      {update && <button onClick={installUpdate}>Atualizar para {update}</button>}
      {account && <button onClick={signOut} title={account}>Sair</button>}
    </div>
  </div>;
}
