import { describe, expect, it } from 'vitest';
import { logo, odds, series, winRate } from './data';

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
});
