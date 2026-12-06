import React, { useState, useMemo, useRef, useEffect } from "react";
import { Pager, useUrlPage, paginate } from "@/components/faturamento/Pager";
import { useParamUrl, ErroDeLeitura } from "@carbo/shell";
import * as XLSX from "xlsx";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboButton } from "@/components/ui/carbo-button";
import { CarboKPI } from "@/components/ui/carbo-kpi";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { CarboSearchInput } from "@/components/ui/carbo-input";
import { CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow, CarboTableHead, CarboTableCell } from "@/components/ui/carbo-table";
import { CarboCard } from "@/components/ui/carbo-card";
import { CarboEmptyState } from "@/components/ui/carbo-empty-state";
import { CarboSkeleton } from "@/components/ui/CarboSkeleton";
import {
  ShoppingBag,
  Plus,
  RefreshCw,
  Filter,
  ChevronRight,
  Clock,
  CheckCircle,
  Truck,
  Package,
  XCircle,
  DollarSign,
  BarChart3,
  Repeat,
  Zap,
  Calendar,
  Users,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { useOrders, useOrderStats, OrderStatus, ORDER_STATUS_LABELS, ORDER_TYPE_LABELS, CarbozeOrder, OrderItem } from "@/hooks/useCarbozeOrders";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { OrdersAnalytics } from "@/components/orders/OrdersAnalytics";
import { EditOrderDialog } from "@/components/orders/EditOrderDialog";
import { Pencil } from "lucide-react";

const STATUS_VARIANTS: Record<OrderStatus, "secondary" | "info" | "warning" | "success" | "destructive"> = {
  pending: "warning",
  confirmed: "info",
  invoiced: "info",
  shipped: "info",
  delivered: "success",
  cancelled: "destructive",
};

const STATUS_ICONS: Record<OrderStatus, React.ComponentType<{ className?: string }>> = {
  pending: Clock,
  confirmed: CheckCircle,
  invoiced: Package,
  shipped: Truck,
  delivered: CheckCircle,
  cancelled: XCircle,
};

export default function Orders() {
  const navigate = useNavigate();
  const { gestor } = useAuth();
  // Filtros, período e aba na URL (`?busca=&status=&tipo=&produto=&vendedor=
  // &cliente=&de=&ate=&aba=relatorios`): F5 e link mandado a alguém abrem a
  // MESMA lista. Antes era `useState` puro e o F5 zerava tudo. `produto` e
  // `vendedor` valem também na aba Relatórios — é o mesmo recorte.
  const [searchQuery, setSearchQuery] = useParamUrl("busca", "", { replace: true });
  const [statusUrl, setStatusFilter] = useParamUrl("status", "all");
  const statusFilter = statusUrl as OrderStatus | "all";
  const [tipoUrl, setTypeFilter] = useParamUrl("tipo", "all");
  const typeFilter = (tipoUrl === "spot" || tipoUrl === "recorrente" ? tipoUrl : "all") as "all" | "spot" | "recorrente";
  const [productFilter, setProductFilter] = useParamUrl("produto", "all");
  const [vendedorFilter, setVendedorFilter] = useParamUrl("vendedor", "all");
  const [clienteFilter, setClienteFilter] = useParamUrl("cliente", "all");
  const [dateFrom, setDateFrom] = useParamUrl("de", "");
  const [dateTo, setDateTo]     = useParamUrl("ate", "");
  const [abaUrl, setAbaUrl] = useParamUrl("aba", "pedidos");
  const activeTab: "list" | "analytics" = abaUrl === "relatorios" ? "analytics" : "list";
  const setActiveTab = (v: "list" | "analytics") => setAbaUrl(v === "analytics" ? "relatorios" : null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<CarbozeOrder | null>(null);

  const queryClient = useQueryClient();
  const { data: orders = [], isLoading, isRefetching, error: erroPedidos, refetch: relerPedidos } = useOrders(statusFilter);
  const { data: allOrders = [], error: erroTodos, refetch: relerTodos } = useOrders("all");
  const { data: stats, isLoading: statsLoading, error: erroStats } = useOrderStats();

  const handleRefreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["carboze-orders"] });
    queryClient.invalidateQueries({ queryKey: ["order-stats"] });
  };

  // Unique vendedores and clients for dropdowns
  const vendedores = useMemo(() => {
    const names = new Set<string>();
    orders.forEach((o) => { if (o.vendedor_name) names.add(o.vendedor_name); });
    return Array.from(names).sort();
  }, [orders]);

  const clientes = useMemo(() => {
    const names = new Set<string>();
    orders.forEach((o) => { if (o.customer_name) names.add(o.customer_name); });
    return Array.from(names).sort();
  }, [orders]);

  // Filter by all criteria
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      // Date range filter
      if (dateFrom) {
        if (new Date(order.created_at) < new Date(dateFrom)) return false;
      }
      if (dateTo) {
        const end = new Date(dateTo);
        end.setDate(end.getDate() + 1);
        if (new Date(order.created_at) >= end) return false;
      }
      // Type filter
      if (typeFilter !== "all" && order.order_type !== typeFilter) return false;
      // Product filter (by linha)
      if (productFilter !== "all" && order.linha !== productFilter) return false;
      // Vendedor filter
      if (vendedorFilter !== "all" && order.vendedor_name !== vendedorFilter) return false;
      // Cliente filter
      if (clienteFilter !== "all" && order.customer_name !== clienteFilter) return false;
      // Search filter
      if (!searchQuery) return true;
      const search = searchQuery.toLowerCase();
      return (
        order.order_number.toLowerCase().includes(search) ||
        order.customer_name.toLowerCase().includes(search) ||
        order.customer_email?.toLowerCase().includes(search) ||
        (order.invoice_number ?? "").toLowerCase().includes(search)
      );
    });
  }, [orders, searchQuery, statusFilter, typeFilter, productFilter, vendedorFilter, clienteFilter, dateFrom, dateTo]);

  // Paginação 20/pág — página na URL (`?pagina=`; o nome antigo `?porders=`
  // ainda é lido), persiste no F5. Ao mudar um filtro/busca volta pra página 1
  // (o guard do 1º render preserva a página no F5).
  const [ordersPage, setOrdersPage] = useUrlPage("pagina", "porders");
  const ordersPag = paginate(filteredOrders, ordersPage);
  const didMountPage = useRef(false);
  useEffect(() => {
    if (!didMountPage.current) { didMountPage.current = true; return; }
    setOrdersPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, statusFilter, typeFilter, productFilter, vendedorFilter, clienteFilter, dateFrom, dateTo]);

  // ── Export helpers ────────────────────────────────────────────────────────
  const buildExportRows = () =>
    filteredOrders.map((o) => {
      const items = Array.isArray(o.items) ? (o.items as unknown as OrderItem[]) : [];
      const qty = items.reduce((s, i) => s + (i.quantity || 0), 0);
      return {
        Pedido:       o.order_number,
        "NF":         o.invoice_number ?? "",
        Produto:      o.sku?.name ?? o.linha?.replace(/_/g, " ") ?? "",
        Tipo:         ORDER_TYPE_LABELS[o.order_type] ?? o.order_type,
        Vendedor:     o.vendedor_name ?? "",
        Cliente:      o.customer_name,
        Data:         format(new Date(o.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR }),
        Quantidade:   qty,
        "Total (R$)": Number(o.total),
        Status:       ORDER_STATUS_LABELS[o.status],
      };
    });

  const handleExportExcel = () => {
    const ws = XLSX.utils.json_to_sheet(buildExportRows());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Pedidos");
    XLSX.writeFile(wb, `pedidos_carbo_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportCsv = () => {
    const rows = buildExportRows();
    if (!rows.length) return;
    const header = Object.keys(rows[0]).join(";");
    const body = rows.map((r) => Object.values(r).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob(["\uFEFF" + header + "\n" + body], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedidos_carbo_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    window.print();
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(value);
  };

  return (
    <>
      <div className="space-y-6">
        <CarboPageHeader
          title="Pedidos de Venda"
          icon={ShoppingBag}
          actions={
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <CarboButton variant="outline" size="sm" onClick={handleRefreshAll} disabled={isRefetching}>
                <RefreshCw className={`h-4 w-4 mr-1 ${isRefetching ? "animate-spin" : ""}`} />
                {isRefetching ? "Atualizando..." : "Atualizar"}
              </CarboButton>

              {/* Export dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-1.5">
                    <Download className="h-4 w-4" />
                    Exportar
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={handleExportExcel} className="gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-green-600" />
                    Excel (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleExportCsv} className="gap-2">
                    <FileText className="h-4 w-4 text-blue-600" />
                    CSV (.csv)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleExportPdf} className="gap-2">
                    <Printer className="h-4 w-4 text-red-600" />
                    Imprimir / PDF
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {gestor && (
                <CarboButton asChild>
                  <Link to="/vender">
                    <Plus className="h-4 w-4 mr-1" />
                    Novo Pedido
                  </Link>
                </CarboButton>
              )}
            </div>
          }
        />

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "list" | "analytics")}>
          <TabsList className="grid w-fit grid-cols-2">
            <TabsTrigger value="list" className="gap-2">
              <ShoppingBag className="h-4 w-4" />
              Pedidos
            </TabsTrigger>
            <TabsTrigger value="analytics" className="gap-2">
              <BarChart3 className="h-4 w-4" />
              Relatórios
            </TabsTrigger>
          </TabsList>

          <TabsContent value="analytics" className="mt-6">
            {erroTodos
              ? <ErroDeLeitura erro={erroTodos} tentar={relerTodos} o="os pedidos" />
              : <OrdersAnalytics orders={allOrders} isLoading={isLoading} />}
          </TabsContent>

          <TabsContent value="list" className="mt-6 space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <CarboKPI
                title="Total Pedidos"
                value={erroStats ? "—" : stats?.total || 0}
                icon={ShoppingBag}
                iconColor="blue"
                loading={statsLoading}
                delay={50}
              />
              <CarboKPI
                title="Pendentes"
                value={erroStats ? "—" : stats?.pending || 0}
                icon={Clock}
                iconColor="warning"
                loading={statsLoading}
                delay={100}
              />
              <CarboKPI
                title="Enviados"
                value={erroStats ? "—" : stats?.shipped || 0}
                icon={Truck}
                iconColor="blue"
                loading={statsLoading}
                delay={150}
              />
              <CarboKPI
                title="Entregues"
                value={erroStats ? "—" : stats?.delivered || 0}
                icon={CheckCircle}
                iconColor="success"
                loading={statsLoading}
                delay={200}
              />
              <CarboKPI
                title="Faturamento"
                value={erroStats ? "—" : formatCurrency(stats?.totalRevenue || 0)}
                icon={DollarSign}
                iconColor="green"
                loading={statsLoading}
                delay={250}
                className="col-span-2 md:col-span-1"
              />
            </div>

        {/* Pipeline Visual */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {(["pending", "confirmed", "invoiced", "shipped", "delivered", "cancelled"] as OrderStatus[]).map((status) => {
            const count = orders.filter((o) => o.status === status).length;
            const Icon = STATUS_ICONS[status];
            return (
              <div
                key={status}
                className={`p-3 rounded-xl border text-center transition-all cursor-pointer hover:shadow-md ${
                  statusFilter === status ? "border-carbo-green bg-carbo-green/5" : "bg-card"
                }`}
                onClick={() => setStatusFilter(statusFilter === status ? "all" : status)}
              >
                <Icon className={`h-5 w-5 mx-auto mb-1 ${
                  status === "delivered" ? "text-success" :
                  status === "cancelled" ? "text-destructive" :
                  "text-muted-foreground"
                }`} />
                <p className="text-lg font-bold kpi-number">{erroPedidos ? "—" : count}</p>
                <p className="text-xs text-muted-foreground">{ORDER_STATUS_LABELS[status]}</p>
              </div>
            );
          })}
        </div>

        {/* Filters Row 1: Search + Status + Type */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 max-w-md">
              <CarboSearchInput
                placeholder="Buscar número, cliente ou licenciado…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as OrderStatus | "all")}>
              <SelectTrigger className="w-full md:w-40 h-11 rounded-xl">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {Object.entries(ORDER_STATUS_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as "all" | "spot" | "recorrente")}>
              <SelectTrigger className="w-full md:w-40 h-11 rounded-xl">
                {typeFilter === "recorrente" ? <Repeat className="h-4 w-4 mr-2" /> : <Zap className="h-4 w-4 mr-2" />}
                <SelectValue placeholder="Tipo" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos Tipos</SelectItem>
                <SelectItem value="spot">
                  <span className="flex items-center gap-2">
                    <Zap className="h-3 w-3" /> Spot
                  </span>
                </SelectItem>
                <SelectItem value="recorrente">
                  <span className="flex items-center gap-2">
                    <Repeat className="h-3 w-3" /> Recorrente
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Filters Row 2: Date + Product + Vendedor + Cliente */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Date range filter */}
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
              <DatePickerInput
                value={dateFrom}
                onChange={setDateFrom}
                placeholder="De"
                className="w-32 sm:w-36"
              />
              <span className="text-xs text-muted-foreground">até</span>
              <DatePickerInput
                value={dateTo}
                onChange={setDateTo}
                placeholder="Até"
                className="w-32 sm:w-36"
              />
            </div>

            <div className="w-px h-6 bg-border" />

            {/* Product filter */}
            <Select value={productFilter} onValueChange={(v) => setProductFilter(v)}>
              <SelectTrigger className="w-44 h-8 rounded-lg text-xs">
                <Package className="h-3 w-3 mr-1" />
                <SelectValue placeholder="Produto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos Produtos</SelectItem>
                <SelectItem value="carboze_100ml">CarboZé 100ml</SelectItem>
                <SelectItem value="carboze_1l">CarboZé 1L</SelectItem>
                <SelectItem value="carbopro">CarboPRO</SelectItem>
                <SelectItem value="carbovapt">CarboVapt</SelectItem>
              </SelectContent>
            </Select>

            {/* Vendedor filter */}
            <Select value={vendedorFilter} onValueChange={setVendedorFilter}>
              <SelectTrigger className="w-44 h-8 rounded-lg text-xs">
                <Users className="h-3 w-3 mr-1" />
                <SelectValue placeholder="Vendedor" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos Vendedores</SelectItem>
                {vendedores.map((v) => (<SelectItem key={v} value={v}>{v}</SelectItem>))}
              </SelectContent>
            </Select>

            {/* Cliente filter */}
            <Select value={clienteFilter} onValueChange={setClienteFilter}>
              <SelectTrigger className="w-52 h-8 rounded-lg text-xs">
                <Users className="h-3 w-3 mr-1" />
                <SelectValue placeholder="Cliente" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos Clientes</SelectItem>
                {clientes.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c.length > 30 ? c.slice(0, 27) + "..." : c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <span className="ml-auto text-xs text-muted-foreground">
              <strong>{filteredOrders.length}</strong> pedidos
            </span>
          </div>
        </div>

        {/* Table */}
        {erroPedidos ? (
          <ErroDeLeitura erro={erroPedidos} tentar={relerPedidos} o="os pedidos" />
        ) : isLoading ? (
          <CarboCard padding="none">
            <div className="p-6 space-y-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <CarboSkeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          </CarboCard>
        ) : filteredOrders.length === 0 ? (
          <CarboCard>
            <CarboEmptyState
              icon={ShoppingBag}
              title="Nenhum pedido encontrado"
              action={
                gestor
                  ? {
                      label: "Novo Pedido",
                      onClick: () => navigate("/vender"),
                    }
                  : undefined
              }
            />
          </CarboCard>
        ) : (
          <CarboTable>
            <CarboTableHeader>
              <CarboTableRow>
                <CarboTableHead>Pedido</CarboTableHead>
                <CarboTableHead>NF</CarboTableHead>
                <CarboTableHead>Produto</CarboTableHead>
                <CarboTableHead>Tipo</CarboTableHead>
                <CarboTableHead>Vendedor</CarboTableHead>
                <CarboTableHead>Cliente</CarboTableHead>
                <CarboTableHead>Data</CarboTableHead>
                <CarboTableHead className="text-center">Qtd</CarboTableHead>
                <CarboTableHead>Total</CarboTableHead>
                <CarboTableHead>Status</CarboTableHead>
                {gestor && <CarboTableHead className="w-10">Editar</CarboTableHead>}
                <CarboTableHead className="w-10"></CarboTableHead>
              </CarboTableRow>
            </CarboTableHeader>
            <CarboTableBody>
              {ordersPag.slice.map((order) => {
                const items = Array.isArray(order.items) ? (order.items as unknown as OrderItem[]) : [];
                const totalQuantity = items.reduce((sum, item) => sum + (item.quantity || 0), 0);
                const orderType = order.order_type || 'spot';
                return (
                  <CarboTableRow
                    key={order.id}
                    interactive={gestor}
                    onClick={gestor ? () => { setSelectedOrder(order); setIsEditDialogOpen(true); } : undefined}
                  >
                    <CarboTableCell>
                      <span className="font-mono text-sm font-medium text-carbo-green">
                        {order.order_number}
                      </span>
                    </CarboTableCell>
                    <CarboTableCell>
                      {order.invoice_number ? (
                        <span className="font-mono text-xs text-muted-foreground">
                          {order.invoice_number}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </CarboTableCell>
                    <CarboTableCell>
                      <CarboBadge variant={order.sku?.code?.startsWith('SKU-VAPT') ? 'warning' : 'success'} className="text-[10px]">
                        {order.sku?.name || order.linha?.replace(/_/g, ' ') || '—'}
                      </CarboBadge>
                    </CarboTableCell>
                    <CarboTableCell>
                      <CarboBadge
                        variant={orderType === 'recorrente' ? 'info' : 'secondary'}
                        className="gap-1"
                      >
                        {orderType === 'recorrente' ? (
                          <Repeat className="h-3 w-3" />
                        ) : (
                          <Zap className="h-3 w-3" />
                        )}
                        {ORDER_TYPE_LABELS[orderType]}
                      </CarboBadge>
                    </CarboTableCell>
                    <CarboTableCell>
                      <span className="text-sm">
                        {order.vendedor_name || <span className="text-muted-foreground">—</span>}
                      </span>
                    </CarboTableCell>
                    <CarboTableCell>
                      <div>
                        <p className="font-medium">{order.customer_name}</p>
                        {order.customer_email && (
                          <p className="text-xs text-muted-foreground">{order.customer_email}</p>
                        )}
                      </div>
                    </CarboTableCell>
                    <CarboTableCell>
                      <p className="text-sm">
                        {format(new Date(order.created_at), "dd/MM/yyyy", { locale: ptBR })}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {format(new Date(order.created_at), "HH:mm", { locale: ptBR })}
                      </p>
                    </CarboTableCell>
                    <CarboTableCell className="text-center">
                      <div className="flex flex-col items-center">
                        <span className="font-bold text-lg kpi-number">{totalQuantity}</span>
                        <span className="text-xs text-muted-foreground">{items.length} {items.length === 1 ? 'item' : 'itens'}</span>
                      </div>
                    </CarboTableCell>
                    <CarboTableCell>
                      <span className="font-medium kpi-number">
                        {formatCurrency(Number(order.total))}
                      </span>
                    </CarboTableCell>
                    <CarboTableCell>
                      <CarboBadge variant={STATUS_VARIANTS[order.status]} dot>
                        {ORDER_STATUS_LABELS[order.status]}
                      </CarboBadge>
                    </CarboTableCell>
                    {gestor && (
                      <CarboTableCell>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedOrder(order);
                            setIsEditDialogOpen(true);
                          }}
                          className="p-2 hover:bg-muted rounded-md transition-colors"
                          aria-label="Editar pedido"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </CarboTableCell>
                    )}
                    <CarboTableCell>
                      {gestor && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                    </CarboTableCell>
                  </CarboTableRow>
                );
              })}
            </CarboTableBody>
          </CarboTable>
        )}
          {!isLoading && filteredOrders.length > 0 && (
            <Pager page={ordersPag.safePage} pageCount={ordersPag.pageCount} total={filteredOrders.length} onPage={setOrdersPage} />
          )}
          </TabsContent>
        </Tabs>
      </div>

      <EditOrderDialog
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        order={selectedOrder}
      />
    </>
  );
}
