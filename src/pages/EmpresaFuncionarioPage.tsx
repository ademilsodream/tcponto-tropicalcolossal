import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { format, subDays } from 'date-fns';
import { ArrowLeft, Check, ExternalLink, Loader2, MapPin } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import SoAdministradores from '@/components/empresa/SoAdministradores';
import EmployeeDetailedReport from '@/components/EmployeeDetailedReport';
import EmployeeMonthlySummary from '@/components/EmployeeMonthlySummary';
import { cn } from '@/lib/utils';
import { ACOES, estadoHoje, hhmm, linkMapa, ROTULO_ESTADO, type LocalBatida, type RegistoDia } from '@/lib/empresaPonto';

const DIAS_LOCALIZACOES = 30;

const dataPt = (d: string) => d.split('-').reverse().join('/');

function DetalheBatida({ local }: { local?: LocalBatida | null }) {
  if (!local) return null;
  const mapa = linkMapa(local);
  const dist = Number(local.distance);
  const prec = Number(local.gpsAccuracy);
  return (
    <span className="block text-xs text-muted-foreground">
      {local.locationName || 'Local desconhecido'}
      {Number.isFinite(dist) && local.locationName !== 'Remoto' ? ` · ${Math.round(dist)} m da obra` : ''}
      {Number.isFinite(prec) && local.gpsAccuracy != null ? ` · GPS ±${Math.round(prec)} m` : ''}
      {mapa && (
        <a href={mapa} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-secondary hover:underline">
          <ExternalLink className="h-3 w-3" />
          mapa
        </a>
      )}
    </span>
  );
}

function Hoje({ registo }: { registo: RegistoDia | null }) {
  const estado = estadoHoje(registo);
  return (
    <div className="space-y-3">
      <p className={cn('inline-flex rounded-full px-3 py-1 text-xs font-bold', estado === 'sem_ponto' ? 'bg-destructive/10 text-danger-ink' : 'bg-accent/15 text-teal-ink')}>
        {ROTULO_ESTADO[estado]}
      </p>
      <ol className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {ACOES.map((a) => {
          const hora = registo?.[a.key];
          return (
            <li key={a.key} className="flex items-start gap-3 px-4 py-3">
              <span
                className={cn(
                  'mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border-2 text-xs font-extrabold',
                  hora ? 'border-success bg-success text-white' : 'border-border text-muted-foreground',
                )}
              >
                {hora ? <Check className="h-4 w-4" /> : '—'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{a.label}</span>
                  <span className="font-mono text-sm font-bold tabular-nums text-foreground">{hhmm(hora)}</span>
                </span>
                {hora ? <DetalheBatida local={registo?.locations?.[a.key]} /> : <span className="block text-xs text-muted-foreground">Ainda não marcou</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Localizacoes({ registos }: { registos: RegistoDia[] }) {
  const comLocal = registos.filter((r) => ACOES.some((a) => r[a.key] && r.locations?.[a.key]));
  if (comLocal.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Sem batidas com localização nos últimos {DIAS_LOCALIZACOES} dias.</p>;
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Últimos {DIAS_LOCALIZACOES} dias, do mais recente para o mais antigo.</p>
      {comLocal.map((r) => (
        <div key={r.id} className="rounded-2xl border border-border bg-card p-4">
          <p className="mb-2 text-sm font-bold text-foreground">{dataPt(r.date)}</p>
          <ul className="space-y-2">
            {ACOES.filter((a) => r[a.key]).map((a) => (
              <li key={a.key} className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0 text-secondary" />
                <span className="min-w-0 flex-1">
                  <span className="text-sm font-semibold text-foreground">
                    {a.label} <span className="font-mono tabular-nums">{hhmm(r[a.key])}</span>
                  </span>
                  <DetalheBatida local={r.locations?.[a.key]} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function DetalheFuncionario() {
  const { id = '' } = useParams<{ id: string }>();
  const hoje = format(new Date(), 'yyyy-MM-dd');
  const desde = format(subDays(new Date(), DIAS_LOCALIZACOES), 'yyyy-MM-dd');

  const { data, isLoading, error } = useQuery({
    queryKey: ['empresa-funcionario', id, hoje],
    enabled: !!id,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const [p, r] = await Promise.all([
        supabase.from('profiles').select('id, name, employee_code').eq('id', id).maybeSingle(),
        supabase
          .from('time_records')
          .select('id, user_id, date, clock_in, lunch_start, lunch_end, clock_out, locations')
          .eq('user_id', id)
          .gte('date', desde)
          .in('status', ['active', 'approved'])
          .order('date', { ascending: false }),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      return { perfil: p.data as { id: string; name: string | null; employee_code: string | null } | null, registos: (r.data || []) as unknown as RegistoDia[] };
    },
  });

  const registoHoje = data?.registos.find((r) => r.date === hoje) ?? null;
  const mesAtual = React.useMemo(() => new Date(), []);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link to="/empresa" className="inline-flex items-center gap-1 text-sm font-semibold text-secondary hover:underline">
        <ArrowLeft className="h-4 w-4" />
        Funcionários
      </Link>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          A carregar…
        </div>
      ) : error || !data?.perfil ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-danger-ink">
          Não foi possível carregar este funcionário.
        </p>
      ) : (
        <>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Empresa · Funcionário</p>
            <h1 className="text-2xl font-extrabold text-foreground">{data.perfil.name || 'Sem nome'}</h1>
            {data.perfil.employee_code && <p className="text-sm text-muted-foreground">N.º {data.perfil.employee_code}</p>}
          </div>

          <Tabs defaultValue="hoje">
            <TabsList className="w-full justify-start overflow-x-auto">
              <TabsTrigger value="hoje">Hoje</TabsTrigger>
              <TabsTrigger value="localizacoes">Localizações</TabsTrigger>
              <TabsTrigger value="espelho">Espelho de ponto</TabsTrigger>
              <TabsTrigger value="valores">Valores</TabsTrigger>
            </TabsList>
            <TabsContent value="hoje" className="pt-2">
              <Hoje registo={registoHoje} />
            </TabsContent>
            <TabsContent value="localizacoes" className="pt-2">
              <Localizacoes registos={data.registos} />
            </TabsContent>
            <TabsContent value="espelho" className="pt-2">
              <EmployeeDetailedReport userId={id} selectedMonth={mesAtual} onBack={() => {}} />
            </TabsContent>
            <TabsContent value="valores" className="pt-2">
              <EmployeeMonthlySummary userId={id} selectedMonth={mesAtual} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

const EmpresaFuncionarioPage: React.FC = () => (
  <SoAdministradores>
    <DetalheFuncionario />
  </SoAdministradores>
);

export default EmpresaFuncionarioPage;
