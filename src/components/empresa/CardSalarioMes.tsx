import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Wallet } from 'lucide-react';
import { useCurrency } from '@/contexts/CurrencyContext';
import { carregarSalarioMes } from '@/lib/salarioFolha';

/**
 * Salário do mês (líquido), calculado como na Folha de pagamento do TCRH.
 * Só é mostrado no menu Empresa (administradores).
 */
export const CardSalarioMes: React.FC<{ employeeId: string; ano: number; mesIndex: number; className?: string }> = ({
  employeeId,
  ano,
  mesIndex,
  className,
}) => {
  const { formatCurrency } = useCurrency();
  const { data, isLoading, error } = useQuery({
    queryKey: ['empresa-salario-mes', employeeId, ano, mesIndex],
    staleTime: 60_000,
    queryFn: () => carregarSalarioMes(employeeId, ano, mesIndex),
  });

  return (
    <div className={`rounded-2xl border border-border bg-card p-3 shadow-sm ${className ?? ''}`}>
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success/15 text-success-ink">
          <Wallet className="h-4 w-4" />
        </span>
        <p className="text-xs font-medium text-muted-foreground">Salário do mês</p>
      </div>
      {isLoading ? (
        <p className="mt-2 flex items-center text-sm text-muted-foreground">
          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          A calcular…
        </p>
      ) : error ? (
        <p className="mt-2 text-xs text-danger-ink">Não foi possível calcular.</p>
      ) : !data ? (
        <p className="mt-2 text-xl font-extrabold tabular-nums text-muted-foreground">—</p>
      ) : (
        <>
          <p className="mt-2 text-xl font-extrabold tabular-nums text-foreground">{formatCurrency(data.liquido)}</p>
          <dl className="mt-1.5 space-y-0.5 text-[11px] tabular-nums text-muted-foreground">
            <div className="flex justify-between gap-2"><dt>Normal</dt><dd>{formatCurrency(data.pagamentoNormal)}</dd></div>
            <div className="flex justify-between gap-2"><dt>Extra</dt><dd>{formatCurrency(data.pagamentoExtra)}</dd></div>
            {data.abonos > 0 && <div className="flex justify-between gap-2"><dt>Abonos</dt><dd>+{formatCurrency(data.abonos)}</dd></div>}
            {data.vales > 0 && <div className="flex justify-between gap-2"><dt>Vales</dt><dd>−{formatCurrency(data.vales)}</dd></div>}
          </dl>
          <p className="mt-1 text-[10px] text-muted-foreground">
            Até {data.fim.split('-').reverse().join('/')} · igual à folha do TCRH
          </p>
        </>
      )}
    </div>
  );
};

export default CardSalarioMes;
