import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AtSign, Eye, Bell, Bug, Check, CheckCheck, Clock, ListTodo, MessageCircle, Trash2, WifiOff, ShoppingCart, TrendingUp, FileText, Package, CalendarClock, UserPlus, GraduationCap, Banknote, Undo2 } from "lucide-react";
import { ShieldAlert, Timer, ClipboardCheck, Hand, Star, Newspaper, Handshake } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useNotifications, Notification } from "@/hooks/useNotifications";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { abrirFilaDoAcademy, abrirCursoDoAcademy } from "@carbo/shell";

const TYPE_CONFIG: Record<string, { Icon: React.ElementType; label: string; color: string; bg: string }> = {
  mention:                { Icon: AtSign,        label: "Menção",         color: "text-primary",     bg: "bg-primary/10" },
  action_assigned:        { Icon: ListTodo,      label: "Ação atribuída", color: "text-amber-600",   bg: "bg-amber-500/10" },
  action_completed:       { Icon: Check,         label: "Ação concluída", color: "text-emerald-600", bg: "bg-emerald-500/10" },
  message:                { Icon: MessageCircle, label: "Mensagem",       color: "text-blue-500",    bg: "bg-blue-500/10" },
  bug_report:             { Icon: Bug,           label: "Bug reportado",  color: "text-destructive", bg: "bg-destructive/10" },
  bug_resolved:           { Icon: CheckCheck,    label: "Bug corrigido",  color: "text-emerald-600", bg: "bg-emerald-500/10" },
  ecommerce_disconnected: { Icon: WifiOff,       label: "E-commerce caído", color: "text-destructive", bg: "bg-destructive/10" },
  ecommerce_sale:         { Icon: ShoppingCart,  label: "Nova venda",     color: "text-emerald-600", bg: "bg-emerald-500/10" },
  mkt_mencao:             { Icon: AtSign,        label: "Menção",         color: "text-violet-500",  bg: "bg-violet-500/10" },
  mkt_seguindo:           { Icon: Eye,           label: "Seguindo",       color: "text-sky-500",     bg: "bg-sky-500/10" },
  mkt_prazo:              { Icon: CalendarClock, label: "Prazo",          color: "text-amber-600",   bg: "bg-amber-500/10" },
  mkt_quadro:             { Icon: UserPlus,      label: "Quadro",         color: "text-emerald-600", bg: "bg-emerald-500/10" },
  academy_acesso:         { Icon: GraduationCap, label: "Carbo Academy",  color: "text-fuchsia-500", bg: "bg-fuchsia-500/10" },
  academy_liberado:       { Icon: GraduationCap, label: "Curso liberado", color: "text-emerald-600", bg: "bg-emerald-500/10" },
  posvenda_reembolso:     { Icon: Banknote,      label: "Reembolso a pagar", color: "text-amber-600", bg: "bg-amber-500/10" },
  posvenda_reembolso_pago: { Icon: Banknote,     label: "Reembolso pago", color: "text-emerald-600", bg: "bg-emerald-500/10" },
  atend_escalado:         { Icon: TrendingUp,    label: "Escalado para você", color: "text-violet-600", bg: "bg-violet-500/10" },
  atend_escalado_resolvido: { Icon: Check,       label: "Escalado resolvido", color: "text-emerald-600", bg: "bg-emerald-500/10" },
  atend_alerta_risco:     { Icon: ShieldAlert,   label: "Risco no atendimento", color: "text-red-600", bg: "bg-red-500/10" },
  atend_alerta_espera:    { Icon: Timer,         label: "Clientes esperando", color: "text-amber-600", bg: "bg-amber-500/10" },
  atend_monitoria:        { Icon: ClipboardCheck, label: "Monitoria", color: "text-sky-600", bg: "bg-sky-500/10" },
  atend_monit_contestada: { Icon: Hand,          label: "Monitoria contestada", color: "text-amber-600", bg: "bg-amber-500/10" },
  atend_csat_nota_baixa:  { Icon: Star,          label: "Nota baixa no CSAT", color: "text-rose-600", bg: "bg-rose-500/10" },
  atend_resumo_semanal:   { Icon: Newspaper,     label: "Resumo da semana",   color: "text-sky-600", bg: "bg-sky-500/10" },
  atend_feedback:         { Icon: Handshake,     label: "Feedback 1:1",       color: "text-sky-600", bg: "bg-sky-500/10" },
  atend_feedback_ciente:  { Icon: Handshake,     label: "Ciência do 1:1",     color: "text-emerald-600", bg: "bg-emerald-500/10" },
  atend_monit_contestacao_respondida: { Icon: ClipboardCheck, label: "Contestação respondida", color: "text-sky-600", bg: "bg-sky-500/10" },
  posvenda_reembolso_devolvido: { Icon: Undo2,   label: "Reembolso devolvido", color: "text-destructive", bg: "bg-destructive/10" },
  finance_rc_pendente:    { Icon: FileText,      label: "Requisição",     color: "text-amber-600",   bg: "bg-amber-500/10" },
  finance_oc_nova:        { Icon: Package,       label: "Ordem de compra", color: "text-blue-500",   bg: "bg-blue-500/10" },
};

