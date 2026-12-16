import { useMemo, useState, useRef } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { MessagesSquare, BookOpen } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAccessPing } from "@/hooks/useAccessPing";
import { useFinanceRealtime } from "@/hooks/useFinanceRealtime";
import { FIN_NAV } from "@/lib/financasNav";
import { ChatProvider, ChatBadge } from "@carbo/chat";
import { Sidebar, type ShellNavSection, StatusTarja, NovaVersao, usePaginaAtual } from "@carbo/shell";
import logoCarbo from "@/assets/logo-carbo.png";
import { HUB_URL } from "@/lib/sso";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEcommerceNotifications } from "@/hooks/useEcommerceNotifications";

export function Layout() {
  // Venda online avisa em qualquer app que a pessoa esteja usando.
  useEcommerceNotifications();
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("carbo:sidebar:collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      const n = !c;
      try {
        localStorage.setItem("carbo:sidebar:collapsed", n ? "1" : "0");
      } catch {}
      return n;
    });
  useAccessPing("carbo_financas");
  useFinanceRealtime();
  const { user, profile, gestor } = useAuth();
  const chatUser = useMemo(
    () => ({ id: user?.id ?? "", full_name: profile?.full_name ?? null, avatar_url: (profile as { avatar_url?: string | null })?.avatar_url ?? null }),
    [user?.id, profile?.full_name, profile],
  );

  const navigate = useNavigate();

  // Navegação padronizada: topo = Início + Carbo Chat; depois seções por domínio.
  // Reusa os ícones/labels do FIN_NAV, referenciando por caminho (nada renomeado).
  const byPath = Object.fromEntries(FIN_NAV.map((i) => [i.path, i]));
  // `end` quando um caminho é prefixo de outro item do menu: sem ele,
  // "/pagar" ficaria aceso também em "/pagar/assinaturas".
  const item = (path: string, end = path === "/") => {
    const i = byPath[path];
    return { to: i.path, label: i.label, icon: i.icon, end };
  };
  const sections: ShellNavSection[] = [
    { items: [
        item("/"),
        { to: "/chat", label: "Carbo Chat", icon: MessagesSquare, badge: <ChatBadge /> },
    ] },
    // Contas e caixa saíram de dentro de "Compras" (antes "Financeiro &
    // Suprimentos", onze abas numa página só) e são itens do menu (21/10/2026).
    { label: "Contas", items: [
        item("/pagar", true), item("/pagar/assinaturas"), item("/receber"), item("/caixas-e-bancos"), item("/fluxo-caixa"), item("/reembolsos"),
        ...(gestor ? [item("/painel-financeiro")] : []),
    ] },
    { label: "Vendas", items: [item("/faturamento"), item("/nfs-do-mes"), item("/comissionamento"), item("/pedidos")] },
    { label: "Suprimentos", items: [item("/compras"), item("/suprimentos")] },
    { label: "Cadastros", items: [item("/fornecedores"), item("/formas-pagamento")] },
    // ⚠️ O MENU TEM DOIS LUGARES e esquecer este deixa a tela invisível sem erro
    // nenhum: o registro em `lib/financasNav.ts` (ícone e rótulo) E esta lista,
    // que é quem monta os grupos. Rota nova entra nos dois, na MESMA tarefa —
    // a `/integracoes/nfse` nasceu só no primeiro e não apareceu para ninguém.
    { label: "Configurações", items: [item("/funcionarios"), item("/integracoes/bling"), item("/integracoes/bling2"), item("/integracoes/nfse")] },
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
  usePaginaAtual({ appName: "Carbo Finanças", sections, mainRef });

  return (
    <ChatProvider supabase={supabase} currentUser={chatUser} navigate={navigate}
      loadCallEngine={() => import("@carbo/call").then((m) => m.loadCall())}>
    <div className="h-screen supports-[height:100dvh]:h-dvh overflow-hidden bg-background flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <TopBar appName="Carbo Finanças" appKey="financas" onMenu={handleMenu} />
      {/* ⚠️ ABAIXO do TopBar, em FLUXO — nunca `fixed`. O Layout é
          `h-screen flex flex-col`, entao ela ocupa a propria altura e o corpo
          encolhe sozinho. A primeira versao era sobreposta e cobria o cabecalho. */}
      <StatusTarja supabase={supabase} app="financas" statusUrl="https://carbohub.com.br/status" />
      <NovaVersao />

      <div className="flex flex-1 min-h-0">
        <Sidebar
          brand={{ appName: "Carbo Finanças", logoSrc: logoCarbo, href: `${HUB_URL}/home` }}
          sections={sections}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />

        {/* Padding padrão do conteúdo (única fonte) — evita encostar na borda. */}
        <main ref={mainRef} className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
    </ChatProvider>
  );
}
