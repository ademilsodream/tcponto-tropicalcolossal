import * as React from 'react';
import { Link } from 'react-router-dom';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useIsAdmin } from '@/hooks/useIsAdmin';

/** Mostra o conteúdo só a administradores; os restantes veem um aviso. */
export const SoAdministradores: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAdmin, loading } = useIsAdmin();

  if (loading) {
    return (
      <div className="flex items-center justify-center p-10 text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        A verificar acesso…
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md p-6">
        <div className="rounded-2xl border border-border bg-card p-6 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-muted-foreground" />
          <h1 className="mt-3 text-lg font-bold text-foreground">Sem acesso</h1>
          <p className="mt-1 text-sm text-muted-foreground">O menu Empresa é só para administradores.</p>
          <Link to="/" replace className="mt-4 inline-block text-sm font-semibold text-secondary hover:underline">
            Voltar ao registo de ponto
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default SoAdministradores;
