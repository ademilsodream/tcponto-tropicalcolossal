import * as React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ChevronRight, Loader2, Search, Users, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import SoAdministradores from '@/components/empresa/SoAdministradores';
import { cn } from '@/lib/utils';
import { estadoHoje, hhmm, ROTULO_ESTADO, semAcentos, type EstadoHoje, type RegistoDia } from '@/lib/empresaPonto';

interface Funcionario {
  id: string;
  name: string | null;
  employee_code: string | null;
}

type Filtro = 'todos' | 'com_ponto' | 'sem_ponto';

const COR_ESTADO: Record<EstadoHoje, string> = {
  sem_ponto: 'bg-destructive/10 text-danger-ink',
  a_trabalhar: 'bg-accent/15 text-teal-ink',
  almoco: 'bg-warning/15 text-warning-ink',
  saiu: 'bg-muted text-muted-foreground',
};

const iniciais = (nome?: string | null) =>
  (nome || '').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';

function ListaFuncionarios() {
  const hoje = format(new Date(), 'yyyy-MM-dd');
  const [busca, setBusca] = React.useState('');
  const [filtro, setFiltro] = React.useState<Filtro>('todos');

  const { data, isLoading, error } = useQuery({
    queryKey: ['empresa-funcionarios', hoje],
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('id, name, employee_code').eq('status', 'active').order('name'),
        supabase
          .from('time_records')
          .select('id, user_id, date, clock_in, lunch_start, lunch_end, clock_out, locations')
          .eq('date', hoje)
          .in('status', ['active', 'approved']),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      const porUser = new Map<string, RegistoDia>();
      for (const x of (r.data || []) as unknown as RegistoDia[]) porUser.set(x.user_id, x);
      return { funcionarios: (p.data || []) as Funcionario[], porUser };
    },
  });

  const funcionarios = React.useMemo(() => data?.funcionarios ?? [], [data]);
  const contagem = React.useMemo(() => {
    let com = 0;
    for (const f of funcionarios) if (data?.porUser.get(f.id)?.clock_in) com++;
    return { com, sem: funcionarios.length - com };
  }, [funcionarios, data]);

  const termos = semAcentos(busca.trim()).split(/\s+/).filter(Boolean);
  const visiveis = funcionarios.filter((f) => {
    const temPonto = !!data?.porUser.get(f.id)?.clock_in;
    if (filtro === 'com_ponto' && !temPonto) return false;
    if (filtro === 'sem_ponto' && temPonto) return false;
    const texto = semAcentos(`${f.name || ''} ${f.employee_code || ''}`);
    return termos.every((t) => texto.includes(t));
  });

  const chip = (valor: Filtro, texto: string) => (
    <button
      type="button"
      onClick={() => setFiltro(valor)}
      className={cn(
        'rounded-full px-3 py-1.5 text-xs font-bold transition-colors',
        filtro === valor ? 'bg-navy text-white' : 'bg-muted text-muted-foreground hover:text-foreground',
      )}
    >
      {texto}
    </button>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Empresa</p>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-foreground">
          <Users className="h-6 w-6" />
          Funcionários
        </h1>
        <p className="text-sm text-muted-foreground">Ponto de hoje, espelho, localizações e valores de cada funcionário.</p>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Procurar funcionário"
          aria-label="Procurar funcionário"
          className="pl-9 pr-9"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca('')}
            aria-label="Limpar busca"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {chip('todos', `Todos (${funcionarios.length})`)}
        {chip('com_ponto', `Com ponto hoje (${contagem.com})`)}
        {chip('sem_ponto', `Sem ponto hoje (${contagem.sem})`)}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          A carregar funcionários…
        </div>
      ) : error ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-danger-ink">
          Não foi possível carregar os funcionários. Verifique a ligação e tente de novo.
        </p>
      ) : visiveis.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Nenhum funcionário encontrado.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {visiveis.map((f) => {
            const r = data?.porUser.get(f.id);
            const estado = estadoHoje(r);
            return (
              <li key={f.id}>
                <Link to={`/empresa/${f.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50">
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent/20 text-sm font-extrabold text-teal-ink">
                    {iniciais(f.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{f.name || 'Sem nome'}</span>
                    <span className="block text-xs tabular-nums text-muted-foreground">
                      {r?.clock_in
                        ? `Entrada ${hhmm(r.clock_in)} · Almoço ${hhmm(r.lunch_start)} · Volta ${hhmm(r.lunch_end)} · Saída ${hhmm(r.clock_out)}`
                        : 'Ainda sem marcações hoje'}
                    </span>
                  </span>
                  <span className={cn('hidden flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-bold sm:inline-flex', COR_ESTADO[estado])}>
                    {ROTULO_ESTADO[estado]}
                  </span>
                  <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const EmpresaFuncionariosPage: React.FC = () => (
  <SoAdministradores>
    <ListaFuncionarios />
  </SoAdministradores>
);

export default EmpresaFuncionariosPage;
