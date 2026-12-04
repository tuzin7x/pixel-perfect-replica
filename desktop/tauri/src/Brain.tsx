import { useEffect, useRef } from 'react';
import { startBrain, type BrainReading } from './approved-canvas.js';
import { number, obj, rows, str, type Row } from './data';

export function Brain({ decisions }: { decisions: Row[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reading = useRef<BrainReading>({ steps: [], none: true });
  const selected = decisions[0];
  const detail = obj(selected?.details);
  const descriptions = rows(detail.evidence).map(e => str(e.description, ''));
  const forecast = obj(detail.prediction);
  reading.current = selected ? {
    none: false,
    ent: selected.category === 'entrada_simulada',
    prob: number(forecast.probability) === null ? undefined : number(forecast.probability)! * 100,
    steps: [
      ['Cito', descriptions.find(s => /round|mapa|cito/i.test(s))],
      ['Polymarket', descriptions.find(s => /odd|liq|polymarket/i.test(s))],
      ['Modelo', str(detail.model, '')],
      ['Decisão', str(selected.category, '').replaceAll('_', ' ')],
    ].map(([lab, val]) => ({ lab: lab!, val: val ?? '', st: val ? 'ok' : 'wait' })),
  } : { steps: [], none: true };
  useEffect(() => canvas.current ? startBrain(canvas.current, reading) : undefined, []);
  return <canvas id="brain" ref={canvas} />;
}
