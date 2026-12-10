/**
 * Salário do mês, calculado da MESMA forma que a Folha de pagamento do TCRH
 * (tcrh-tropicalcolossal: src/components/PayrollReport.tsx, gerarFolha; horas em
 * src/utils/timeCalculations.ts › calculateWorkingHoursWithSettings; valor/hora em
 * src/utils/hourlyRatesHistory.ts › getHourlyRateAtDate).
 *
 * Se a regra mudar no TCRH, tem de mudar aqui também.
 * Usado só no menu Empresa (administradores).
 */
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';

export interface DefinicoesCalculo {
  jornada_padrao_horas: number;
  delay_tolerance_minutes: number;
}

/** Cópia de calculateWorkingHoursWithSettings do TCRH (inclui os `|| 8` e `|| 15`). */
export function horasDoDia(
  clockIn?: string | null,
  lunchStart?: string | null,
  lunchEnd?: string | null,
  clockOut?: string | null,
  settings?: DefinicoesCalculo,
): { totalHours: number; normalHours: number; overtimeHours: number } {
  if (!clockIn || !clockOut) return { totalHours: 0, normalHours: 0, overtimeHours: 0 };

  const jornadaPadraoMinutos = (settings?.jornada_padrao_horas || 8) * 60;
  const toleranciaMinutos = settings?.delay_tolerance_minutes || 15;
  const parseTime = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };

  let lunchBreakMinutes = 0;
  if (lunchStart && lunchEnd) lunchBreakMinutes = parseTime(lunchEnd) - parseTime(lunchStart);

  const totalWorkedMinutes = parseTime(clockOut) - parseTime(clockIn) - lunchBreakMinutes;
  let effectiveWorkedMinutes = totalWorkedMinutes;
  const extraMinutes = totalWorkedMinutes - jornadaPadraoMinutos;
  if (extraMinutes > 0 && extraMinutes <= toleranciaMinutos) effectiveWorkedMinutes = jornadaPadraoMinutos;

  const totalHours = effectiveWorkedMinutes / 60;
  const jornadaPadraoHoras = settings?.jornada_padrao_horas || 8;
  let normalHours = Math.min(totalHours, jornadaPadraoHoras);
  let overtimeHours = 0;
  if (totalHours > jornadaPadraoHoras) {
    overtimeHours = totalHours - jornadaPadraoHoras;
    normalHours = jornadaPadraoHoras;
  }
  return { totalHours: Math.max(0, totalHours), normalHours: Math.max(0, normalHours), overtimeHours: Math.max(0, overtimeHours) };
}

export interface RegistoHoras {
  date: string;
  clock_in: string | null;
  lunch_start: string | null;
  lunch_end: string | null;
  clock_out: string | null;
}

export interface SalarioMes {
  inicio: string;
  fim: string;
  horasNormais: number;
  horasExtra: number;
  valorHora: number;
  valorHoraExtra: number;
  pagamentoNormal: number;
  pagamentoExtra: number;
  abonos: number;
  /** normal + extra + abonos (o "Total bruto" da folha). */
  bruto: number;
  vales: number;
  /** bruto − vales (o "Total líquido" da folha). */
  liquido: number;
}

/** Parte pura do cálculo (mesmas fórmulas da folha). */
export function calcularSalario(p: {
  registos: RegistoHoras[];
  inicio: string;
  fim: string;
  settings: DefinicoesCalculo;
  valorHora: number;
  valorHoraExtra: number;
  abonos: number;
  vales: number;
}): SalarioMes {
  let horasNormais = 0;
  let horasExtra = 0;
  for (const r of p.registos) {
    if (r.date < p.inicio || r.date > p.fim) continue;
    const h = horasDoDia(r.clock_in, r.lunch_start, r.lunch_end, r.clock_out, p.settings);
    horasNormais += h.normalHours;
    horasExtra += h.overtimeHours;
  }
  const pagamentoNormal = horasNormais * p.valorHora;
  const pagamentoExtra = horasExtra * p.valorHoraExtra;
  const bruto = pagamentoNormal + pagamentoExtra + p.abonos;
  return {
    inicio: p.inicio,
    fim: p.fim,
    horasNormais,
    horasExtra,
    valorHora: p.valorHora,
    valorHoraExtra: p.valorHoraExtra,
    pagamentoNormal,
    pagamentoExtra,
    abonos: p.abonos,
    bruto,
    vales: p.vales,
    liquido: bruto - p.vales,
  };
}

