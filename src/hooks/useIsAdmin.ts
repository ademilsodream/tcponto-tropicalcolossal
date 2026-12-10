import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';

/**
 * Administrador = papel admin/super_admin (mesma regra `is_admin_any()` das políticas da base de dados).
 * Os dados dos outros funcionários continuam protegidos no servidor; isto só decide o que o menu mostra.
 */
export function useIsAdmin(): { isAdmin: boolean; loading: boolean } {
  const { user } = useOptimizedAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['is-admin', user?.id],
    enabled: !!user?.id,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_admin_any');
      if (error) return false;
      return data === true;
    },
  });
  return { isAdmin: data === true, loading: !!user?.id && isLoading };
}
