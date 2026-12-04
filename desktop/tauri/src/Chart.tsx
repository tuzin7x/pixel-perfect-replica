import { AreaSeries, ColorType, createChart, LineType, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import { series, type Row } from './data';

export function EquityChart({ data }: { data: Row[] }) {
  const host = useRef<HTMLDivElement>(null);
  const points = series(data);
  const signature = JSON.stringify(points);
  useEffect(() => {
    if (!host.current || !points.length) return;
    const color = points.at(-1)!.value < 0 ? '#ff2d55' : '#2ee59d';
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#8b90a0', fontFamily: 'Inter' },
      grid: { vertLines: { color: 'rgba(255,255,255,.05)' }, horzLines: { color: 'rgba(255,255,255,.05)' } },
      rightPriceScale: { visible: false },
      leftPriceScale: { visible: true, borderVisible: false },
      timeScale: { timeVisible: true, secondsVisible: false, borderVisible: false },
    });
    const area = chart.addSeries(AreaSeries, { lineColor: color, topColor: color + '55', bottomColor: color + '00', lineWidth: 2, lineType: LineType.WithSteps, priceScaleId: 'left' });
    area.setData(points.map(point => ({ ...point, time: point.time as UTCTimestamp })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  // The complete ordered series is the chart's input.
  }, [signature]);
  return <div ref={host} className="equity">{!points.length && <span>nenhum palpite fechado neste período</span>}</div>;
}
