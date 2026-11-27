import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/components/ui/use-toast';

/** Terminar sessão (mesmos passos do menu antigo: limpa armazenamento e cache). */
export function useSignOut() {
  const [aSair, setASair] = useState(false);
  const { toast } = useToast();

  const sair = async () => {
    try {
      setASair(true);
      localStorage.clear();
      sessionStorage.clear();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      if ('caches' in window) {
        const nomes = await caches.keys();
        await Promise.all(nomes.map((n) => caches.delete(n)));
      }
      toast({ title: 'Sessão terminada', description: 'Saiu do TCPonto.' });
    } catch (error) {
      console.error('Erro ao terminar sessão:', error);
      toast({ title: 'Não foi possível sair', description: 'Tente novamente ou limpe o cache do navegador.', variant: 'destructive' });
    } finally {
      setASair(false);
    }
  };

  return { sair, aSair };
}
