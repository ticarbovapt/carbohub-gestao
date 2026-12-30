import { useMemo, useState, useRef } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { MessagesSquare, LayoutDashboard, MessageCircle, PackageSearch, PackageX, Send, BookOpen, Gauge, BarChart3, GitBranch, ListTodo, ClipboardCheck, Store, ShoppingBag, Handshake, MapPin, ArrowUpCircle, type LucideIcon, Bot, Headset } from "lucide-react";
import { TopBar } from "@/components/TopBar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAccessPing } from "@/hooks/useAccessPing";
import { useLiveNotifications } from "@/hooks/useLiveNotifications";
import { ChatProvider, ChatBadge } from "@carbo/chat";
import { Sidebar, type ShellNavSection, StatusTarja, NovaVersao, usePaginaAtual } from "@carbo/shell";
import logoCarbo from "@/assets/logo-carbo.png";
import { HUB_URL } from "@/lib/sso";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useEcommerceNotifications } from "@/hooks/useEcommerceNotifications";
import { usePresenca } from "@/hooks/usePresenca";
import { useNumerosDaCaixa } from "@/hooks/useConversas";
import { useNaoLidasPorNumero } from "@/hooks/usePendentesPorNumero";
import { useCanaisPendentes } from "@/hooks/useCanaisPendentes";

/** O ícone do número é a bolinha da cor do CADASTRO (`carbo_wa_numeros.cor`). */
function pontoDaCor(cor: string | null): LucideIcon {
  const Ponto = ({ className }: { className?: string }) => (
    <span className={`${className ?? ""} inline-flex items-center justify-center`}>
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cor ?? "#64748B" }} />
    </span>
  );
  return Ponto as unknown as LucideIcon;
}

/** Quantas conversas do número estão sem resposta. Zero não mostra nada. */
function BolinhaPendentes({ n, o = "sem resposta" }: { n: number | undefined; o?: string }) {
  if (!n) return null;
  return (
    <span title={`${n} ${o}`}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500
                     px-1.5 text-[10px] font-semibold leading-none text-white tabular-nums">
      {n > 999 ? "999+" : n}
    </span>
  );
}