const UPSELL_CONFIG = { Icon: TrendingUp, label: "Upsell", color: "text-violet-500", bg: "bg-violet-500/10" };

function NotificationItem({
  notification, onRead, onDelete, onOpen,
}: { notification: Notification; onRead: (id: string) => void; onDelete: (id: string) => void; onOpen: (n: Notification) => void }) {
  // Upsell é `ecommerce_sale` (toca como venda), mas o selo diz o que ele é: o
  // gatilho marca no TÍTULO (20261086). Sem isso ele parecia uma segunda venda.
  const ehUpsell = notification.type === "ecommerce_sale" && (notification.title ?? "").includes("Upsell");
  const cfg = ehUpsell ? UPSELL_CONFIG : (TYPE_CONFIG[notification.type] || TYPE_CONFIG.message);
  const isUnread = !notification.is_read;

  return (
    <div
      onClick={() => { if (isUnread) onRead(notification.id); onOpen(notification); }}
      className={cn(
        "group relative flex gap-3 px-4 py-3 hover:bg-accent/40 cursor-pointer transition-colors border-b last:border-0",
        isUnread && "bg-primary/[0.04]"
      )}
    >
      {isUnread && <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary rounded-r-full" />}
      <div className={cn("flex-shrink-0 h-8 w-8 rounded-lg flex items-center justify-center mt-0.5", cfg.bg, cfg.color)}>
        <cfg.Icon className="h-4 w-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className={cn("text-sm truncate", isUnread ? "font-semibold" : "font-medium")}>{notification.title}</span>
          {isUnread && <span className="h-2 w-2 rounded-full bg-primary flex-shrink-0" />}
        </div>
        {notification.body && (
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{notification.body}</p>
        )}
        <div className="flex items-center gap-2 mt-1">
          <span className={cn("text-[10px] font-medium px-1.5 py-0.5 rounded-full", cfg.bg, cfg.color)}>{cfg.label}</span>
          <span className="text-[10px] text-muted-foreground">
            {formatDistanceToNow(new Date(notification.created_at), { addSuffix: true, locale: ptBR })}
          </span>
        </div>
      </div>
      <Button
        variant="ghost" size="icon" aria-label="Apagar notificação"
        className="h-7 w-7 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive/10 hover:text-destructive mt-0.5"
        onClick={(e) => { e.stopPropagation(); onDelete(notification.id); }}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

// O fim da página NÃO é o fim das notificações: sem este botão, a 51ª e as
// mais antigas ficavam inalcançáveis (22/10/2026).
function CarregarMais({ onClick, carregando }: { onClick: () => void; carregando: boolean }) {
  return (
    <div className="p-2 flex justify-center">
      <Button variant="ghost" size="sm" className="text-xs h-7 text-muted-foreground hover:text-foreground" onClick={onClick} disabled={carregando}>
        {carregando ? "Carregando…" : "Carregar mais antigas"}
      </Button>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
      <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center mb-3">
        <Bell className="h-6 w-6 opacity-40" />
      </div>
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  // Clique numa notificação de chat → abre a conversa certa (?c=).
  const handleOpen = (n: Notification) => {
    // Menção e prazo dos Quadros do Marketing → o cartão, no app do Marketing.
    // `/cartao/:id` descobre o quadro; fora do mkt, vai pelo subdomínio (o SSO
    // leva a sessão junto).
    // Adicionado a um quadro → o QUADRO, no app do Marketing.
    // Pedido de acesso ao Carbo Academy → a fila do TI (lá também se decide).
    if (n.reference_type === "academy_acesso") {
      setOpen(false);
      abrirFilaDoAcademy(navigate);
      return;
    }
    // Acesso liberado (o aviso de quem pediu) → o curso, no Academy.
    if (n.reference_type === "academy_curso" && n.reference_id) {
      setOpen(false);
      abrirCursoDoAcademy(n.reference_id);
      return;
    }
    // Reembolso de pós-venda (20261175): a fila do Financeiro, ou o pedido no Atendimento.
    if (n.reference_type === "posvenda_reembolso" && n.reference_id) {
      setOpen(false);
      const caminho = `/reembolsos?reembolso=${encodeURIComponent(n.reference_id)}`;
      if (window.location.hostname.startsWith("finance.")) navigate(caminho);
      else window.location.href = `https://finance.carbohub.com.br${caminho}`;
      return;
    }
    // Escalado para o gestor (20261225): o aviso ao GESTOR abre Admin →
    // Atendimento → Escalados; o "resolvido" (a quem escalou) abre o próprio
    // atendimento, pelo `/escalados` do Atendimento (01/12/2026).
    // Alertas do gestor (20261236): abrem Admin → Atendimento → Ao vivo, com o
    // item em destaque (`?item=whatsapp:<número>:<cliente>`; o resumo, a fila).
    // Monitoria (20261240): a contestação vai à gestão no Admin; o resto, ao
    // atendente em Atendimento → Minhas monitorias. Os dois abrem a monitoria.
    if (n.reference_type === "atend_monitoria" && n.reference_id) {
      setOpen(false);
      const id = encodeURIComponent(n.reference_id);
      const [host, caminho] = n.type === "atend_monit_contestada"
        ? ["admin.", `/atendimento/monitoria?item=${id}`]
        : ["atendimento.", `/monitoria?item=${id}`];
      if (window.location.hostname.startsWith(host)) navigate(caminho);
      else window.location.href = `https://${host}carbohub.com.br${caminho}`;
      return;
    }
    // Feedback 1:1 (20261246): o registro abre Atendimento → Meus 1:1; a ciência
    // (ao gestor) abre o histórico da pessoa no Admin.
    if (n.reference_type === "atend_feedback" && n.reference_id) {
      setOpen(false);
      const id = encodeURIComponent(n.reference_id);
      const [host, caminho] = n.type === "atend_feedback_ciente"
        ? ["admin.", `/atendimento/feedbacks?item=${id}`]
        : ["atendimento.", `/feedbacks?item=${id}`];
      if (window.location.hostname.startsWith(host)) navigate(caminho);
      else window.location.href = `https://${host}carbohub.com.br${caminho}`;
      return;
    }
    // Resumo semanal da célula (20261245): Admin → Painel da célula, naquela semana.
    if (n.reference_type === "atend_resumo" && n.reference_id) {
      setOpen(false);
      const caminho = `/atendimento/painel?semana=${encodeURIComponent(n.reference_id)}`;
      if (window.location.hostname.startsWith("admin.")) navigate(caminho);
      else window.location.href = `https://admin.carbohub.com.br${caminho}`;
      return;
    }
    // Nota baixa no CSAT (20261243): Admin → Atendimento → CSAT, a nota aberta.
    if (n.reference_type === "atend_csat" && n.reference_id) {
      setOpen(false);
      const caminho = `/atendimento/csat?ver=notas&nota=${encodeURIComponent(n.reference_id)}`;
      if (window.location.hostname.startsWith("admin.")) navigate(caminho);
      else window.location.href = `https://admin.carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "atend_ao_vivo") {
      setOpen(false);
      const caminho = n.reference_id && n.reference_id !== "espera"
        ? `/atendimento/ao-vivo?item=${encodeURIComponent(n.reference_id)}`
        : "/atendimento/ao-vivo";
      if (window.location.hostname.startsWith("admin.")) navigate(caminho);
      else window.location.href = `https://admin.carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "atend_escalado" && n.reference_id) {
      setOpen(false);
      const id = encodeURIComponent(n.reference_id);
      const [host, caminho] = n.type === "atend_escalado_resolvido"
        ? ["atendimento.", `/escalados?escalado=${id}`]
        : ["admin.", `/atendimento/escalados?escalado=${id}`];
      if (window.location.hostname.startsWith(host)) navigate(caminho);
      else window.location.href = `https://${host}carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "posvenda_pedido" && n.reference_id) {
      setOpen(false);
      const caminho = `/pos-venda?pedido=${encodeURIComponent(n.reference_id)}`;
      if (window.location.hostname.startsWith("atendimento.")) navigate(caminho);
      else window.location.href = `https://atendimento.carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "mkt_board" && n.reference_id) {
      setOpen(false);
      const caminho = `/quadros/${n.reference_id}`;
      if (window.location.hostname.startsWith("mkt.")) navigate(caminho);
      else window.location.href = `https://mkt.carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "mkt_card" && n.reference_id) {
      setOpen(false);
      const caminho = `/cartao/${n.reference_id}`;
      if (window.location.hostname.startsWith("mkt.")) navigate(caminho);
      else window.location.href = `https://mkt.carbohub.com.br${caminho}`;
      return;
    }
    if (n.reference_type === "chat" && n.reference_id) {
      setOpen(false);
      navigate(`/chat?c=${n.reference_id}`);
      // Se já estiver no /chat, avisa o ChatApp montado pra trocar sem reload.
      try { window.dispatchEvent(new CustomEvent("carbo-chat:open", { detail: { channelId: n.reference_id } })); } catch { /* noop */ }
    }
  };
  const {
    notifications, unreadNotifications, unreadCount, totalCount,
    hasMore, loadMore, hasMoreUnread, loadMoreUnread, isLoadingMore,
    markAsRead, markAllAsRead, deleteNotification,
  } = useNotifications();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="relative h-9 w-9 flex items-center justify-center rounded-md hover:bg-muted transition-colors" title="Notificações">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground flex items-center justify-center leading-none">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="w-[min(360px,calc(100vw-1rem))] p-0">
        <div className="flex flex-col max-h-[520px]">
          <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/20">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded-lg bg-primary/10 flex items-center justify-center">
                <Bell className="h-4 w-4 text-primary" />
              </div>
              <h3 className="font-semibold text-sm">Notificações</h3>
              {unreadCount > 0 && (
                <Badge variant="destructive" className="h-5 min-w-5 px-1.5 text-[10px] font-bold">{unreadCount}</Badge>
              )}
            </div>
            {unreadCount > 0 && (
              <Button variant="ghost" size="sm" className="text-xs gap-1 h-7 text-muted-foreground hover:text-foreground" onClick={() => markAllAsRead()}>
                <CheckCheck className="h-3 w-3" /> Marcar lidas
              </Button>
            )}
          </div>

          <Tabs defaultValue="unread" className="flex-1 flex flex-col min-h-0">
            <TabsList className="mx-3 my-2 grid grid-cols-2 h-8">
              <TabsTrigger value="unread" className="gap-1.5 text-xs h-7">
                <Clock className="h-3 w-3" /> Não lidas
                {unreadCount > 0 && (
                  <span className="h-4 min-w-4 px-1 text-[10px] font-bold bg-primary text-primary-foreground rounded-full flex items-center justify-center">{unreadCount}</span>
                )}
              </TabsTrigger>
              <TabsTrigger value="all" className="gap-1.5 text-xs h-7">
                <Bell className="h-3 w-3" /> Todas ({totalCount})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="unread" className="flex-1 m-0">
              <ScrollArea className="h-[380px] [&>[data-radix-scroll-area-viewport]>div]:!block">
                {unreadNotifications.length === 0 ? (
                  <EmptyState message="Nenhuma notificação nova" />
                ) : (
                  <>
                    {unreadNotifications.map((n) => (
                      <NotificationItem key={n.id} notification={n} onRead={markAsRead} onDelete={deleteNotification} onOpen={handleOpen} />
                    ))}
                    {hasMoreUnread && <CarregarMais onClick={loadMoreUnread} carregando={isLoadingMore} />}
                  </>
                )}
              </ScrollArea>
            </TabsContent>

            <TabsContent value="all" className="flex-1 m-0">
              <ScrollArea className="h-[380px] [&>[data-radix-scroll-area-viewport]>div]:!block">
                {notifications.length === 0 ? (
                  <EmptyState message="Nenhuma notificação ainda" />
                ) : (
                  <>
                    {notifications.map((n) => (
                      <NotificationItem key={n.id} notification={n} onRead={markAsRead} onDelete={deleteNotification} onOpen={handleOpen} />
                    ))}
                    {hasMore && <CarregarMais onClick={loadMore} carregando={isLoadingMore} />}
                  </>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </div>
      </PopoverContent>
    </Popover>
  );
}
