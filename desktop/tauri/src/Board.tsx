import { useEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import parse, { attributesToProps, domToReact, type DOMNode, type Element, type HTMLReactParserOptions } from 'html-react-parser';
import { markup } from './reference';
import { logo, mode, money, number, obj, odds, pair, rows, str, time, verifiedIds, winRate, type Row, type Snapshot } from './data';
import { EquityChart } from './Chart';
import { Brain } from './Brain';

type View = 'live' | 'brain' | 'res' | 'fix' | 'ops' | 'cfg';
const sections: View[] = ['live', 'brain', 'res', 'fix', 'ops', 'cfg'];
const Empty = ({ children = 'Sem dados disponíveis.' }: { children?: ReactNode }) => <div className="lvempty port-empty">{children}</div>;
const matchId = (row: Row) => str(row.id ?? row.match_id ?? row.matchId, '');
const same = (a: Row, b: Row) => matchId(a) !== '' && matchId(a) === matchId(b);
const sideLogo = (row: Row, side: number, size = 26) => {
  const url = logo(row['logo' + side]);
  const name = pair(row)[side - 1];
  return url ? <img className="lvlogo" width={size} height={size} src={url} alt="" /> :
    <span className="lvini" style={{ width: size, height: size }}>{name.split(/\s+/).map(w => w[0]).join('').slice(0, 3)}</span>;
};
const rank = (row: Row, side: number, ranks: Row[]) =>
  number(row['rank' + side]) ?? number(ranks.find(r => r.name === pair(row)[side - 1])?.rank_position);

function windowStart(period: string) {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const start = Date.parse(today + 'T00:00:00-03:00');
  return period === 'ontem' ? [start - 86400000, start] : [start - (Math.max(1, Number(period) || 1) - 1) * 86400000, Date.now() + 1];
}

export function Board({ data, account, error, connected, reload, signOut, update, installUpdate }:
  { data: Snapshot; account: string; error: string; connected: boolean; reload: () => void; signOut: () => void;
    update: string; installUpdate: () => void }) {
  const [view, navigate] = useState<View>('live');
  const [status, setStatus] = useState('all');
  const [top, setTop] = useState(false);
  const [query, setQuery] = useState('');
  const [tour, setTour] = useState('');
  const [period, setPeriod] = useState('hoje');
  const [resultMode, setResultMode] = useState('all');
  const [filter, setFilter] = useState('all');
  const [chosen, setChosen] = useState<Row>();
  const [fixChosen, setFixChosen] = useState<Row>();
  const [fixDetail, setFixDetail] = useState<{ id: string; value: Row; error: string }>();
  const [room, setRoom] = useState<Row>();
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [showNotices, setNotices] = useState(false);
  const [saving, setSaving] = useState(false);
  const linked = new Map((data.markets ?? []).map(row => [matchId(row), row]));
  const board = (data.live ?? []).map(row => ({...linked.get(matchId(row)),...row}));
  const finished: Row[] = (data.markets ?? []).filter(row => row.status === 'finished').map(row => ({ ...row, scheduled_at: row.at ?? row.scheduled_at }));
  const verified = verifiedIds(data);
  const all = [...board.filter(r => r.status !== 'finished'), ...finished];
  const results = data.results ?? [];
  const mind = (data.mind ?? []).filter(row => verified.has(matchId(row)));
  const fixes = (data.fix ?? []).filter(row => verified.has(matchId(row)));
  const elite = data.elite ?? [];
  const ranks = data.ranks ?? [];
  const [after, before] = windowStart(period);
  const inPeriod = (value: unknown) => {
    const stamp = Date.parse(str(value, ''));
    return stamp >= after && stamp < before;
  };
  const resultRows = results.filter(row => (resultMode === 'all' || row.mode === resultMode) &&
    (inPeriod(row.opened_at) || inPeriod(row.closed_at)));
  const settled = resultRows.filter(row => inPeriod(row.closed_at));
  const pnl = settled.reduce((total, row) => total + (number(row.profit) ?? 0), 0);
  const stats = winRate(settled);
  const matches = all.filter(row => (status === 'all' || row.status === status) &&
    (!tour || row.tournament === tour) && (!top || [1, 2].some(side => (rank(row, side, ranks) ?? Infinity) <= 30)) &&
    (!query || [...pair(row), str(row.tournament)].join(' ').toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR'))));
  const selectedFix = fixes.find(row => fixChosen && same(row, fixChosen)) ?? fixes[0];
  const fixId = selectedFix ? matchId(selectedFix) : '';
  const detail = fixDetail?.id === fixId ? fixDetail?.value ?? {} : {};
  const fixRows = fixes.filter(row => filter === 'all' || (filter === 'live' ? row.status === 'live' : (number(obj(row.fix ?? row.integrity).score ?? row.score) ?? 0) >= 35));
  const tours = [...new Set(all.map(row => str(row.tournament, '')).filter(Boolean))];
  const watch = (row: Row) => {
    if (row.status === 'finished') {
      const teams = pair(row).sort().join('|');
      setChosen(mind.find(candidate => pair(candidate).sort().join('|') === teams) ?? row);
      navigate('brain');
    }
    else if (!matchId(row)) return;
    else setRoom(row);
  };

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey && event.key.toLowerCase() === 'k') || (event.key === '/' && !(event.target instanceof HTMLInputElement))) {
        event.preventDefault();
        setRoom(undefined);
        navigate('live');
        requestAnimationFrame(() => document.getElementById('lvq')?.focus());
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    if (view !== 'fix' || !fixId || !account) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const value = await invoke<Row>('integrity_detail', { id: fixId });
        if (active) setFixDetail({ id: fixId, value, error: '' });
      } catch (e) {
        if (active) setFixDetail(previous => ({ id: fixId, value: previous?.id === fixId ? previous.value : {}, error: String(e) }));
      } finally {
        if (active) timer = setTimeout(load, 7000);
      }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [view, fixId, account]);

  async function add(value = address) {
    const normalized = value.trim();
    if (!/^0x[0-9a-f]{40}$/i.test(normalized)) { setActionError('Informe um endereço válido.'); return; }
    setSaving(true);
    setActionError('');
    try {
      await invoke('add_elite', { address: normalized, note: note.trim() });
      setAdding(false); setAddress(''); setNote(''); reload();
    } catch (e) { setActionError(String(e)); }
    finally { setSaving(false); }
  }

  const byStatus = (key: string) => matches.filter(row => row.status === key);
  const liveCount = board.filter(row => row.status === 'live').length;
  const rankBadge = (row: Row, side: number) => {
    const value = rank(row, side, ranks);
    return <em className={value ? (value <= 30 ? 'k' : '') : 'n'}>{value ? '#' + value : '—'}</em>;
  };
  const cards = (input: Row[], variant: string) => input.length ? input.map(row => {
    const [a, b] = pair(row);
    const x = strScore(row.series1 ?? row.team1_score ?? row.score1);
    const y = strScore(row.series2 ?? row.team2_score ?? row.score2);
    const short = str(row.tournament).replace('ESL Challenger League Season 52', 'ESL CL S52').replace(' 2026', '');
    const key = matchId(row) || [a, b, row.scheduled_at].join('|');
    const action = { role: 'button', tabIndex: 0, onClick: () => watch(row), onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter') watch(row); } };
    if (variant === 'live') {
      const round1 = number(row.round1), round2 = number(row.round2);
      return <div key={key} {...action} className="panel lc">
        <div className="tp"><span className="chip live" style={{ padding: '2px 8px' }}>ao vivo</span><span>{str(row.format)} · {short}</span></div>
        <div className="mt"><div className="tm">{sideLogo(row, 1, 24)}<span>{a}</span>{rankBadge(row, 1)}</div>
          <div className="sr">{x}<span style={{ color: 'var(--mut)' }}>:</span>{y}<small>SÉRIE</small></div>
          <div className="tm">{sideLogo(row, 2, 24)}<span>{b}</span>{rankBadge(row, 2)}</div></div>
        <div className="mp">{row.map_name && round1 !== null && round2 !== null ? <>
          <b>{str(row.map_name).replace(/^de_/, '')}</b><span className="rs">{round1}</span>
          <div className="bar"><i style={{ width: Math.min(50,round1/24*100) + '%', background: 'var(--gr)' }} /><i style={{ flex: 1 }} /><i style={{ width: Math.min(50,round2/24*100) + '%', background: 'var(--red)' }} /></div>
          <span className="rs">{round2}</span><span style={{ color: 'var(--mut)' }}>R{strScore(row.current_round)}</span>
        </> : <span className="nt">sem telemetria ainda · aguardando mapa</span>}</div>
      </div>;
    }
    if (variant === 'upcoming') return <div key={key} {...action} className="ag">
      <div className="h">{time(row.scheduled_at)}</div><div className="t r"><span>{a}</span>{rankBadge(row, 1)}{sideLogo(row, 1, 30)}</div>
      <span className="vs">{str(row.format)}</span><div className="t">{sideLogo(row, 2, 30)}{rankBadge(row, 2)}<span>{b}</span></div>
      <div className="tr" title={str(row.tournament)}>{short}</div></div>;
    return <div key={key} {...action} className="fn">
      <div className="t r"><span>{a}</span>{sideLogo(row, 1, 24)}</div><b>{x}–{y}</b>
      <div className="t">{sideLogo(row, 2, 24)}<span>{b}</span></div><small>{time(row.scheduled_at)}</small></div>;
  }) : <Empty />;
  const group = (modeValue: unknown) => mode(modeValue);
  const stateLabels: Record<string,string> = { open: 'Aberta', win: 'Ganhou', loss: 'Perdeu', sell: 'Vendeu', void: 'Anulada' };
  const slots: Record<string, ReactNode> = {
    lvk: ['live', 'upcoming', 'finished'].map((key, index) => <span key={key} className="chip">{all.filter(row => row.status === key).length} {['ao vivo', 'próximas', 'encerradas'][index]}</span>),
    lvtours: tours.map(name => <button key={name} className={tour === name ? 'on' : ''} onClick={() => setTour(tour === name ? '' : name)}>{name}</button>),
    lvlive: status === 'all' || status === 'live' ? cards(byStatus('live'), 'live') : null,
    lvup: status === 'all' || status === 'upcoming' ? cards(byStatus('upcoming'), 'upcoming') : null,
    lvnone: null,
    lvfin: cards(byStatus('finished').slice(0, 10), 'finished'),
    lvfn: byStatus('finished').length,
    bnow: mind.length ? <><b>{pair(mind[0]).join(' × ')}</b><div className="sub">{str(mind[0].category)}</div></> : <Empty />,
    rpnl: money.format(pnl),
    rst: <><span>{settled.length} fechados</span><span>Acerto <b>{stats.rate === null ? '—' : Math.round(stats.rate * 100) + '%'}</b> · {stats.wins}/{stats.total}</span></>,
    rnote: 'Resultados das entradas do 7x em modo papel.',
    bets: resultRows.length ? resultRows.map(row => <tr key={str(row.id)}><td><div className="tc"><b>{str(row.pick)}</b></div><small>{str(row.fixture)}</small></td><td>{str(row.market)} · {group(row.mode)}</td><td>{odds(row.odds)}</td><td>{time(row.opened_at)}</td><td>{stateLabels[str(row.state)] ?? '—'}{number(row.profit) !== null ? ' · ' + money.format(number(row.profit)!) : ''}</td></tr>) :
      <tr><td colSpan={5}><Empty>Nenhum palpite neste período.</Empty></td></tr>,
    fxn: fixRows.length + ' partidas',
    fxlist: fixRows.length ? fixRows.map(row => <button className="port-match" key={matchId(row)} onClick={() => setFixChosen(row)}>{pair(row).join(' × ')}<small>{str(row.status)} · {strScore(obj(row.fix).score ?? row.score)}</small></button>) : <Empty />,
    fxc: selectedFix ? <>
      <div className="ph">{sideLogo(selectedFix,1)} {pair(selectedFix).join(' × ')} {sideLogo(selectedFix,2)}</div>
      <div className="rnote">{str(obj(selectedFix.fix).level ?? selectedFix.level)} · {strScore(obj(selectedFix.fix).score ?? selectedFix.score)} pts</div>
      <div className="ph">Resumo do 7x</div>
      {rows(obj(selectedFix.fix).reasons).map((item,i) => <div className="sm" key={i}><b>{strScore(item.points)}</b> {str(item.text)}</div>)}
      <div className="ph">Dinheiro por mercado</div>
      {rows(detail.byMarket).map((market,index) => {
        const a=number(market.A), b=number(market.B);
        const share=a !== null && b !== null && a+b > 0 ? 100*a/(a+b) : null;
        return <div className="sm" key={index}>{str(market.label)}<div>{a===null?'—':money.format(a)} × {b===null?'—':money.format(b)}</div>
          {share!==null && <div className="bar"><i style={{display:'block',width:share+'%',height:4,background:'var(--cy)'}} /></div>}</div>;
      })}
      {rows(detail.steps).length > 0 && <><div className="ph">Como o 7x pensou</div>
        {rows(detail.steps).map((step,i) => <div className="sm" key={i}><b>{str(step.title)}</b><p>{str(step.text)}</p></div>)}</>}
      {!fixDetail && account && <Empty>Carregando análise…</Empty>}
      {fixDetail?.id === fixId && fixDetail.error && <Empty>{fixDetail.error}</Empty>}
    </> : <Empty />,
    fxr: selectedFix ? <>
      <FixWallets title="Comprando agora" wallets={rows(detail.lastEvents)}/>
      <FixWallets title="Carteiras elite" wallets={rows(detail.eliteWallets)}/>
      <FixWallets title="Maiores carteiras" wallets={rows(detail.topWallets)}/>
    </> : <Empty />,
    ecount: elite.length + ' monitoradas',
    elist: elite.length ? elite.map(row => <div className="iw" key={str(row.address)}><div className="av" /> <div><b>{str(row.note, 'Carteira')}</b><div className="sub">{str(row.address)}</div></div></div>) : <Empty />,
    slist: (data.similar ?? []).length ? data.similar.map(row => <div key={str(row.address)} className="iw"><div className="av" /><div><b>{str(row.alias, 'Carteira')}</b><div className="sub">{str(row.address)}</div></div><button className="ibtn" disabled={saving} onClick={() => void add(str(row.address, ''))}>Adicionar</button></div>) : <Empty />,
    ierr: actionError,
    tick: error || '',
  };

  const options: HTMLReactParserOptions = { replace(node) {
    if (node.type !== 'tag') return;
    const element = node as Element;
    const a = element.attribs;
    const children = () => domToReact(element.children as DOMNode[], options);
    if (element.name === 'section' && a.id?.startsWith('v-')) {
      const target = a.id.slice(2);
      if (target === 'brain') return <section className={'view brain-view' + (view === 'brain' ? ' on' : '')} id={a.id}>
        {view === 'brain' && <Brain decisions={mind} board={board} selection={chosen}/>}</section>;
      return <section className={'view' + (view === target ? ' on' : '')} id={a.id}>{view === target ? children() : null}</section>;
    }
    if (a['data-v'] && sections.includes(a['data-v'] as View)) {
      const target = a['data-v'] as View;
      return <div className={'nav' + (view === target ? ' on' : '')} data-v={target} role="button" tabIndex={0}
        onClick={() => { setRoom(undefined); navigate(target); }} onKeyDown={e => { if (e.key === 'Enter') { setRoom(undefined); navigate(target); } }}>{children()}</div>;
    }
    if (a.class === 'bd' && element.parent && 'attribs' in element.parent && (element.parent as Element).attribs['data-v'] === 'live') return <span className="bd">{liveCount}</span>;
    if (a.class === 'sfoot') return <div className="sfoot"><b><span className="pulse" />{!account ? 'Prévia' : error ? 'Dados em cache' : connected ? 'Tempo real conectado' : data.live ? 'Consulta automática à VPS' : 'Conectando…'}</b><small>modo papel</small></div>;
    if (a.class === 'me') return <button className="me" onClick={() => navigate('cfg')} title={account}><b>7x</b>Conta</button>;
    if (a.class === 'ib') {
      const notice = element.children.some(child => child.type === 'tag' && child.name === 'i');
      return <button className="ib" aria-label={notice ? 'Notificações' : 'Atualizar'} onClick={notice ? () => setNotices(!showNotices) : reload}>{children()}</button>;
    }
    if (a.id === 'mk') return <img id="mk" src="/brand.png" alt="" />;
    if (a.id === 'lvq') return <input {...attributesToProps(a)} value={query} onChange={e => setQuery(e.currentTarget.value)} />;
    if (a.id === 'lvtop') return <input {...attributesToProps(a)} checked={top} onChange={e => setTop(e.currentTarget.checked)} />;
    if (a['data-s']) return <button className={status === a['data-s'] ? 'on' : ''} onClick={() => setStatus(a['data-s'])}>{children()}</button>;
    if (a['data-r']) return <button className={period === a['data-r'] ? 'on' : ''} onClick={() => setPeriod(a['data-r'])}>{children()}</button>;
    if (a['data-f']) return <button className={filter === a['data-f'] ? 'on' : ''} onClick={() => setFilter(a['data-f'])}>{children()}</button>;
    if (a.id === 'rtabs') return <div {...attributesToProps(a)}>{children()}<select aria-label="Modo" value={resultMode} onChange={e => setResultMode(e.target.value)}>
      <option value="all">Todos</option><option value="pre_match">Pré-match</option><option value="live">Ao vivo</option><option value="fix">Fix</option></select></div>;
    if (a.id === 'rsvg') return <EquityChart data={settled} />;
    if (a.id === 'addBtn' || a.id === 'icancel') return <button {...attributesToProps(a)} onClick={() => { setAdding(!adding); setActionError(''); }}>{children()}</button>;
    if (a.id === 'iok') return <button {...attributesToProps(a)} disabled={saving} onClick={() => void add()}>{children()}</button>;
    if (a.id === 'iaddr' || a.id === 'iname') return <input {...attributesToProps(a)} value={a.id === 'iaddr' ? address : note} onChange={e => (a.id === 'iaddr' ? setAddress : setNote)(e.currentTarget.value)} />;
    if (a.id === 'iadd') return <div {...attributesToProps(a)} style={{ display: adding ? 'flex' : 'none' }}>{children()}</div>;
    if (a.class === 'srcs') return <div><div className="srcs">{(data.sources ?? []).map((row, index) => <div className="panel k" key={index}><small>{str(row.source)}</small><b>{strScore(row.records)}</b></div>)}</div>
      {!data.sources?.length && <Empty />}<div className="rnote">{account}</div><button className="ibtn" onClick={signOut}>Sair da conta</button>
      {update && <button className="ibtn" onClick={installUpdate}>Atualizar para {update}</button>}</div>;
    if (a.id && a.id in slots) {
      const Tag = element.name as 'div' | 'span' | 'small' | 'tbody';
      return <Tag {...attributesToProps(a)}>{slots[a.id]}</Tag>;
    }
  } };
  return <>{parse(markup, options)}{room && <Room initial={board.find(row => same(row, room)) ?? room} close={() => setRoom(undefined)} />}
    {showNotices && <dialog open className="panel port-dialog"><div className="ph">Notificações<button onClick={() => setNotices(false)}>Fechar</button></div>
      {(data.notices ?? []).length ? data.notices.map((r, i) => <p key={i}><b>{str(r.title)}</b><br />{str(r.body)}</p>) : <Empty />}</dialog>}</>;
}

function strScore(value: unknown) { return number(value)?.toString() ?? '—'; }

function FixWallets({title, wallets}:{ title: string; wallets: Row[] }) {
  return <><div className="ph">{title}</div>{wallets.length ? wallets.map((wallet,i) => {
    const address=str(wallet.address ?? wallet.wallet);
    const amount=number(wallet.usd);
    return <div className="ew" key={i}><div className="r">
      {/^0x[0-9a-f]{40}$/i.test(address) ?
        <a href={'https://polymarket.com/profile/'+address} target="_blank" rel="noreferrer">{str(wallet.alias,address.slice(0,8)+'…'+address.slice(-4))}</a> : <span>{str(wallet.alias,address)}</span>}
      <b>{amount===null?'—':money.format(amount)}</b></div><div className="s">{[wallet.kind,wallet.market,wallet.side??wallet.holding].filter(Boolean).join(' · ')}</div></div>;
  }) : <Empty />}</>;
}

function Room({ initial, close }: { initial: Row; close: () => void }) {
  const id = matchId(initial);
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [detail, setDetail] = useState<Row>({});
  const [streams, setStreams] = useState<Row>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    if ('__TAURI_INTERNALS__' in window) void invoke('watch_match', { id }).catch(() => {});
    async function receive(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== 'sevenx-room') return;
      if (event.data.kind === 'room-ready') { setReady(true); return; }
      if (event.data.kind !== 'consult-lives') return;
      try {
        let result = await invoke<Row>('room_streams', { id, request: true });
        for (let i = 0; i < 6 && result.status === 'pending'; i++) {
          if (active) setStreams(result);
          await new Promise(resolve => setTimeout(resolve, 1800));
          if (!active) return;
          result = await invoke<Row>('room_streams', { id, request: false });
        }
        if (active) setStreams(result);
      } catch (e) { if (active) setError(String(e)); }
    }
    window.addEventListener('message', receive);
    return () => { active = false; window.removeEventListener('message', receive); };
  }, [id]);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await invoke<Row>('match_room', { id });
        if (alive) { setDetail(result); setError(''); }
      } catch (e) { if (alive) setError(String(e)); }
      finally { if (alive) timer = setTimeout(poll, 5000); }
    };
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [id]);
  useEffect(() => {
    if (!ready) return;
    const streamDetail = streams ? { streams: streams.streams ?? [], stream_lookup: streams.status } : {};
    frame.current?.contentWindow?.postMessage({
      channel: 'sevenx-room', match: initial, detail: { ...detail, ...streamDetail }, streamRefresh: true,
    }, '*');
  }, [initial, detail, streams, ready]);
  return <dialog open className="panel port-dialog port-room"><div className="ph">{pair(initial).join(' × ')}<button onClick={close}>Voltar</button></div>
    {error && <Empty>{error}</Empty>}
    <iframe ref={frame} src="/room/index.html" title="Sala da partida" sandbox="allow-scripts allow-popups" allow="fullscreen" />
  </dialog>;
}
