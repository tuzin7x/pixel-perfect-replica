import { describe, expect, it } from 'vitest';
import { logo, mergeFrame, odds, series, verifiedIds, winRate } from './data';

describe('dados exibidos pelo 7x', () => {
  it('arredonda a odd e preserva ausência de preço', () => {
    expect(odds(2.0833333333)).toBe('2.08');
    expect(odds(null)).toBe('—');
    expect(odds(Infinity)).toBe('—');
  });

  it('não aceita destino arbitrário para imagens', () => {
    expect(logo('../team.png')).toBeUndefined();
    expect(logo('https://example.org/team.png')).toBeUndefined();
    expect(logo('team-01.png')).toContain('/windows/team-logo/team-01.png');
  });

  it('conta só vitórias e perdas no win rate', () => {
    expect(winRate([{ state: 'win' }, { state: 'sell' }, { state: 'open' }, { state: 'void' }]))
      .toEqual({ wins: 1, total: 1, rate: 1 });
    expect(winRate([]).rate).toBeNull();
  });

  it('consolida encerramentos no mesmo segundo e mantém o saldo realizado', () => {
    const at = '2026-12-04T12:00:00Z';
    expect(series([{ closed_at: at, profit: 9, state: 'win' }, { closed_at: at, profit: -3, state: 'sell' }])
      .map(point => point.value)).toEqual([0, 6]);
  });

  it('só aceita IDs da agenda ou dos resultados que já têm mercado', () => {
    const verified = verifiedIds({live:[{id:'ao-vivo'}],markets:[{id:'encerrado'}],mind:[{id:'sem-mercado'}]});
    expect([...verified]).toEqual(['ao-vivo','encerrado']);
  });

  it('ignora um frame do mapa anterior e aceita o começo do mapa novo', () => {
    const current = {id:'match',map_name:'Mirage',map_seen_at:'2026-12-04T12:00:00Z',captured_at:'2026-12-04T12:02:00Z',round1:3,round2:1};
    expect(mergeFrame(current,{id:'match',map_name:'Nuke',map_seen_at:'2026-12-04T11:00:00Z',round1:13,round2:11}).map_name).toBe('Mirage');
    expect(mergeFrame(current,{id:'match',map_name:'Dust2',map_seen_at:'2026-12-04T12:10:00Z',round1:0,round2:0}).map_name).toBe('Dust2');
  });
});
