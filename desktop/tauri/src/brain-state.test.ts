import { describe, expect, it } from 'vitest';
import { FILTERS, MODES, reading } from './brain-state';

describe('Cérebro', () => {
  it('usa os nove filtros e as três paletas aprovadas', () => {
    expect(FILTERS).toHaveLength(9);
    expect(Object.values(MODES).map(item => item.color)).toEqual(['#3fd8ff','#ff2d55','#c3263f']);
  });
  it('omite economia e round de um relatório pré-jogo', () => {
    const result = reading({mode:'pre_match',category:'sem_valor',reason:'Round 12 · placar 9–3\nEconomia full buy\nElo 1420\nConfrontos diretos 2 × 1'});
    expect(result?.steps.map(step => step.source)).toEqual([7,8]);
    expect(result?.forecast).toBeNull();
  });
  it('associa a odd de entrada somente ao modo que abriu a posição', () => {
    const bank_position = {mode:'fix',odds:2.08,pick:'A'};
    expect(reading({mode:'live',category:'entrada_simulada',bank_position})?.entryOdd).toBeNull();
    expect(reading({mode:'fix',category:'entrada_simulada',bank_position})?.entryOdd).toBe(2.08);
  });
  it('mostra os medidores a partir dos valores explícitos do feed', () => {
    const result = reading({mode:'live',category:'sinal_simulado',reason:'Probabilidade 52,5% · compra 48¢ · EV +6.6%.'});
    expect([result?.forecast,result?.market,result?.ev]).toEqual([52.5,48,6.6]);
  });
});
