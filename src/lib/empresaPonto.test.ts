import { describe, expect, it } from 'vitest';
import { estadoHoje } from './empresaPonto';
import { itensVisiveis, rotaAtiva, ITENS_NAV } from './employeeNav';

const r = (o: Partial<Record<'clock_in' | 'lunch_start' | 'lunch_end' | 'clock_out', string | null>>) => ({
  clock_in: null, lunch_start: null, lunch_end: null, clock_out: null, ...o,
});

describe('estadoHoje', () => {
  it('distingue sem ponto, a trabalhar, almoço e saída', () => {
    expect(estadoHoje(null)).toBe('sem_ponto');
    expect(estadoHoje(r({ clock_in: '08:00' }))).toBe('a_trabalhar');
    expect(estadoHoje(r({ clock_in: '08:00', lunch_start: '12:00' }))).toBe('almoco');
    expect(estadoHoje(r({ clock_in: '08:00', lunch_start: '12:00', lunch_end: '13:00' }))).toBe('a_trabalhar');
    expect(estadoHoje(r({ clock_in: '08:00', clock_out: '17:00' }))).toBe('saiu');
  });
});

describe('menu Empresa', () => {
  it('só aparece a administradores', () => {
    expect(itensVisiveis({ contratado: true }, false).some((i) => i.path === '/empresa')).toBe(false);
    expect(itensVisiveis({ contratado: true }, true).some((i) => i.path === '/empresa')).toBe(true);
  });
  it('fica ativo no detalhe do funcionário', () => {
    const empresa = ITENS_NAV.find((i) => i.path === '/empresa')!;
    expect(rotaAtiva(empresa, '/empresa/abc')).toBe(true);
    expect(rotaAtiva(empresa, '/')).toBe(false);
  });
});
