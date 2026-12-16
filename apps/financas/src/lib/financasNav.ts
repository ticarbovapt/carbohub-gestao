import { LayoutDashboard, Wallet, Package, ClipboardList, Link2, Receipt, Percent, Users, FileSpreadsheet, ShoppingCart, CreditCard, HandCoins, Landmark, RefreshCw, Building2, BarChart3, Banknote, FileText, type LucideIcon } from "lucide-react";

export interface FinNavItem { path: string; label: string; icon: LucideIcon; }

// Navegação do Carbo Finanças — telas portadas 1:1 do Carbo Controle.
export const FIN_NAV: FinNavItem[] = [
  { path: "/", label: "Início", icon: LayoutDashboard },
  { path: "/compras", label: "Compras", icon: ShoppingCart },
  { path: "/pagar", label: "Contas a pagar", icon: CreditCard },
  { path: "/pagar/assinaturas", label: "Assinaturas", icon: RefreshCw },
  { path: "/receber", label: "Contas a receber", icon: HandCoins },
  { path: "/fluxo-caixa", label: "Fluxo de caixa", icon: Landmark },
  { path: "/caixas-e-bancos", label: "Caixas e Bancos", icon: Landmark },
  { path: "/reembolsos", label: "Reembolsos", icon: Banknote },
  { path: "/painel-financeiro", label: "Painel financeiro", icon: BarChart3 },
  { path: "/fornecedores", label: "Fornecedores", icon: Building2 },
  { path: "/formas-pagamento", label: "Formas de pagamento", icon: Wallet },
  { path: "/suprimentos", label: "Suprimentos", icon: Package },
  { path: "/pedidos", label: "Pedidos de Venda", icon: ClipboardList },
  { path: "/faturamento", label: "Faturamento", icon: Receipt },
  { path: "/nfs-do-mes", label: "NFs do mês", icon: FileText },
  { path: "/comissionamento", label: "Comissionamento", icon: Percent },
  { path: "/funcionarios", label: "Funcionários", icon: Users },
  { path: "/integracoes/bling", label: "Integração Bling", icon: Link2 },
  { path: "/integracoes/bling2", label: "Integração Bling 2", icon: Link2 },
  { path: "/integracoes/nfse", label: "NFS-e Nacional", icon: FileSpreadsheet },
];
