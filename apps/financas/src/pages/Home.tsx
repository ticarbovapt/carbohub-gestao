import { Link } from "react-router-dom";
import { Wallet, ShoppingCart, Package, ClipboardList, BarChart3, Link2, ArrowRight, Percent, Users, HandCoins, Landmark, AlertTriangle, Clock, TrendingUp, CreditCard } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { useFinAging } from "@/hooks/useFinanceDashboard";
import { useFinReceivablesAging, useFinCashflow } from "@/hooks/useReceivables";
import { usePurchaseRequests } from "@/hooks/usePurchasing";
import { ErroDeLeitura } from "@carbo/shell";

const brl = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact" }).format(v || 0);
const sumVencido = (rows: { bucket: string; total: number }[]) => rows.filter((a) => a.bucket.startsWith("vencido")).reduce((s, a) => s + Number(a.total), 0);
const sum30 = (rows: { bucket: string; total: number }[]) => rows.filter((a) => ["vence_hoje", "a_vencer_7", "a_vencer_30"].includes(a.bucket)).reduce((s, a) => s + Number(a.total), 0);

// Atalhos para as áreas — os mesmos endereços do menu lateral.
const ATALHOS = [
  { to: "/compras/requisicoes", label: "Compras", icon: ShoppingCart, color: "text-carbo-blue" },
  { to: "/pagar", label: "Contas a pagar", icon: CreditCard, color: "text-warning" },
  { to: "/receber", label: "Contas a receber", icon: HandCoins, color: "text-carbo-green" },
  { to: "/fluxo-caixa", label: "Fluxo de caixa", icon: Landmark, color: "text-carbo-blue" },
  { to: "/suprimentos", label: "Suprimentos", icon: Package, color: "text-carbo-green" },
  { to: "/pedidos", label: "Pedidos de Venda", icon: ClipboardList, color: "text-primary" },
  { to: "/comissionamento", label: "Comissionamento", icon: Percent, color: "text-carbo-green" },
  { to: "/funcionarios", label: "Funcionários", icon: Users, color: "text-warning" },
  { to: "/painel-financeiro", label: "Painel financeiro", icon: BarChart3, color: "text-carbo-blue", gestor: true },
  { to: "/integracoes/bling", label: "Integração Bling", icon: Link2, color: "text-success" },
  { to: "/integracoes/bling2", label: "Integração Bling 2", icon: Link2, color: "text-sky-500" },
];

function Kpi({ to, icon: Icon, label, value, tone = "", sub, erro, tentar }: { to: string; icon: any; label: string; value: string; tone?: string; sub?: string; erro?: unknown; tentar?: () => unknown }) {
  return (
    <Link to={to}>
      <CarboCard variant="kpi" padding="sm" className="cursor-pointer hover:-translate-y-px transition-transform">
        <CarboCardContent>
          <div className="flex items-center gap-2 mb-1"><Icon className={`h-4 w-4 ${tone || "text-muted-foreground"}`} /><span className="text-xs text-muted-foreground">{label}</span></div>
          {erro ? (
            <>
              <p className="text-xl font-bold kpi-number">—</p>
              <span onClick={(e) => e.preventDefault()}><ErroDeLeitura compacto erro={erro} tentar={tentar} o="o valor" /></span>
            </>
          ) : (
            <>
              <p className={`text-xl font-bold kpi-number ${tone}`}>{value}</p>
              {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
            </>
          )}
        </CarboCardContent>
      </CarboCard>
    </Link>
  );
}

export default function Home() {
  const { profile, gestor } = useAuth();
  const nome = profile?.full_name?.split(" ")[0] ?? "";

  const payAgingQ = useFinAging("all");
  const recAgingQ = useFinReceivablesAging("all");
  const cashflowQ = useFinCashflow("all", 8);
  const rcPendQ = usePurchaseRequests({ status: "aguardando_aprovacao" });
  const payAging = payAgingQ.data ?? [];
  const recAging = recAgingQ.data ?? [];
  const cashflow = cashflowQ.data ?? [];
  const rcPend = rcPendQ.data ?? [];

  const pagarVencido = sumVencido(payAging);
  const pagar30 = sum30(payAging);
  const receberVencido = sumVencido(recAging);
  const saldo8 = cashflow.reduce((s, c) => s + (Number(c.entrada) - Number(c.saida)), 0);

  return (
    <div>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-xl bg-carbo-green/10 flex items-center justify-center">
            <Wallet className="h-6 w-6 text-carbo-green" />
          </div>
          <h1 className="text-2xl font-bold">Carbo Finanças{nome ? `, olá ${nome}` : ""}</h1>
        </div>

        {/* Painel executivo */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          <Kpi to="/pagar?status=vencido" icon={AlertTriangle} label="A pagar vencido" value={brl(pagarVencido)} tone={pagarVencido > 0 ? "text-destructive" : ""} erro={payAgingQ.error} tentar={payAgingQ.refetch} />
          <Kpi to="/pagar" icon={Clock} label="A pagar (30 dias)" value={brl(pagar30)} erro={payAgingQ.error} tentar={payAgingQ.refetch} />
          <Kpi to="/receber?status=atrasado" icon={HandCoins} label="A receber vencido" value={brl(receberVencido)} tone={receberVencido > 0 ? "text-destructive" : ""} erro={recAgingQ.error} tentar={recAgingQ.refetch} />
          <Kpi to="/fluxo-caixa" icon={TrendingUp} label="Previsto (8 sem.)" sub="sem saldo em banco" value={brl(saldo8)} tone={saldo8 < 0 ? "text-destructive" : "text-success"} erro={cashflowQ.error} tentar={cashflowQ.refetch} />
          <Kpi to="/compras/requisicoes" icon={ClipboardList} label="RCs a aprovar" value={String(rcPend.length)} tone={rcPend.length > 0 ? "text-warning" : ""} erro={rcPendQ.error} tentar={rcPendQ.refetch} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ATALHOS.filter((a) => !a.gestor || gestor).map((a) => (
            <Link key={a.to} to={a.to}>
              <CarboCard className="hover:shadow-md transition-shadow cursor-pointer">
                <CarboCardContent className="p-4">
                  <a.icon className={`h-7 w-7 ${a.color} mb-2`} />
                  <p className="font-semibold mb-2">{a.label}</p>
                  <span className="text-xs font-semibold text-primary inline-flex items-center gap-1">Abrir <ArrowRight className="h-3.5 w-3.5" /></span>
                </CarboCardContent>
              </CarboCard>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
