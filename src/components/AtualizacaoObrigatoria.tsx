import * as React from 'react';
import { Capacitor } from '@capacitor/core';
import { Download, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { compararVersoes, getAppVersion } from '@/utils/appVersion';
import { Button } from '@/components/ui/button';

interface Estado {
  versaoAtual: string;
  versaoMinima: string;
  link: string;
}

/**
 * Na app instalada, compara a versão com `tcponto_versao_minima` (system_settings).
 * Se for mais antiga, mostra só o ecrã para atualizar: versões antigas não têm as
 * correções de GPS e de falta de rede. Se a verificação falhar (sem internet),
 * deixa usar a app normalmente para não impedir a batida.
 */
export const AtualizacaoObrigatoria: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [desatualizada, setDesatualizada] = React.useState<Estado | null>(null);

  const verificar = React.useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    try {
      const [versaoAtual, { data, error }] = await Promise.all([
        getAppVersion(),
        supabase
          .from('system_settings')
          .select('setting_key, setting_value')
          .in('setting_key', ['tcponto_versao_minima', 'tcponto_link_atualizacao']),
      ]);
      if (error || !data) return;
      const valor = (k: string) => data.find((x) => x.setting_key === k)?.setting_value?.trim() || '';
      const versaoMinima = valor('tcponto_versao_minima');
      if (!versaoMinima || versaoMinima === '0') {
        setDesatualizada(null);
        return;
      }
      setDesatualizada(
        compararVersoes(versaoAtual, versaoMinima) < 0
          ? { versaoAtual, versaoMinima, link: valor('tcponto_link_atualizacao') }
          : null,
      );
    } catch {
      // Sem ligação: não bloquear.
    }
  }, []);

  React.useEffect(() => {
    void verificar();
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void verificar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [verificar]);

  if (!desatualizada) return <>{children}</>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-teal-ink">
          <Download className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-lg font-extrabold text-foreground">Atualize o TC Ponto</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Esta versão ({desatualizada.versaoAtual}) já não é suportada. Instale a versão {desatualizada.versaoMinima} ou
          mais recente para continuar a registar o ponto: tem correções no GPS e no registo sem internet.
        </p>
        {desatualizada.link ? (
          <Button asChild className="mt-5 w-full">
            <a href={desatualizada.link} target="_blank" rel="noreferrer">
              <Download className="mr-2 h-4 w-4" />
              Descarregar a versão nova
            </a>
          </Button>
        ) : (
          <p className="mt-5 rounded-lg bg-muted p-3 text-sm font-semibold text-foreground">
            Peça a versão nova da app ao RH.
          </p>
        )}
        <Button variant="ghost" className="mt-2 w-full" onClick={() => void verificar()}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Já atualizei
        </Button>
      </div>
    </div>
  );
};

export default AtualizacaoObrigatoria;
