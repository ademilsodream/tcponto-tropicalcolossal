import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronRight, Clock, FileText, Loader2, LogOut, MoreHorizontal } from 'lucide-react';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import { useSignOut } from '@/hooks/useSignOut';
import { itensVisiveis, grupoDaRota, rotaAtiva, TITULO_GRUPO, type GrupoNav, type ItemNav } from '@/lib/employeeNav';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { cn } from '@/lib/utils';

const iniciais = (nome?: string | null) =>
  (nome || '').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';

/** Menu lateral navy (computador, a partir de 1024px). */
export function EmployeeSidebar() {
  const { pathname } = useLocation();
  const { profile, user } = useOptimizedAuth();
  const { sair, aSair } = useSignOut();
  const { isAdmin } = useIsAdmin();
  const itens = itensVisiveis(profile as { contratado?: boolean } | null, isAdmin);
  const grupos: GrupoNav[] = (['ponto', 'pedidos', 'mais', 'empresa'] as GrupoNav[]).filter((g) => itens.some((i) => i.grupo === g));

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-navy text-white lg:flex">
      <div className="flex items-center gap-3 px-5 pb-3 pt-5">
        <img src="/lovable-uploads/669270b6-ec43-4161-8f51-34a39fc1b06f.png" alt="" className="h-10 w-10 rounded-full ring-2 ring-white/15" />
        <div className="min-w-0">
          <p className="truncate text-base font-bold leading-tight">TCPonto</p>
          <p className="truncate text-xs text-white/60">Registo de ponto</p>
        </div>
      </div>
      <nav aria-label="Menu principal" className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {grupos.map((g) => (
          <div key={g} className="pt-3">
            <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">{TITULO_GRUPO[g]}</p>
            <div className="space-y-0.5">
              {itens.filter((i) => i.grupo === g).map((i) => {
                const ativo = rotaAtiva(i, pathname);
                const Icon = i.icon;
                return (
                  <Link
                    key={i.path}
                    to={i.path}
                    replace={i.path === '/'}
                    aria-current={ativo ? 'page' : undefined}
                    className={cn(
                      'flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors',
                      ativo ? 'bg-accent font-semibold text-navy' : 'text-white/75 hover:bg-white/10 hover:text-white',
                    )}
                  >
                    <Icon className="h-4 w-4 flex-shrink-0" />
                    <span className="truncate">{i.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="flex items-center gap-3 border-t border-white/10 px-4 py-3">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-navy">
          {iniciais(profile?.name || user?.email)}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{profile?.name || user?.email}</p>
        <button
          type="button"
          onClick={sair}
          disabled={aSair}
          title="Terminar sessão"
          aria-label="Terminar sessão"
          className="rounded-lg p-2 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
        >
          {aSair ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}

function PainelGrupo({
  aberto,
  onFechar,
  titulo,
  itens,
  comSair,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  itens: ItemNav[];
  comSair?: boolean;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { sair, aSair } = useSignOut();
  return (
    <Drawer open={aberto} onOpenChange={(o) => !o && onFechar()} shouldScaleBackground={false}>
      <DrawerContent className="pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DrawerTitle className="px-5 pb-2 pt-4 text-lg font-bold">{titulo}</DrawerTitle>
        <div className="space-y-1 px-3 pb-2">
          {itens.map((i) => {
            const Icon = i.icon;
            const ativo = rotaAtiva(i, pathname);
            return (
              <button
                key={i.path}
                type="button"
                onClick={() => {
                  onFechar();
                  navigate(i.path);
                }}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors',
                  ativo ? 'bg-accent/15' : 'hover:bg-muted',
                )}
              >
                <span className={cn('flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl', ativo ? 'bg-accent text-navy' : 'bg-muted text-secondary')}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{i.label}</span>
                  {i.descricao && <span className="block text-xs text-muted-foreground">{i.descricao}</span>}
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>
            );
          })}
          {comSair && (
            <button
              type="button"
              onClick={sair}
              disabled={aSair}
              className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-danger-ink hover:bg-destructive/10 disabled:opacity-50"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-destructive/10">
                {aSair ? <Loader2 className="h-5 w-5 animate-spin" /> : <LogOut className="h-5 w-5" />}
              </span>
              <span className="text-sm font-semibold">{aSair ? 'A sair…' : 'Terminar sessão'}</span>
            </button>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

/** Barra de baixo (telemóvel e tablet, abaixo de 1024px). */
export function EmployeeBottomNav({ avisosPorLer = 0 }: { avisosPorLer?: number }) {
  const { pathname } = useLocation();
  const { profile } = useOptimizedAuth();
  const { isAdmin } = useIsAdmin();
  const itens = itensVisiveis(profile as { contratado?: boolean } | null, isAdmin);
  const [painel, setPainel] = React.useState<'mais' | null>(null);
  const grupo = grupoDaRota(pathname);
  const noMes = pathname === '/monthly-summary' || pathname === '/detailed-report';

  const base = 'relative flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold';
  const tom = (ativo: boolean) => (ativo ? 'text-teal-ink' : 'text-muted-foreground');
  const traco = (ativo: boolean) =>
    ativo ? <span className="absolute top-0 h-[3px] w-8 rounded-b bg-accent" aria-hidden="true" /> : null;

  return (
    <>
      <nav
        aria-label="Navegação"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <Link to="/" replace aria-current={pathname === '/' ? 'page' : undefined} className={cn(base, tom(pathname === '/'))}>
          {traco(pathname === '/')}
          <span className="relative">
            <Clock className="h-6 w-6" />
            {avisosPorLer > 0 && (
              <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[10px] font-bold text-white">
                {avisosPorLer > 9 ? '9+' : avisosPorLer}
              </span>
            )}
          </span>
          Ponto
        </Link>
        <Link to="/monthly-summary" aria-current={noMes ? 'page' : undefined} className={cn(base, tom(noMes))}>
          {traco(noMes)}
          <CalendarDays className="h-6 w-6" />
          Mês
        </Link>
        <Link to="/pedidos" aria-current={grupo === 'pedidos' ? 'page' : undefined} className={cn(base, tom(grupo === 'pedidos'))}>
          {traco(grupo === 'pedidos')}
          <FileText className="h-6 w-6" />
          Pedidos
        </Link>
        <button type="button" onClick={() => setPainel('mais')} className={cn(base, tom(grupo === 'mais'))}>
          {traco(grupo === 'mais')}
          <MoreHorizontal className="h-6 w-6" />
          Mais
        </button>
      </nav>

      <PainelGrupo aberto={painel === 'mais'} onFechar={() => setPainel(null)} titulo="Mais" itens={itens.filter((i) => i.grupo === 'mais' || i.grupo === 'empresa')} comSair />
    </>
  );
}
