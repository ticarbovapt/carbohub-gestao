import { useState, useRef } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import {
  KanbanSquare, ClipboardList, TrendingUp, Target,
  Wind, ShoppingCart, ShoppingBag, MessagesSquare, MapPin,
  CalendarCheck, PackageCheck, BookOpen, Handshake,
} from "lucide-react";
import { ChatBadge, ChatProvider } from "@carbo/chat";
import { Sidebar, type ShellNavSection, StatusTarja, NovaVersao, usePaginaAtual } from "@carbo/shell";
import { supabase } from "@/integrations/supabase/client";
import { useMemo } from "react";
import { TopBar } from "@/components/TopBar";
import { BarraInferior } from "@/components/BarraInferior";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAccessPing } from "@/hooks/useAccessPing";
import { useLiveNotifications } from "@/hooks/useLiveNotifications";
import { useAuth } from "@/contexts/AuthContext";
import logoCarbo from "@/assets/logo-carbo.png";
import { HUB_URL } from "@/lib/sso";
import { useEcommerceNotifications } from "@/hooks/useEcommerceNotifications";

export function SalesShell() {
  // Venda online avisa em qualquer app que a pessoa esteja usando.
  useEcommerceNotifications();
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem("carbo:sidebar:collapsed") === "1"; } catch { return false; }
  });
  const toggleCollapsed = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem("carbo:sidebar:collapsed", n ? "1" : "0"); } catch {} return n; });
  useAccessPing("carbo_crm");
  useLiveNotifications();
  const { user, profile } = useAuth();
  const chatUser = useMemo(
    () => ({ id: user?.id ?? "", full_name: profile?.full_name ?? null, avatar_url: profile?.avatar_url ?? null }),
    [user?.id, profile?.full_name, profile?.avatar_url],
  );

  const navigate = useNavigate();

  // Navegação padronizada: topo = item principal + Carbo Chat; depois seções por domínio.
  // ⚠️ O caminho de cada item é o NOME dele em português, curto ("Funis" →
  // /funis, "Rastreio de venda" → /rastreio): quem lê a barra de endereço tem
  // de reconhecer a tela que está no menu. Renomeou um, renomeie o outro — e o
  // endereço antigo vira `IrPara` no App.tsx.
  const sections: ShellNavSection[] = [
    { items: [
        { to: "/chat", label: "Carbo Chat", icon: MessagesSquare, badge: <ChatBadge /> },
    ] },
    { label: "Comercial", items: [
        { to: "/funis", label: "Funis", icon: KanbanSquare },
        { to: "/vendas", label: "Vendas", icon: TrendingUp },
        { to: "/metas", label: "Metas de Vendedores", icon: Target },
        { to: "/pdvs", label: "Pontos de Venda", icon: MapPin },
        { to: "/rtm/agenda", label: "Agenda de visitas", icon: CalendarCheck },
    ] },
    // O que chega pelo assistente do CarboZé (o Zé): um item por caminho do chat
    // que termina no Sales.
    { label: "Assistente", items: [
        { to: "/assistente/parceiros", label: "Parceiros", icon: Handshake },
    ] },
    { label: "Pedidos", items: [
        // "meus pedidos" mentia para o gestor, que vê o quadro inteiro. O que a
        // tela é para os dois é rastreio — quem é dono de quê já aparece no card.
        { to: "/rastreio", label: "Rastreio de venda", icon: ShoppingBag },
        { to: "/meu-estoque", label: "Meu Estoque", icon: PackageCheck },
        { to: "/requisicoes", label: "Requisição de Compra", icon: ShoppingCart },
    ] },
    { label: "Descarbonização", icon: Wind, items: [
        { to: "/os", label: "Ordens de Serviço", icon: ClipboardList },
    ] },
    { label: "Ajuda", items: [
        { to: "/documentacao", label: "Documentação", icon: BookOpen },
    ] },
  ];

  // Mobile: abre a gaveta. Desktop: recolhe/expande a sidebar (rail).
  const handleMenu = () => {
    if (isMobile) setMobileOpen(true);
    else toggleCollapsed();
  };

  // Título da guia por tela e rolagem ao topo a cada troca de página.
  const mainRef = useRef<HTMLElement>(null);
  usePaginaAtual({ appName: "Carbo Sales", sections, mainRef });

  return (
    <ChatProvider supabase={supabase} currentUser={chatUser} navigate={navigate}
      loadCallEngine={() => import("@carbo/call").then((m) => m.loadCall())}>
    {/* `pt/pb` = áreas seguras do iPhone (relógio e barra de gestos) quando o app
        roda da tela inicial; no navegador e no computador valem zero. */}
    <div className="h-screen supports-[height:100dvh]:h-dvh overflow-hidden bg-background text-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <TopBar appName="Carbo Sales" appKey="crm" onMenu={handleMenu} />
      {/* ⚠️ ABAIXO do TopBar, em FLUXO — nunca `fixed`. O Layout é
          `h-screen flex flex-col`, entao ela ocupa a propria altura e o corpo
          encolhe sozinho. A primeira versao era sobreposta e cobria o cabecalho. */}
      <StatusTarja supabase={supabase} app="crm" statusUrl="https://carbohub.com.br/status" />
      <NovaVersao />

      <div className="flex flex-1 min-h-0">
        <Sidebar
          brand={{ appName: "Carbo Sales", logoSrc: logoCarbo, href: `${HUB_URL}/home` }}
          sections={sections}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />

        <main ref={mainRef} className="flex-1 min-w-0 flex flex-col overflow-y-auto [&>*]:w-full [&>*]:min-w-0">
          <Outlet />
        </main>
      </div>
      <BarraInferior onMais={() => setMobileOpen(true)} />
    </div>
    </ChatProvider>
  );
}
