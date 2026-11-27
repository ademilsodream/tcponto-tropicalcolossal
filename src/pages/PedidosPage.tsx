import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, subDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Clock, DollarSign, FileText, Loader2, Palmtree } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import { itensVisiveis } from '@/lib/employeeNav';
import { cn } from '@/lib/utils';

type Estado = 'pending' | 'approved' | 'rejected' | 'paid' | 'adjusted' | 'cancelled' | string;

interface Pedido {
  id: string;
  tipo: 'ajuste' | 'ferias' | 'vale';
  titulo: string;
  detalhe: string;
  estado: Estado;
  quando: string; // ISO
}

const ESTADO: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Pendente', cls: 'bg-warning/15 text-warning-ink' },
  approved: { label: 'Aprovado', cls: 'bg-success/15 text-success-ink' },
  paid: { label: 'Pago', cls: 'bg-success/15 text-success-ink' },
  adjusted: { label: 'Ajustado', cls: 'bg-secondary/12 text-secondary' },
  rejected: { label: 'Rejeitado', cls: 'bg-destructive/12 text-danger-ink' },
  cancelled: { label: 'Cancelado', cls: 'bg-muted text-muted-foreground' },
};

const CAMPO: Record<string, string> = {
  clockIn: 'Entrada', clock_in: 'Entrada',
  lunchStart: 'Início do almoço', lunch_start: 'Início do almoço',
  lunchEnd: 'Fim do almoço', lunch_end: 'Fim do almoço',
  clockOut: 'Saída', clock_out: 'Saída',
};

const ORDEM: Record<string, number> = { clockIn: 0, clock_in: 0, lunchStart: 1, lunch_start: 1, lunchEnd: 2, lunch_end: 2, clockOut: 3, clock_out: 3 };

const ICONE = { ajuste: Clock, ferias: Palmtree, vale: DollarSign };
const TOM = { ajuste: 'bg-secondary/12 text-secondary', ferias: 'bg-accent/15 text-teal-ink', vale: 'bg-warning/15 text-warning-ink' };

const euro = (v: number) => v.toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });
const dataCurta = (iso: string) => {
  try {
    return format(parseISO(iso), 'dd/MM', { locale: ptBR });
  } catch {
    return iso;
  }
};

/** Pedidos: atalhos para fazer um pedido e lista dos meus pedidos recentes com o estado. */
const PedidosPage: React.FC = () => {
  const { user, profile } = useOptimizedAuth();
  const atalhos = itensVisiveis(profile as { contratado?: boolean } | null).filter((i) => i.grupo === 'pedidos' && i.path !== '/pedidos');
  const desde = format(subDays(new Date(), 60), 'yyyy-MM-dd');

  const { data: pedidos = [], isLoading } = useQuery({
    queryKey: ['meus-pedidos', user?.id, desde],
    enabled: !!user?.id,
    staleTime: 30000,
    queryFn: async () => {
      const id = user!.id;
      const [ajustes, ferias, vales] = await Promise.all([
        supabase.from('edit_requests').select('id, date, field, new_value, status, created_at').eq('employee_id', id).gte('created_at', `${desde}T00:00:00`).order('created_at', { ascending: false }).limit(50),
        supabase.from('vacation_requests').select('id, start_date, end_date, working_days, days, status, requested_at').eq('employee_id', id).gte('requested_at', `${desde}T00:00:00`).order('requested_at', { ascending: false }).limit(20),
        supabase.from('salary_advance_requests').select('id, requested_amount, approved_amount, status, requested_at, payment_date').eq('employee_id', id).gte('requested_at', `${desde}T00:00:00`).order('requested_at', { ascending: false }).limit(20),
      ]);
      const lista: Pedido[] = [];
      // Ajustes do mesmo dia contam como um pedido
      const porDia = new Map<string, any[]>();
      (ajustes.data || []).forEach((a: any) => {
        const k = `${a.date}|${a.status}`;
        porDia.set(k, [...(porDia.get(k) || []), a]);
      });
      porDia.forEach((grupo) => {
        const a = grupo[0];
        lista.push({
          id: `aj-${a.id}`,
          tipo: 'ajuste',
          titulo: `Ajuste · ${dataCurta(a.date)}`,
          detalhe: [...grupo].sort((x, y) => (ORDEM[x.field] ?? 9) - (ORDEM[y.field] ?? 9)).map((g) => `${CAMPO[g.field] || g.field} ${String(g.new_value || '').slice(0, 5)}`).join(' · '),
          estado: a.status,
          quando: a.created_at,
        });
      });
      (ferias.data || []).forEach((f: any) =>
        lista.push({
          id: `fe-${f.id}`,
          tipo: 'ferias',
          titulo: `Férias · ${dataCurta(f.start_date)} a ${dataCurta(f.end_date)}`,
          detalhe: `${f.working_days ?? f.days} dias úteis`,
          estado: f.status,
          quando: f.requested_at,
        }),
      );
      (vales.data || []).forEach((v: any) =>
        lista.push({
          id: `va-${v.id}`,
          tipo: 'vale',
          titulo: `Vale · ${euro(Number(v.approved_amount ?? v.requested_amount ?? 0))}`,
          detalhe: v.payment_date ? `Pago a ${dataCurta(v.payment_date)}` : `Pedido a ${dataCurta(v.requested_at)}`,
          estado: v.status,
          quando: v.requested_at,
        }),
      );
      return lista.sort((a, b) => (b.quando || '').localeCompare(a.quando || ''));
    },
  });

  const pendentes = pedidos.filter((p) => p.estado === 'pending').length;

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-border bg-card px-4 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <FileText className="h-6 w-6 text-secondary" />
          <h1 className="text-xl font-bold text-foreground">Pedidos</h1>
        </div>
      </div>

      <div className="mx-auto max-w-3xl space-y-4 p-4">
        {/* Fazer um pedido */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {atalhos.map((a) => {
            const Icon = a.icon;
            return (
              <Link
                key={a.path}
                to={a.path}
                className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 shadow-sm transition-colors hover:bg-muted/50"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-teal-ink">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-sm font-semibold text-foreground">{a.label}</span>
                {a.descricao && <span className="-mt-1 text-xs text-muted-foreground">{a.descricao}</span>}
              </Link>
            );
          })}
        </div>

        {/* Os meus pedidos */}
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground">Os meus pedidos</h2>
            <span className="text-xs text-muted-foreground">
              {pendentes > 0 ? `${pendentes} à espera de resposta · ` : ''}últimos 60 dias
            </span>
          </div>
          {isLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-accent" /> A carregar…
            </div>
          ) : pedidos.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">Não fez pedidos nos últimos 60 dias.</p>
          ) : (
            <ul className="divide-y divide-border">
              {pedidos.map((p) => {
                const Icon = ICONE[p.tipo];
                const est = ESTADO[p.estado] || { label: p.estado, cls: 'bg-muted text-muted-foreground' };
                return (
                  <li key={p.id} className="flex items-center gap-3 py-3">
                    <span className={cn('flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl', TOM[p.tipo])}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">{p.titulo}</p>
                      <p className="truncate text-xs text-muted-foreground">{p.detalhe}</p>
                    </div>
                    <span className={cn('flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-bold', est.cls)}>{est.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default PedidosPage;
