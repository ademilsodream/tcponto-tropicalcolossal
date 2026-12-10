import {
  BarChart3,
  Building2,
  Clock,
  CreditCard,
  DollarSign,
  Edit,
  FileText,
  Inbox,
  Folder,
  Palmtree,
  ShoppingCart,
  User,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

/** Ecrãs do TCPonto (as rotas são as mesmas de sempre). */
export type GrupoNav = 'ponto' | 'pedidos' | 'mais' | 'empresa';

export interface ItemNav {
  path: string;
  label: string;
  icon: LucideIcon;
  grupo: GrupoNav;
  /** Descrição curta mostrada nos painéis do telemóvel. */
  descricao?: string;
  /** Só para funcionários contratados (mesma regra do menu antigo). */
  soContratado?: boolean;
  /** Só para administradores (menu Empresa). */
  soAdmin?: boolean;
}

export const ITENS_NAV: ItemNav[] = [
  { path: '/', label: 'Registo de ponto', icon: Clock, grupo: 'ponto' },
  { path: '/monthly-summary', label: 'Resumo mensal', icon: BarChart3, grupo: 'ponto' },
  { path: '/detailed-report', label: 'Espelho de ponto', icon: FileText, grupo: 'ponto' },
  { path: '/pedidos', label: 'Os meus pedidos', icon: Inbox, grupo: 'pedidos', descricao: 'Estado de cada pedido' },
  { path: '/adjust-previous-days', label: 'Ajustar registos', icon: Edit, grupo: 'pedidos', descricao: 'Esqueci uma marcação' },
  { path: '/vacation-request', label: 'Férias', icon: Palmtree, grupo: 'pedidos', descricao: 'Pedir dias de férias', soContratado: true },
  { path: '/salary-advance', label: 'Vale salarial', icon: DollarSign, grupo: 'pedidos', descricao: 'Pedir um adiantamento' },
  { path: '/purchases', label: 'Compras', icon: ShoppingCart, grupo: 'pedidos', descricao: 'Material para a obra' },
  { path: '/documents', label: 'Documentos', icon: Folder, grupo: 'mais', descricao: 'Recibos e contratos' },
  { path: '/tools', label: 'Ferramentas', icon: Wrench, grupo: 'mais', descricao: 'Ferramentas em meu nome' },
  { path: '/business-card', label: 'Cartão Business', icon: CreditCard, grupo: 'mais', descricao: 'Saldo e despesas' },
  { path: '/profile', label: 'Meu perfil', icon: User, grupo: 'mais', descricao: 'Dados pessoais' },
  { path: '/empresa', label: 'Funcionários', icon: Building2, grupo: 'empresa', descricao: 'Ponto, localizações e valores', soAdmin: true },
];

export const TITULO_GRUPO: Record<GrupoNav, string> = { ponto: 'Ponto', pedidos: 'Pedidos', mais: 'Mais', empresa: 'Empresa' };

/** Itens que este funcionário pode ver. */
export function itensVisiveis(profile: { contratado?: boolean | null } | null | undefined, isAdmin = false): ItemNav[] {
  return ITENS_NAV.filter((i) => (!i.soContratado || profile?.contratado === true) && (!i.soAdmin || isAdmin));
}

/** O item está ativo nesta rota (o menu Empresa inclui o detalhe de cada funcionário). */
export const rotaAtiva = (item: ItemNav, pathname: string) =>
  item.path === '/empresa' ? pathname === '/empresa' || pathname.startsWith('/empresa/') : pathname === item.path;

export function grupoDaRota(pathname: string): GrupoNav {
  if (pathname.startsWith('/empresa')) return 'mais';
  return ITENS_NAV.find((i) => i.path === pathname)?.grupo ?? 'ponto';
}
