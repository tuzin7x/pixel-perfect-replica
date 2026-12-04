import { number, obj, rows, str, type Row } from './data';

export const FILTERS = [
  {key:'entrada_simulada', label:'Entrada', color:'#2ee59d'},
  {key:'sinal_simulado', label:'EV positivo', color:'#ffb347'},
  {key:'venda_simulada', label:'Venda', color:'#3fd8ff'},
  {key:'sem_valor', label:'Sem valor', color:'#ff2d55'},
  {key:'divergencia_mercado', label:'Divergência', color:'#ff6a3d'},
  {key:'modelo_indisponivel', label:'Sem modelo', color:'#8b90a0'},
  {key:'cotacao_indisponivel', label:'Sem cotação', color:'#8b90a0'},
  {key:'telemetria_indisponivel', label:'Sem telemetria', color:'#8b90a0'},
  {key:'fix_sem_gatilho', label:'Fix sem gatilho', color:'#c3263f'},
] as const;

export const SOURCES = [
  {label:'Cito API conectada', color:'#3fd8ff', tag:'cito'},
  {label:'Polymarket tracking', color:'#7b61ff', tag:'polymarket'},
  {label:'Análise de fix', color:'#ff2d55', tag:'fix'},
  {label:'Odds da série e dos mapas', color:'#ffb347', tag:'odds'},
  {label:'Telemetria round a round', color:'#3fd8ff', tag:'telemetria'},
  {label:'Economia e armas dos times', color:'#2ee59d', tag:'economia'},
  {label:'Movimento de baleias', color:'#b9a8ff', tag:'carteiras'},
  {label:'Elo e forma recente', color:'#ffb347', tag:'elo'},
  {label:'Histórico de confrontos', color:'#7b61ff', tag:'h2h'},
] as const;

export const MODES = {
  pre_match: {label:'PRÉ-JOGO', color:'#3fd8ff', sources:[1,3,6,7,8]},
  live: {label:'AO VIVO', color:'#ff2d55', sources:[0,1,3,4,5,6]},
  fix: {label:'FIX', color:'#c3263f', sources:[2,1,3,6]},
} satisfies Record<string, {label:string; color:string; sources:number[]}>;
export type Mode = keyof typeof MODES;

export function modeOf(value: unknown): Mode | null {
  return value === 'pre_match' || value === 'live' || value === 'fix' ? value : null;
}

function classify(text: string): number | null {
  if (/economia|arsenal|armas|arma equipada|\b(?:full buy|force buy|eco|kit)\b/i.test(text)) return 5;
  if (/telemetria|\brounds?\b|bomba|desarm|\bHP\b|jogadores vivos|placar ao vivo|abates/i.test(text)) return 4;
  if (/índice fix|suspeit|anomalia/i.test(text)) return 2;
  if (/carteira|baleia|fluxo|compraram|venderam/i.test(text)) return 6;
  if (/confrontos? diretos?|\bh2h\b/i.test(text)) return 8;
  if (/forma recente|\belo\b|ranking/i.test(text)) return 7;
  if (/polymarket|liquidez|spread|livro de ofertas/i.test(text)) return 1;
  if (/odds?|cotação|veto|pool.*mapa/i.test(text)) return 3;
  if (/\bcito(?:api)?\b/i.test(text)) return 0;
  return null;
}

const pct = (match: RegExpMatchArray | null) => number(match?.[1]?.replace(',', '.'));

export function reading(row: Row | undefined) {
  if (!row) return null;
  const mode = modeOf(row.mode);
  if (!mode) return null;
  const type = MODES[mode];
  const filter = FILTERS.find(item => item.key === row.category);
  const context = obj(row.context);
  const details = obj(row.details);
  const saved = obj(row.bank_position);
  const entry = row.category === 'entrada_simulada';
  const raw = [...str(row.reason, '').split(/\r?\n/), ...rows(details.evidence).map(e => str(e.description, ''))];
  const steps = [...new Set(raw.map(s => s.trim()).filter(Boolean))].flatMap(text => {
    const source = classify(text);
    if ((source === 4 || source === 5) && mode === 'pre_match') return [];
    return [{ text, source: source !== null && type.sources.includes(source) ? source : null }];
  });
  // Only values received for this decision. Missing probabilities remain blank.
  const evidence = steps.map(step => step.text).join('\n');
  const predicted = number(obj(details.prediction).probability);
  const quote = number(obj(details.pricing).ask);
  const edge = number(obj(details.pricing).edge);
  const forecast = predicted === null ? pct(evidence.match(/Probabilidade\s+([\d.,]+)\s*%/i)) : predicted * 100;
  const market = quote === null ? pct(evidence.match(/compra\s+([\d.,]+)\s*¢/i)) : quote * 100;
  const ev = edge === null ? pct(evidence.match(/\bEV\s+([+-]?[\d.,]+)\s*%/i)) : edge * 100;
  const entryOdd = entry && saved.mode === mode ? number(saved.odds) : entry ? number(details.odds) : null;
  const pick = entry && saved.mode === mode ? str(saved.pick, '') : entry ? str(details.pick, '') : '';
  return {mode, type, filter, context, steps, forecast, market, ev, entry, entryOdd, pick};
}
