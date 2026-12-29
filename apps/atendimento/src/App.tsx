import { Routes, Route, Navigate } from "react-router-dom";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Layout } from "./components/Layout";
import Login from "./pages/Login";
import Home from "./pages/Home";
import BugReports from "./pages/BugReports";
import Profile from "./pages/Profile";
import Documentacao from "./pages/Documentacao";
import Vender from "./pages/Vender";
import Chat from "./pages/Chat";
import Conversas from "./pages/Conversas";
import MinhaFila from "./pages/MinhaFila";
import Escalados from "./pages/Escalados";
import AssistenteSite from "./pages/AssistenteSite";
import AssistenteCarboze from "./pages/AssistenteCarboze";
import MinhasMonitorias from "./pages/MinhasMonitorias";
import MeusFeedbacks from "./pages/MeusFeedbacks";
import MercadoLivre from "./pages/MercadoLivre";
import Shopee from "./pages/Shopee";
import EsteiraOnline from "./pages/EsteiraOnline";
import MensagensCliente from "./pages/MensagensCliente";
import PainelAtendimento from "./pages/PainelAtendimento";
import PendenciasEntrega from "./pages/PendenciasEntrega";
import PosVendaPainel from "./pages/PosVendaPainel";
import FluxosPosVenda from "./pages/FluxosPosVenda";
import Pdvs from "./pages/Pdvs";
import { isCarbohubDomain, goToHubLogin } from "@/lib/sso";
import { PaginaNaoEncontrada, IrPara } from "@carbo/shell";

// Login é ÚNICO no Hub: /login direto em produção é redirecionado pra lá.
// Em dev/preview (fora do domínio) mostra o login local standalone.
function LoginRoute() {
  if (isCarbohubDomain()) {
    goToHubLogin();
    return null;
  }
  return <Login />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route path="/" element={<Home />} />
        <Route path="/chamados" element={<BugReports />} />
        <Route path="/bugs" element={<IrPara para="/chamados" />} />
        <Route path="/vender" element={<Vender />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/conversas" element={<Conversas />} />
        <Route path="/minha-fila" element={<MinhaFila />} />
        <Route path="/escalados" element={<Escalados />} />
        <Route path="/assistente-do-site" element={<AssistenteSite />} />
        <Route path="/assistente-carboze" element={<AssistenteCarboze />} />
        <Route path="/monitoria" element={<MinhasMonitorias />} />
        <Route path="/feedbacks" element={<MeusFeedbacks />} />
        <Route path="/mercado-livre" element={<MercadoLivre />} />
        <Route path="/shopee" element={<Shopee />} />
        {/* ⚠️ O caminho é `/ecommerce/...`, e não `/esteira`, DE PROPÓSITO.
            As telas portadas são byte a byte idênticas às do admin e trazem os
            links internos escritos dentro (`/ecommerce/esteira`,
            `/ecommerce/mensagens`). Montar em outro caminho deixaria esses
            links caindo no catch-all — sem erro, só a home aparecendo no lugar
            do pedido. Foi o que aconteceu no Ops, onde a esteira virou
            `/logistica/esteira` e o link das Conversas nunca funcionou.
            O Ops já usa este mesmo truque em `/ecommerce/mensagens`. */}
        <Route path="/ecommerce/esteira" element={<EsteiraOnline />} />
        <Route path="/ecommerce/mensagens" element={<MensagensCliente />} />
        <Route path="/pos-venda" element={<PendenciasEntrega />} />
        <Route path="/pos-venda/acompanhamento" element={<PosVendaPainel />} />
        <Route path="/pos-venda/fluxos" element={<div className="p-4 md:p-6"><FluxosPosVenda voltar={{ para: "/pos-venda", rotulo: "Pós-venda" }} /></div>} />
        <Route path="/pendencias" element={<IrPara para="/pos-venda" />} />
        <Route path="/pdvs" element={<Pdvs />} />
        <Route path="/painel" element={<PainelAtendimento />} />
        <Route path="/perfil" element={<Profile />} />
        <Route path="/documentacao" element={<Documentacao />} />
        {/* Rota inexistente: diz que não existe, em vez de cair na home calado. */}
        <Route path="*" element={<PaginaNaoEncontrada />} />
      </Route>
    </Routes>
  );
}