export function Layout() {
  // Venda online avisa em qualquer app que a pessoa esteja usando.
  useEcommerceNotifications();
  const isMobile = useIsMobile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => { try { return localStorage.getItem("carbo:sidebar:collapsed") === "1"; } catch { return false; } });
  const toggleCollapsed = () => setCollapsed((c) => { const n = !c; try { localStorage.setItem("carbo:sidebar:collapsed", n ? "1" : "0"); } catch {} return n; });
  useAccessPing("carbo_atendimento");
  useLiveNotifications();
  const { user, profile } = useAuth();
  // Presença da equipe da célula (tempo online no Admin). Só registra quem é da equipe.
  usePresenca(user?.id);
  const chatUser = useMemo(
    () => ({ id: user?.id ?? "", full_name: profile?.full_name ?? null, avatar_url: (profile as { avatar_url?: string | null })?.avatar_url ?? null }),
    [user?.id, profile?.full_name, profile],
  );

  const navigate = useNavigate();

  /* ── Os NÚMEROS de WhatsApp como telas, cada um com a bolinha de "sem
     resposta" (27/11/2026). A caixa já era uma por número (`?numero=`); o que
     muda é o lugar do seletor — e a contagem fica à vista de qualquer página.
     ⚠️ A lista sai do CADASTRO: número novo aparece com um INSERT. Sem número
     (ainda carregando ou sem acesso) o item "Conversas" continua sozinho. */
  // Só as caixas de quem está logado: o número dos avisos é só de gestor.
  const { data: numeros } = useNumerosDaCaixa();
  // ⚠️ A bolinha de cada número conta as NÃO LIDAS (21/12/2026), não as abertas.
  const { data: naoLidas } = useNaoLidasPorNumero();
  const { data: canais } = useCanaisPendentes();
  const subConversas = useMemo(() => {
    const lista = numeros ?? [];
    const primeiro = lista[0]?.phone_number_id ?? null;
    return lista.map((n) => ({
      to: `/conversas?numero=${n.phone_number_id}`,
      label: n.rotulo,
      icon: pontoDaCor(n.cor),
      badge: <BolinhaPendentes n={naoLidas?.[n.phone_number_id]} o={naoLidas?.[n.phone_number_id] === 1 ? "não lida" : "não lidas"} />,
      // Sem `?numero=` a caixa mostra o PRIMEIRO do cadastro — e ele é que acende.
      ativo: (p: string, q: URLSearchParams) =>
        p === "/conversas" && (q.get("numero") ?? primeiro) === n.phone_number_id,
    }));
  }, [numeros, naoLidas]);

  // Mobile: abre a gaveta. Desktop: recolhe/expande a sidebar (rail).
  const handleMenu = () => {
    if (isMobile) setMobileOpen(true);
    else toggleCollapsed();
  };

  // Navegação padronizada: topo = item principal + Carbo Chat; depois seções por
  // domínio. As telas de atendimento entram aqui quando existirem — o app nasce
  // com a casca, sem inventar tela vazia.
  //
  // ⚠️ "Vender" e "Bugs e sugestões" NÃO entram aqui. Os dois já têm um botão
  // próprio no TopBar — o "+" abre o Vender, a baratinha abre os bugs — e são os
  // MESMOS botões em todos os apps do hub. Repetir na sidebar cria dois caminhos
  // para a mesma ação: quem aprende por um lugar não reconhece o outro, e o dia
  // em que um deles mudar de comportamento a divergência não dá erro nenhum.
  // As ROTAS continuam existindo (`/vender`, `/chamados`) — o que sai é o atalho
  // duplicado.
  const sections: ShellNavSection[] = [
    { items: [
        { to: "/", label: "Visão geral", icon: LayoutDashboard, end: true },
        { to: "/chat", label: "Carbo Chat", icon: MessagesSquare, badge: <ChatBadge /> },
    ] },
    // Os CANAIS de atendimento (decisão do dono do processo, 01/12/2026): cada
    // um com a bolinha do que espera resposta. A GESTÃO dos escalados mora no
    // Admin; aqui cada um vê os SEUS e o retorno do gestor (20261270).
    { label: "Atendimento", items: [
        { to: "/minha-fila", label: "Minha fila", icon: ListTodo },
        // A tela de Conversas do WhatsApp, portada do admin/ops em 28/08/2026.
        // ⚠️ Ela e o UNICO lugar onde essas mensagens existem: o numero da Cloud
        // API nao aparece na Caixa de Entrada do Meta Business Suite e a API nao
        // tem endpoint de historico. O que o webhook nao gravar so existe no
        // celular do cliente.
        { to: "/conversas", label: "Conversas", icon: MessageCircle,
          // Um número só: a bolinha vai no próprio item, sem subitem repetido.
          badge: subConversas.length === 1 ? subConversas[0].badge : undefined,
          sub: subConversas.length > 1 ? subConversas : undefined },
        { to: "/mercado-livre", label: "Mercado Livre", icon: Store, badge: <BolinhaPendentes n={canais?.mercado_livre} /> },
        { to: "/shopee", label: "Shopee", icon: ShoppingBag, badge: <BolinhaPendentes n={canais?.shopee} /> },
        { to: "/escalados", label: "Meus escalados", icon: ArrowUpCircle },
        // As conversas do chat de carbovapt.com (20261311/20261312): quem deixou o
        // contato e em que ponto parou.
        { to: "/assistente-do-site", label: "Assistente do site", icon: Bot },
        // Quem pediu o SAC ao Zé, o assistente do CarboZé (20261330).
        { to: "/assistente-carboze", label: "Assistente CarboZé", icon: Headset },
    ] },
    { label: "Pedidos e pós-venda", items: [
        { to: "/ecommerce/esteira", label: "Esteira do On-line", icon: PackageSearch },
        { to: "/pos-venda", label: "Pós-venda", icon: PackageX, end: true },
        { to: "/pos-venda/fluxos", label: "Fluxos do pós-venda", icon: GitBranch },
        { to: "/ecommerce/mensagens", label: "Mensagens ao Cliente", icon: Send },
        // Cópia IDÊNTICA da tela do Sales (pedido do Atendimento, 08/12/2026).
        { to: "/pdvs", label: "Pontos de Venda", icon: MapPin },
    ] },
    // Para todo mundo que tem o app (decisão do dono do processo, 16/11/2026). Só ALTERAR
    // horário e metas continua do gestor — dentro da tela e no banco.
    { label: "Acompanhamento", items: [
        { to: "/painel", label: "Painel do atendimento", icon: Gauge },
        { to: "/pos-venda/acompanhamento", label: "Painel do pós-venda", icon: BarChart3 },
        { to: "/monitoria", label: "Minhas monitorias", icon: ClipboardCheck },
        { to: "/feedbacks", label: "Meus 1:1", icon: Handshake },
    ] },
    { label: "Ajuda", items: [
        { to: "/documentacao", label: "Documentação", icon: BookOpen },
    ] },
  ];

  // Título da guia por tela e rolagem ao topo a cada troca de página.
  const mainRef = useRef<HTMLElement>(null);
  usePaginaAtual({ appName: "Carbo Atendimento", sections, mainRef });

  return (
    <ChatProvider supabase={supabase} currentUser={chatUser} navigate={navigate}
      loadCallEngine={() => import("@carbo/call").then((m) => m.loadCall())}>
    <div className="h-screen supports-[height:100dvh]:h-dvh overflow-hidden bg-background flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <TopBar appName="Carbo Atendimento" appKey="atendimento" onMenu={handleMenu} />
      {/* ⚠️ ABAIXO do TopBar, em FLUXO — nunca `fixed`. O Layout é
          `h-screen flex flex-col`, entao ela ocupa a propria altura e o corpo
          encolhe sozinho. A primeira versao era sobreposta e cobria o cabecalho. */}
      <StatusTarja supabase={supabase} app="atendimento" statusUrl="https://carbohub.com.br/status" />
      <NovaVersao />

      <div className="flex flex-1 min-h-0">
        <Sidebar
          brand={{ appName: "Carbo Atendimento", logoSrc: logoCarbo, href: `${HUB_URL}/home` }}
          sections={sections}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          mobileOpen={mobileOpen}
          onMobileOpenChange={setMobileOpen}
        />

        {/* ⚠️ `min-h-0` não é enfeite: num flex column a altura mínima de um
            filho é a do CONTEÚDO, então sem ele o `main` cresce junto com a
            página e o `overflow-y-auto` nunca chega a valer. É também o que
            dá a este `main` uma altura DEFINIDA — sem ela, tela que quer
            ocupar "o que sobrou" (o /conversas) volta a precisar de uma conta
            sobre a altura do cabeçalho, e toda conta dessas erra no dia em que
            a tarja de status aparece. */}
        <main ref={mainRef} className="flex-1 min-h-0 min-w-0 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
    </ChatProvider>
  );
}
