
import * as React from 'react';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import SessionWarning from '@/components/SessionWarning';
import { EmployeeBottomNav, EmployeeSidebar } from '@/components/layout/EmployeeNav';
import { useUnreadAnnouncements } from '@/hooks/useUnreadAnnouncements';
import AtualizacaoObrigatoria from '@/components/AtualizacaoObrigatoria';

interface EmployeeLayoutProps {
  children: React.ReactNode;
}

const EmployeeLayout: React.FC<EmployeeLayoutProps> = ({ children }) => {
  const { user, profile, sessionWarning, renewSession, dismissSessionWarning } = useOptimizedAuth();
  const { unreadCount } = useUnreadAnnouncements(user?.id || '');

  const handleRenewSession = async () => {
    const success = await renewSession();
    if (success) {
      console.log('✅ Sessão renovada com sucesso');
    } else {
      console.error('❌ Falha ao renovar sessão');
    }
  };

  return (
    <AtualizacaoObrigatoria>
    <div className="min-h-screen w-full bg-background">
      {/* Aviso de sessão */}
      <SessionWarning
        isVisible={sessionWarning}
        onRenew={handleRenewSession}
        onDismiss={dismissSessionWarning}
      />

      {/* Navegação: menu lateral no computador, barra em baixo no telemóvel */}
      <EmployeeSidebar />
      <EmployeeBottomNav avisosPorLer={unreadCount} />

      <main className="w-full pb-24 lg:pb-0 lg:pl-64">
        {children}
      </main>
    </div>
    </AtualizacaoObrigatoria>
  );
};

export default EmployeeLayout;
