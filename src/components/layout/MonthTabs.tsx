import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Separadores do ecrã Mês: resumo do mês e espelho de ponto. */
export function MonthTabs({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const tabs = [
    { to: '/monthly-summary', label: 'Resumo' },
    { to: '/detailed-report', label: 'Espelho' },
  ];
  return (
    <div role="tablist" className={cn('inline-flex rounded-xl bg-muted p-1', className)}>
      {tabs.map((t) => {
        const ativo = pathname === t.to;
        return (
          <Link
            key={t.to}
            to={t.to}
            role="tab"
            aria-selected={ativo}
            replace
            className={cn(
              'rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors',
              ativo ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
