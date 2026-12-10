
import React, { useState, useEffect } from 'react';
import CardSalarioMes from '@/components/empresa/CardSalarioMes';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar, ChevronLeft, ChevronRight, Briefcase, Clock9, AlarmClock, Utensils, Coffee, DollarSign } from 'lucide-react';
import { format, isSameMonth, endOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import { supabase } from '@/integrations/supabase/client';
import { calculateWorkingHours } from '@/utils/timeCalculations';
import { Progress } from '@/components/ui/progress';
import { useNavigate } from 'react-router-dom';
import { MonthTabs } from '@/components/layout/MonthTabs';

interface MonthlySummary {
  totalHours: number;
  normalHours: number;
  overtimeHours: number;
  totalPay: number;
  normalPay: number;
  overtimePay: number;
  workingDays: number;
  lunchHours: number; // novo
  plannedHours: number; // novo
}

interface EmployeeMonthlySummaryProps {
  selectedMonth: Date;
  onBack?: () => void;
  /** Menu Empresa (administradores): mostra o resumo deste funcionário em vez do próprio. */
  userId?: string;
}

// Função para formatar horas no padrão HH:MM
const formatHoursAsTime = (hours: number) => {
  if (typeof hours !== 'number' || isNaN(hours) || hours < 0) {
    return '00:00';
  }

  const totalMinutes = Math.round(hours * 60);
  const hoursDisplay = Math.floor(totalMinutes / 60);
  const minutesDisplay = totalMinutes % 60;

  return `${hoursDisplay.toString().padStart(2, '0')}:${minutesDisplay.toString().padStart(2, '0')}`;
};

// Gerar lista de meses para o seletor
const generateMonths = () => {
  const months = [] as { value: number; label: string }[];
  for (let i = 0; i < 12; i++) {
    const date = new Date(2024, i, 1);
    months.push({ value: i, label: format(date, 'MMMM', { locale: ptBR }) });
  }
  return months;
};

// Gerar lista de anos (últimos 5 anos)
const generateYears = () => {
  const currentYear = new Date().getFullYear();
  const years = [] as { value: number; label: string }[];
  for (let i = 0; i < 5; i++) {
    const year = currentYear - i;
    years.push({ value: year, label: year.toString() });
  }
  return years;
};

// Contar dias úteis (seg-sex) entre duas datas, inclusivo
const countBusinessDays = (start: Date, end: Date) => {
  let count = 0;
  const d = new Date(start);
  d.setHours(0, 0, 0, 0);
  const last = new Date(end);
  last.setHours(0, 0, 0, 0);
  while (d <= last) {
    const day = d.getDay();
    if (day >= 1 && day <= 5) count++;
    d.setDate(d.getDate() + 1);
  }
  return count;
};

interface DiaMes {
  data: string;
  dia: number;
  dow: number;
  tipo: 'normal' | 'extra' | 'falta' | 'folga' | 'vazio' | 'futuro';
  extra: number;
}

const COR_DIA: Record<DiaMes['tipo'], string> = {
  normal: 'bg-accent/25 text-teal-ink',
  extra: 'bg-warning/25 text-warning-ink',
  falta: 'bg-destructive/20 text-danger-ink',
  folga: 'bg-muted text-muted-foreground',
  vazio: 'bg-card border border-border text-muted-foreground',
  futuro: 'bg-muted/40 text-muted-foreground/50',
};

const EmployeeMonthlySummary: React.FC<EmployeeMonthlySummaryProps> = ({ selectedMonth: initialMonth, userId }) => {
  // Estado interno para período selecionado
  const [selectedYear, setSelectedYear] = useState(initialMonth.getFullYear());
  const [selectedMonthIndex, setSelectedMonthIndex] = useState(initialMonth.getMonth());
  const [dias, setDias] = useState<DiaMes[]>([]);
  const navigate = useNavigate();
  
  const [summary, setSummary] = useState<MonthlySummary>({
    totalHours: 0,
    normalHours: 0,
    overtimeHours: 0,
    totalPay: 0,
    normalPay: 0,
    overtimePay: 0,
    workingDays: 0,
    lunchHours: 0,
    plannedHours: 0,
  });
  const [loading, setLoading] = useState(true);
  const [hourlyRate, setHourlyRate] = useState(50);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const { formatCurrency } = useCurrency();
  const { user: authUser } = useOptimizedAuth();
  const user = React.useMemo(() => (userId ? { id: userId } : authUser), [userId, authUser]);
  const modoAdmin = !!userId;

  // Data base do período selecionado (primeiro dia do mês)
  const baseDate = new Date(selectedYear, selectedMonthIndex, 1);

  // Carregar perfil do usuário primeiro
  useEffect(() => {
    if (user) {
      loadUserProfile();
    }
  }, [user]);

  // Recarregar resumo quando período muda
  useEffect(() => {
    if (user && profileLoaded) {
      loadMonthlySummary();
    }
  }, [selectedYear, selectedMonthIndex, user, profileLoaded, hourlyRate]);

  const loadUserProfile = async () => {
    if (!user) return;

    try {
      const { data } = await supabase
        .from('profiles')
        .select('hourly_rate')
        .eq('id', user.id)
        .single();

      const rate = Number(data?.hourly_rate);
      setHourlyRate(!isNaN(rate) ? rate : 50);
    } catch {
      setHourlyRate(50);
    } finally {
      setProfileLoaded(true);
    }
  };

  // Auxiliar para somar almoço do dia
  const getLunchHours = (lunchStart?: string, lunchEnd?: string) => {
    if (!lunchStart || !lunchEnd) return 0;
    const [sh, sm] = lunchStart.split(':').map(Number);
    const [eh, em] = lunchEnd.split(':').map(Number);
    const minutes = (eh * 60 + em) - (sh * 60 + sm);
    return Math.max(0, minutes) / 60;
  };

  const loadMonthlySummary = async () => {
    if (!user || !profileLoaded) return;

    setLoading(true);
    try {
      const periodStart = new Date(selectedYear, selectedMonthIndex, 1);
      const periodEnd = endOfMonth(periodStart);

      const startDate = format(periodStart, 'yyyy-MM-01');
      const endDate = format(periodEnd, 'yyyy-MM-dd');

      // Jornada padrão (fallback)
      const { data: systemSettings } = await supabase
        .from('system_settings')
        .select('setting_key, setting_value')
        .eq('setting_key', 'jornada_padrao_horas')
        .maybeSingle();
      const jornadaPadrao = systemSettings ? Number(systemSettings.setting_value) : 8;

      // Turno do funcionário
      const { data: profileData } = await supabase
        .from('profiles')
        .select('shift_id')
        .eq('id', user.id)
        .maybeSingle();

      let schedulesByDow: Record<number, { start: string; end: string; bStart?: string | null; bEnd?: string | null }> = {};
      if (profileData?.shift_id) {
        const { data: schedules } = await supabase
          .from('work_shift_schedules')
          .select('day_of_week, start_time, end_time, break_start_time, break_end_time, is_active')
          .eq('shift_id', profileData.shift_id)
          .eq('is_active', true);
        (schedules || []).forEach((s: any) => {
          if (s.start_time && s.end_time) {
            schedulesByDow[s.day_of_week] = {
              start: s.start_time,
              end: s.end_time,
              bStart: s.break_start_time,
              bEnd: s.break_end_time,
            };
          }
        });
      }

      const { data: records } = await supabase
        .from('time_records')
        .select('*')
        .eq('user_id', user.id)
        .gte('date', startDate)
        .lte('date', endDate)
        .in('status', ['active', 'approved']);

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const untilDate = isSameMonth(today, periodStart) ? today : periodEnd;

      // Helper: duração em horas a partir de strings HH:mm[:ss]
      const diffHours = (start: string, end: string) => {
        const [sh, sm] = start.split(':').map(Number);
        const [eh, em] = end.split(':').map(Number);
        return Math.max(0, (eh * 60 + em) - (sh * 60 + sm)) / 60;
      };
      const scheduleHours = (sch?: { start: string; end: string; bStart?: string | null; bEnd?: string | null }) => {
        if (!sch) return 0;
        const work = diffHours(sch.start, sch.end);
        const brk = sch.bStart && sch.bEnd ? diffHours(sch.bStart, sch.bEnd) : 0;
        return Math.max(0, work - brk);
      };

      // Index de registros por data (YYYY-MM-DD)
      const recordsByDate = new Map<string, any>();
      (records || []).forEach(r => recordsByDate.set(r.date, r));

      const hasShift = Object.keys(schedulesByDow).length > 0;

      // Calcular horas previstas dia-a-dia
      let plannedHours = 0;
      const cursor = new Date(periodStart);
      cursor.setHours(0, 0, 0, 0);
      while (cursor <= untilDate) {
        const dow = cursor.getDay();
        const dateStr = format(cursor, 'yyyy-MM-dd');
        if (hasShift) {
          const sch = schedulesByDow[dow];
          if (sch) {
            plannedHours += scheduleHours(sch);
          } else if (recordsByDate.has(dateStr)) {
            // Folga trabalhada: usa jornada padrão como referência
            plannedHours += jornadaPadrao;
          }
        } else {
          // Fallback: comportamento anterior
          if (dow >= 1 && dow <= 5) plannedHours += jornadaPadrao;
          else if (recordsByDate.has(dateStr)) plannedHours += jornadaPadrao;
        }
        cursor.setDate(cursor.getDate() + 1);
      }

      const initial = {
        totalHours: 0,
        normalHours: 0,
        overtimeHours: 0,
        totalPay: 0,
        normalPay: 0,
        overtimePay: 0,
        workingDays: 0,
        lunchHours: 0,
        plannedHours,
      } as MonthlySummary;

      const result = (records || []).reduce((acc, record) => {
        const totalHours = Number(record.total_hours || 0);
        const lunch = getLunchHours(record.lunch_start, record.lunch_end);
        // Dia trabalhado = registro completo (4 batidas)
        const isComplete = !!(record.clock_in && record.lunch_start && record.lunch_end && record.clock_out);
        return {
          ...acc,
          totalHours: acc.totalHours + totalHours,
          workingDays: acc.workingDays + (isComplete ? 1 : 0),
          lunchHours: acc.lunchHours + lunch,
        };
      }, initial);

      // Horas extra contadas DIA A DIA (como no TCRH): em cada dia, o que passa da
      // jornada é extra. Usa as colunas normal_hours/overtime_hours que a base de
      // dados calcula em cada registo. As horas previstas ficam só como referência.
      const overtimeHours = (records || []).reduce((s, r: any) => s + Number(r.overtime_hours || 0), 0);
      const normalHours = (records || []).reduce((s, r: any) => s + Number(r.normal_hours || 0), 0);

      // Estado de cada dia do mês para o calendário
      const hojeStr = format(new Date(), 'yyyy-MM-dd');
      const diasMes: DiaMes[] = [];
      const c = new Date(periodStart);
      while (c <= periodEnd) {
        const ds = format(c, 'yyyy-MM-dd');
        const r: any = recordsByDate.get(ds);
        const dow = c.getDay();
        let tipo: DiaMes['tipo'];
        if (ds > hojeStr) tipo = 'futuro';
        else if (r?.clock_in && !r?.clock_out && ds < hojeStr) tipo = 'falta';
        else if (r?.clock_in && Number(r?.overtime_hours || 0) > 0) tipo = 'extra';
        else if (r?.clock_in) tipo = 'normal';
        else if (dow === 0 || dow === 6) tipo = 'folga';
        else tipo = 'vazio';
        diasMes.push({ data: ds, dia: c.getDate(), dow, tipo, extra: Number(r?.overtime_hours || 0) });
        c.setDate(c.getDate() + 1);
      }
      setDias(diasMes);

      setSummary({ ...result, normalHours, overtimeHours });
    } catch (error) {
      console.error('Error loading monthly summary:', error);
      setSummary(prev => ({ ...prev, totalHours: 0, normalHours: 0, overtimeHours: 0, workingDays: 0, lunchHours: 0 }));
    } finally {
      setLoading(false);
    }
  };

  // Navegação rápida entre meses
  const goToPreviousMonth = () => {
    if (selectedMonthIndex === 0) {
      setSelectedMonthIndex(11);
      setSelectedYear(selectedYear - 1);
    } else {
      setSelectedMonthIndex(selectedMonthIndex - 1);
    }
  };

  const goToNextMonth = () => {
    const currentDate = new Date();
    const nextMonth = selectedMonthIndex === 11 ? 0 : selectedMonthIndex + 1;
    const nextYear = selectedMonthIndex === 11 ? selectedYear + 1 : selectedYear;
    if (nextYear > currentDate.getFullYear() || (nextYear === currentDate.getFullYear() && nextMonth > currentDate.getMonth())) return;
    setSelectedMonthIndex(nextMonth);
    setSelectedYear(nextYear);
  };

  const canGoToNextMonth = () => {
    const currentDate = new Date();
    const nextMonth = selectedMonthIndex === 11 ? 0 : selectedMonthIndex + 1;
    const nextYear = selectedMonthIndex === 11 ? selectedYear + 1 : selectedYear;
    return !(nextYear > currentDate.getFullYear() || (nextYear === currentDate.getFullYear() && nextMonth > currentDate.getMonth()));
  };

  if (loading || !profileLoaded) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-muted-foreground">
          <div className="flex items-center justify-center mb-2">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-500"></div>
          </div>
          A carregar resumo mensal…
        </CardContent>
      </Card>
    );
  }

  const months = generateMonths();
  const years = generateYears();

  const progress = Math.min(100, Math.round((summary.totalHours / Math.max(1, summary.plannedHours)) * 100));

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-card shadow-sm border-b border-border px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Calendar className="w-6 h-6 text-secondary" />
            <h1 className="text-xl font-bold text-foreground">Mês</h1>
          </div>
          <MonthTabs />
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Controles de período */}
        <div className="bg-white rounded-xl shadow-sm border p-4">
          <div className="flex items-center gap-3 mb-4">
            <Button variant="outline" size="sm" onClick={goToPreviousMonth} className="h-10 w-10 p-0">
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2 flex-1">
              <Select value={selectedMonthIndex.toString()} onValueChange={(v) => setSelectedMonthIndex(parseInt(v))}>
                <SelectTrigger className="h-10 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {months.map(m => <SelectItem key={m.value} value={m.value.toString()} className="text-base">{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={selectedYear.toString()} onValueChange={(v) => setSelectedYear(parseInt(v))}>
                <SelectTrigger className="h-10 w-20 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map(y => <SelectItem key={y.value} value={y.value.toString()} className="text-base">{y.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" size="sm" onClick={goToNextMonth} disabled={!canGoToNextMonth()} className="h-10 w-10 p-0">
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
          <div className="text-base text-muted-foreground text-center">{format(baseDate, 'MMMM yyyy', { locale: ptBR })}</div>
        </div>

        {/* Barra de progresso Trabalhadas vs Previstas */}
        <div className="bg-white rounded-xl shadow-sm border p-4">
          <div className="flex items-center justify-between text-base text-foreground mb-2">
            <span className="font-medium">Progresso do mês</span>
            <span className="font-bold">{formatHoursAsTime(summary.totalHours)} / {formatHoursAsTime(summary.plannedHours)}</span>
          </div>
          <Progress value={progress} className="h-4" />
        </div>

        {/* Números do mês */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: 'Dias trabalhados', valor: String(summary.workingDays), Icon: Briefcase, tom: 'bg-secondary/12 text-secondary' },
            { label: 'Horas trabalhadas', valor: formatHoursAsTime(summary.totalHours), Icon: Clock9, tom: 'bg-accent/15 text-teal-ink' },
            { label: 'Horas extra', valor: formatHoursAsTime(summary.overtimeHours), Icon: AlarmClock, tom: 'bg-warning/15 text-warning-ink' },
            { label: 'Horas previstas', valor: formatHoursAsTime(summary.plannedHours), Icon: AlarmClock, tom: 'bg-muted text-muted-foreground' },
            { label: 'Horas de almoço', valor: formatHoursAsTime(summary.lunchHours), Icon: Coffee, tom: 'bg-muted text-muted-foreground' },
          ].map((k, i) => (
            <div key={k.label} className={`rounded-2xl border border-border bg-card p-3 shadow-sm ${i === 4 ? 'col-span-2 sm:col-span-1' : ''}`}>
              <div className="flex items-center gap-2">
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${k.tom}`}>
                  <k.Icon className="h-4 w-4" />
                </span>
                <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
              </div>
              <p className="mt-2 text-xl font-extrabold tabular-nums text-foreground">{k.valor}</p>
            </div>
          ))}
          {/* Valores só no menu Empresa (administradores); o funcionário nunca vê este card. */}
          {modoAdmin && userId && (
            <CardSalarioMes employeeId={userId} ano={selectedYear} mesIndex={selectedMonthIndex} className="col-span-2 sm:col-span-1" />
          )}
        </div>

        {/* Calendário do mês */}
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Dia a dia</h2>
            {dias.filter((d) => d.tipo === 'falta').length > 0 && (
              <span className="rounded-full bg-destructive/12 px-2 py-0.5 text-xs font-bold text-danger-ink">
                {dias.filter((d) => d.tipo === 'falta').length} a rever
              </span>
            )}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground">
            {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {dias.length > 0 && Array.from({ length: (dias[0].dow + 6) % 7 }).map((_, i) => <span key={`v${i}`} />)}
            {dias.map((d) => (
              <button
                key={d.data}
                type="button"
                onClick={() => !modoAdmin && d.tipo === 'falta' && navigate('/adjust-previous-days')}
                title={d.tipo === 'falta' ? 'Falta a saída: tocar para pedir ajuste' : d.tipo === 'extra' ? `Com extra: ${formatHoursAsTime(d.extra)}` : undefined}
                className={`h-9 rounded-lg text-xs font-bold tabular-nums ${COR_DIA[d.tipo]} ${d.data === format(new Date(), 'yyyy-MM-dd') ? 'ring-2 ring-accent' : ''} ${d.tipo === 'falta' ? 'cursor-pointer' : 'cursor-default'}`}
              >
                {d.dia}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-accent/40" />Normal</span>
            <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-warning/40" />Com extra</span>
            <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-destructive/30" />Falta a saída</span>
            <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-muted" />Folga</span>
          </div>
          {!modoAdmin && dias.some((d) => d.tipo === 'falta') && (
            <button
              type="button"
              onClick={() => navigate('/adjust-previous-days')}
              className="mt-3 text-sm font-semibold text-secondary hover:underline"
            >
              Pedir ajuste dos dias a rever →
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default EmployeeMonthlySummary;
