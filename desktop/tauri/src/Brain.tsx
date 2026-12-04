import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { startBrain, type BrainCanvas } from './approved-canvas.js';
import { FILTERS, MODES, SOURCES, modeOf, reading } from './brain-state';
import { logo, obj, odds, pair, str, time, type Row } from './data';
import './approved-brain.css';

const pt = new Intl.NumberFormat('pt-BR');
const value = (n: number | null) => n === null ? '—' : n.toFixed(1) + '%';
const key = (row: Row) => str(row.id ?? row.match_id, '') + '|' + str(row.mode, '');
const live = (row: Row) => obj(row.context).status === 'live' || row.status === 'live';
const title = (row: Row) => str(obj(row.context).event ?? row.tournament, '');
const separate = (name: string, format: string) => [name,format].filter(Boolean).join(' · ');

function Avatar({ row, side }: { row: Row; side: number }) {
  const team = pair(row)[side - 1];
  const hue = [...team].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  const art = logo(row['logo' + side]);
  return <span className="av" style={{ background: `linear-gradient(135deg,hsl(${hue} 70% 45%),hsl(${(hue + 40) % 360} 70% 30%))` }}>
    {art ? <img src={art} alt="" /> : team.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase()}
  </span>;
}

export function Brain({ decisions, board, selection }: { decisions: Row[]; board: Row[]; selection?: Row }) {
  const [chosen, setChosen] = useState('');
  const [shown, setShown] = useState(0);
  const [progress, setProgress] = useState(0);
  const [final, setFinal] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<BrainCanvas | undefined>(undefined);
  const term = useRef<HTMLDivElement>(null);
  const analyzed = decisions.filter(row => modeOf(row.mode));
  const rows = [...analyzed, ...board.filter(item => !analyzed.some(row => row.id === item.id))];
  const suggested = selection && rows.find(row => row.id === selection.id);
  const chosenRow = rows.find(row => key(row) === chosen) ?? suggested ?? rows[0];
  const current = reading(chosenRow);
  const digest = JSON.stringify([chosenRow && key(chosenRow), current?.filter?.key, current?.steps, current?.forecast, current?.market, current?.ev]);
  const active = current?.type.sources ?? [];

  useEffect(() => {
    if (!canvas.current) return;
    drawing.current = startBrain(canvas.current);
    return () => { drawing.current?.dispose(); drawing.current = undefined; };
  }, []);

  useEffect(() => {
    setShown(0); setProgress(0); setFinal(false);
    drawing.current?.reset(active, current?.type.color ?? '#7b61ff');
    if (!current) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let i = 0;
    const reveal = () => {
      if (i === current.steps.length) {
        setFinal(true);
        drawing.current?.complete(current.filter?.key ?? '', current.entry);
        return;
      }
      const step = current.steps[i++];
      setShown(i);
      drawing.current?.step(step.source ?? -1, i/current.steps.length);
      if (reduced) {
        setProgress(step.text.length);
      } else {
        setProgress(0);
        for (let count = 1; count <= Math.min(step.text.length, 26); count++) {
          timers.push(setTimeout(() => setProgress(Math.ceil(step.text.length * count / Math.min(step.text.length, 26))), count * 14));
        }
      }
      timers.push(setTimeout(reveal, reduced ? 0 : 465));
    };
    timers.push(setTimeout(reveal, reduced ? 0 : 300));
    return () => timers.forEach(clearTimeout);
  // The digest captures every field that changes the drawing or reasoning.
  }, [digest]);

  useEffect(() => {
    if (term.current) term.current.scrollTop = term.current.scrollHeight;
  }, [shown, progress, final]);

  const recognized = FILTERS.map(filter => ({...filter, count: analyzed.filter(row => row.category === filter.key).length}))
    .sort((a,b) => b.count - a.count);
  const total = Math.max(1, ...recognized.map(row => row.count));
  const liveRows = rows.filter(live);
  const upcoming = rows.filter(row => !live(row) && (obj(row.context).status ?? row.status) === 'upcoming');
  const other = rows.filter(row => !liveRows.includes(row) && !upcoming.includes(row));
  const badge = current && <span className="mbadge" style={{ background: current.type.color + '22', color: current.type.color }}>{current.type.label}</span>;

  function feed(input: Row[]) {
    return input.map(row => {
      const kind = modeOf(row.mode);
      const selected = chosenRow && key(chosenRow) === key(row);
      const known = FILTERS.some(item => item.key === row.category);
      const status = row.category === 'entrada_simulada' ? 'p' : known ? 'x' : kind ? 'r' : 'n';
      return <div role="button" tabIndex={0} key={key(row)} className={'fd' + (selected ? ' sel' : '')}
        style={{ '--acc': kind ? MODES[kind].color : '#2ee59d' } as CSSProperties}
        onClick={() => setChosen(key(row))} onKeyDown={e => { if (e.key === 'Enter') setChosen(key(row)); }}>
        <span className="tm">{live(row) ? <b style={{color:'var(--red)'}}>● LIVE</b> : time(row.scheduled_at ?? row.observed_at)}</span>
        <Avatar row={row} side={1}/><span>{pair(row).join(' × ')}<small>{separate(title(row), str(obj(row.context).format ?? row.format,''))}</small></span>
        {kind && <span className="st" style={{color:MODES[kind].color}}>{MODES[kind].label}</span>}
        <span className={'st ' + status}>{{p:'PALPITOU',x:'PASSOU',r:'ANALISANDO',n:'AGUARDANDO'}[status]}</span>
      </div>;
    });
  }

  return <div className="brain-grid">
    <div className="col">
      <div className="panel"><h4>Onde cada análise parou</h4><div style={{paddingBottom:10}}>
        {recognized.map(filter => <div key={filter.key} className={'fr' + (final && current?.filter?.key === filter.key ? ' hit' : '')}>
          <div>{filter.label}<div className="bar"><i style={{width: (filter.count ? Math.max(3,Math.sqrt(filter.count/total)*100) : 0) + '%',
            background:filter.color,boxShadow:'0 0 8px '+filter.color}} /></div></div><b>{pt.format(filter.count)}</b>
        </div>)}</div></div>
      <div className="panel" style={{flex:1,display:'flex',flexDirection:'column',minHeight:0}}>
        <h4>Partidas <span className="mono" style={{float:'right',letterSpacing:0,textTransform:'none'}}>{liveRows.length} ao vivo · {upcoming.length} próximas</span></h4>
        <div className="feed"><div className="fg lv">● AO VIVO</div>{feed(liveRows)}
          <div className="fg">PRÓXIMAS</div>{feed(upcoming)}
          {!!other.length && <><div className="fg">OUTRAS ANÁLISES</div>{feed(other)}</>}
        </div>
      </div>
    </div>
    <div className="stage"><canvas ref={canvas} aria-hidden="true"/>
      <div className="bt"><h1>Cérebro</h1><div className="sub">Polymarket + Cito → modelo 7x → filtros → decisão</div></div>
      <div className="hud"><span className="chip"><i />{current && !final ? 'analisando · ' + current.type.label.toLowerCase() : 'observando'}</span>
        <span className="chip mono">{pt.format(analyzed.length)} análises</span></div>
      {chosenRow && <div className="now"><b>{pair(chosenRow).join(' × ')}{badge}</b><small>{separate(title(chosenRow), str(current?.context.format,''))}</small></div>}
    </div>
    <div className="col"><div className="panel reason"><h4>Raciocínio</h4>
      {chosenRow && <><div className="mh"><Avatar row={chosenRow} side={1}/><span>{pair(chosenRow).join(' × ')}</span><Avatar row={chosenRow} side={2}/></div>
        <div style={{textAlign:'center',margin:'-4px 0 10px'}}>{badge}</div></>}
      <div className="meters">
        <div className="mt"><small>Modelo 7x</small><b>{current && final ? value(current.forecast) : '—'}</b></div>
        <div className="mt"><small>Mercado</small><b>{current && final ? value(current.market) : '—'}</b></div>
        <div className="mt"><small>EV</small><b style={{color:final && current?.ev != null ? current.ev >= 4 ? 'var(--gr)' : current.ev > 0 ? 'var(--gold)' : 'var(--red)' : undefined}}>
          {current && final ? (current.ev !== null && current.ev > 0 ? '+' : '') + value(current.ev) : '—'}</b></div>
      </div>
      <div className="term" ref={term}>{current?.steps.slice(0,shown).map((step,i) => <div key={i} className={!final && i===shown-1 ? 'cur' : ''}>
        <span className="k">[{step.source === null ? '7x' : SOURCES[step.source].tag}]</span>{' '}
        {final || i<shown-1 ? step.text : step.text.slice(0,progress)}</div>)}
        {current && final && current.filter && <div className={current.entry ? 'ok' : 'bad'}>→ {current.filter.label}</div>}
      </div>
      <div className={'stamp' + (current && final && current.filter ? ' on' : '')} style={current && final && current.filter ? {
        borderColor:current.filter.color,boxShadow:'0 0 30px '+current.filter.color+'33',color:current.filter.color
      } : undefined}>
        {current && final && current.filter ? <>
          {current.entry ? 'PALPITOU' + (current.pick ? ' · '+current.pick : '') + (current.entryOdd !== null ? ' @ '+odds(current.entryOdd) : '') : 'PASSOU · '+current.filter.label}
          <small>{current.type.label}{chosenRow ? ' · '+pair(chosenRow).join(' × ') : ''}</small>
        </> : <span style={{color:current ? 'var(--gold)' : 'var(--mut)'}}>{current && !final ? 'ANALISANDO…' : 'aguardando partida…'}</span>}
      </div>
    </div></div>
    <div className="tick">{current && <span>{Array.from({length:3},(_,group) => active.map(i => <span className="brain-tick-item" key={group+'-'+i}><i>●</i> {SOURCES[i].label}　·　</span>))}</span>}</div>
  </div>;
}
