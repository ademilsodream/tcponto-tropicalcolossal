import { describe, expect, it } from 'vitest';
import { calcularSalario, horasDoDia, periodoDoMes } from './salarioFolha';

const cfg = { jornada_padrao_horas: 8, delay_tolerance_minutes: 15 };

describe('horasDoDia (igual ao TCRH)', () => {
  it('jornada de 8 h com almoço de 1 h', () => {
    expect(horasDoDia('08:00', '12:00', '13:00', '17:00', cfg)).toEqual({ totalHours: 8, normalHours: 8, overtimeHours: 0 });
  });
  it('até 15 min a mais conta como jornada exata', () => {
    expect(horasDoDia('08:00', '12:00', '13:00', '17:15', cfg).overtimeHours).toBe(0);
  });
  it('acima da tolerância conta tudo como extra', () => {
    const h = horasDoDia('08:00', '12:00', '13:00', '17:30', cfg);
    expect(h.normalHours).toBe(8);
    expect(h.overtimeHours).toBe(0.5);
  });
  it('sem saída não conta', () => {
    expect(horasDoDia('08:00', '12:00', '13:00', null, cfg).totalHours).toBe(0);
  });
});

describe('calcularSalario', () => {
  it('normal + extra + abonos − vales', () => {
    const s = calcularSalario({
      registos: [
        { date: '2026-12-01', clock_in: '08:00', lunch_start: '12:00', lunch_end: '13:00', clock_out: '17:00' },
        { date: '2026-12-02', clock_in: '08:00', lunch_start: '12:00', lunch_end: '13:00', clock_out: '18:00' },
        { date: '2026-11-30', clock_in: '08:00', lunch_start: null, lunch_end: null, clock_out: '17:00' },
      ],
      inicio: '2026-12-01',
      fim: '2026-12-10',
      settings: cfg,
      valorHora: 10,
      valorHoraExtra: 12.5,
      abonos: 20,
      vales: 50,
    });
    expect(s.horasNormais).toBe(16);
    expect(s.horasExtra).toBe(1);
    expect(s.bruto).toBe(16 * 10 + 12.5 + 20);
    expect(s.liquido).toBe(16 * 10 + 12.5 + 20 - 50);
  });
});

describe('periodoDoMes', () => {
  const hoje = new Date(2026, 11, 10);
  it('mês corrente vai até hoje', () => {
    expect(periodoDoMes(2026, 11, hoje)?.fim.getDate()).toBe(10);
  });
  it('mês passado vai até ao último dia', () => {
    expect(periodoDoMes(2026, 10, hoje)?.fim.getDate()).toBe(30);
  });
  it('mês futuro não tem salário', () => {
    expect(periodoDoMes(2027, 0, hoje)).toBeNull();
  });
});