/**
 * Período igual ao da folha: do dia 1 até hoje no mês corrente (a folha abre com
 * "1.º dia do mês → hoje"); meses passados vão até ao último dia.
 */
export function periodoDoMes(ano: number, mesIndex: number, hoje = new Date()): { inicio: Date; fim: Date } | null {
  const inicio = new Date(ano, mesIndex, 1);
  const ultimo = new Date(ano, mesIndex + 1, 0);
  const hojeSemHoras = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  if (inicio > hojeSemHoras) return null; // mês futuro
  return { inicio, fim: ultimo < hojeSemHoras ? ultimo : hojeSemHoras };
}

const soma = (linhas: { v: unknown }[]) => linhas.reduce((s, x) => s + (Number(x.v) || 0), 0);

export async function carregarSalarioMes(employeeId: string, ano: number, mesIndex: number): Promise<SalarioMes | null> {
  const periodo = periodoDoMes(ano, mesIndex);
  if (!periodo) return null;
  const inicio = format(periodo.inicio, 'yyyy-MM-dd');
  const fim = format(periodo.fim, 'yyyy-MM-dd');
  // Transferências: mês completo, como na folha.
  const mesInicio = format(periodo.inicio, 'yyyy-MM-01');
  const mesFim = format(new Date(ano, mesIndex + 1, 0), 'yyyy-MM-dd');

  const [definicoes, registos, historico, perfil, vales, abonos, transferencias] = await Promise.all([
    supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', ['jornada_padrao_horas', 'delay_tolerance_minutes']),
    // A folha não filtra o estado dos registos: usa todos os do período.
    supabase.from('time_records').select('date, clock_in, lunch_start, lunch_end, clock_out').eq('user_id', employeeId).gte('date', inicio).lte('date', fim),
    supabase
      .from('hourly_rates_history')
      .select('hourly_rate, overtime_rate')
      .eq('employee_id', employeeId)
      .lte('effective_date', fim)
      .order('effective_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1),
    supabase.from('profiles').select('hourly_rate, overtime_rate').eq('id', employeeId).maybeSingle(),
    supabase
      .from('salary_advance_requests')
      .select('approved_amount')
      .eq('employee_id', employeeId)
      .in('status', ['approved', 'paid'])
      .gte('requested_at', `${inicio}T00:00:00`)
      .lte('requested_at', `${fim}T23:59:59`),
    supabase.from('allowances').select('amount').eq('employee_id', employeeId).gte('date', inicio).lte('date', fim),
    supabase
      .from('payroll_transfers')
      .select('transfer_type, amount')
      .eq('employee_id', employeeId)
      .eq('target_period_start', mesInicio)
      .eq('target_period_end', mesFim),
  ]);

  for (const r of [registos, vales, abonos, transferencias]) if (r.error) throw r.error;

  const cfg: Record<string, number> = {};
  for (const s of definicoes.data || []) cfg[s.setting_key] = parseFloat(String(s.setting_value));
  const settings: DefinicoesCalculo = {
    jornada_padrao_horas: cfg.jornada_padrao_horas || 8,
    delay_tolerance_minutes: cfg.delay_tolerance_minutes || 15,
  };

  // Igual a getHourlyRateAtDate + `historical?.x || employee.x || 0`.
  const hist = historico.error ? null : historico.data?.[0];
  const atual = { hourly_rate: perfil.data?.hourly_rate || 0, overtime_rate: perfil.data?.overtime_rate || 0 };
  const taxa = hist ? { hourly_rate: hist.hourly_rate, overtime_rate: hist.overtime_rate } : perfil.error ? null : atual;
  const valorHora = Number(taxa?.hourly_rate) || Number(perfil.data?.hourly_rate) || 0;
  const valorHoraExtra = Number(taxa?.overtime_rate) || Number(perfil.data?.overtime_rate) || 0;

  const trans = (transferencias.data || []) as { transfer_type: string; amount: unknown }[];
  const abonosTotal =
    soma((abonos.data || []).map((a) => ({ v: a.amount }))) +
    soma(trans.filter((t) => t.transfer_type === 'allowance').map((t) => ({ v: t.amount })));
  const valesTotal =
    soma((vales.data || []).map((v) => ({ v: v.approved_amount }))) +
    soma(trans.filter((t) => t.transfer_type === 'salary_advance').map((t) => ({ v: t.amount })));

  return calcularSalario({
    registos: (registos.data || []) as RegistoHoras[],
    inicio,
    fim,
    settings,
    valorHora,
    valorHoraExtra,
    abonos: abonosTotal,
    vales: valesTotal,
  });
}
