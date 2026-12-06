import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FileSpreadsheet, ArrowUpRight, ArrowDownLeft, Ban, AlertTriangle, CheckCircle2,
  Repeat, FileCode2, Loader2, Scale, FileDown, Copy,
  ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ChevronsUpDown,
} from "lucide-react";
import { toast } from "sonner";
import { ErroDeLeitura } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboKPI } from "@/components/ui/carbo-kpi";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboSearchInput } from "@/components/ui/carbo-input";
import { CarboEmptyState } from "@/components/ui/carbo-empty-state";
import { CarboSkeleton } from "@/components/ui/CarboSkeleton";
import { CarboButton } from "@/components/ui/carbo-button";
import {
  CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow,
  CarboTableHead, CarboTableCell,
} from "@/components/ui/carbo-table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNfse, useNfseSaude, baixarXmlNfse, type NfseRow } from "@/hooks/useNfse";
import { gerarPdfNfse } from "@/lib/nfsePdf";

// ═══════════════════════════════════════════════════════════════════════════
// NFS-e Nacional — as notas de serviço do Portal Nacional (ADN gov.br)
//
// ⚠️ A tela NÃO calcula nada sobre a NOTA. Papel, cancelamento e valores vêm
// prontos de `carbo_nfse_visao`. Recalcular aqui criaria a segunda definição do
// mesmo fato — e a divergência apareceria como dois totais para o mesmo mês.
//
// ═══════════════════════════════════════════════════════════════════════════
// ⚠️ EMITIDA E RECEBIDA NÃO SE SOMAM — e o nome do documento ENGANA
//
// Pedido do dono do processo em 24/09/2026, ao ver a aba "Todas" com mais de
// R$ 1 milhão: *"não tem como ser, pq tem gastos e recebimentos ali, não são
// valores que se somam"*. Estava certo — e o defeito era desta tela.
//
//     emitida   a Carbo PRESTOU o serviço      dinheiro ENTRA   → RECEITA
//     recebida  a Carbo CONTRATOU o serviço    dinheiro SAI     → DESPESA
//
// ⚠️ "Nota recebida" é dinheiro SAINDO, e é por isso que a tela passou a falar
// em **Receita** e **Despesa** em vez de repetir o nome do documento: quem lê
// o número é o financeiro, e "recebida" convida à leitura exatamente oposta.
//
// Consequência no desenho: na aba "Todas" NÃO existe um total único. Há dois
// números separados e um saldo explícito. Um só, somando as duas pontas, é o
// número que não significa nada — e ele estava na tela.
// ═══════════════════════════════════════════════════════════════════════════

// ⚠️ ANO EM QUE AS EMITIDAS COMEÇAM. Medido na primeira carga: as recebidas vão
// a fev/2023, as emitidas só a partir de 07/01/2026 — a empresa passou a emitir
// pelo sistema nacional naquele mês. Sem dizer isso, filtrar 2025 mostraria
// ZERO emitidas, e zero se lê como "não vendemos", não como "o dado não existe
// no portal".
const ANO_INICIO_EMITIDAS = 2026;

const fmtBRL = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const fmtData = (s: string | null) => (s ? new Date(s).toLocaleDateString("pt-BR") : "—");
const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);

type Papel = "emitida" | "recebida" | "todas";
type Situacao = "todas" | "validas" | "canceladas";
type Ordem = "nota" | "data" | "contraparte" | "servico" | "valor" | "situacao";

const MESES = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

// ⚠️ Paginação PRÓPRIA, e não o `Pager` do Faturamento: aquele tem
// `PAGE_SIZE` FIXO em 20, e mexer na constante compartilhada mudaria a
// paginação do Faturamento em silêncio — a armadilha de arquivo/constante
// compartilhada que este repo já pagou várias vezes.
const TAMANHOS = [25, 50, 100, 200];

// O padrão de CADA parâmetro da URL. Só ele sai da URL quando escolhido — é o
// que mantém o link curto sem transformar um valor legítimo em "apagar".
const PADRAO: Record<string, string> = {
  papel: "emitida",
  situacao: "todas",
  ano: "todos",
  mes: "todos",
  busca: "",
  ordem: "data",
  direcao: "desc",
  tamanho: "50",
  pagina: "1",
};

// As chaves eram abreviadas (`?sit=&q=&ord=&dir=&tam=&pg=`); desde 29/10/2026
// são por extenso, como nas outras telas. Link salvo com o nome antigo continua
// abrindo a mesma lista: ele é LIDO como reserva e migrado na primeira troca.
const CHAVE_ANTIGA: Record<string, string> = {
  situacao: "sit", busca: "q", ordem: "ord", direcao: "dir", tamanho: "tam", pagina: "pg",
};

/** Parâmetros da URL ATUAL (nunca o `prev` do roteador — ver `useParamUrl`),
 *  com as chaves antigas já trocadas pelas novas. */
function paramsAtuais(): URLSearchParams {
  const p = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  for (const [nova, antiga] of Object.entries(CHAVE_ANTIGA)) {
    const v = p.get(antiga);
    p.delete(antiga);
    if (v != null && !p.has(nova)) p.set(nova, v);
  }
  return p;
}

// A contraparte é a OUTRA ponta: numa nota emitida é o tomador, numa recebida é
// o prestador. Coluna fixa repetiria "CARBO SOLUCOES LTDA" em metade da tela.
function contraparte(n: NfseRow): string {
  if (n.papel === "emitida") return n.toma_nome || n.toma_doc || "—";
  return n.emit_nome || n.emit_cnpj || "—";
}

// ⚠️ O selo de DIREÇÃO fala de dinheiro, não de documento. É o que responde
// "esta é de receber ou de pagar?" sem exigir que a pessoa lembre que nota
// recebida é despesa.
function seloDirecao(n: NfseRow) {
  if (n.papel === "emitida") {
    return (
      <CarboBadge variant="success" size="sm" title="Dinheiro entra">
        <ArrowUpRight className="h-3 w-3 mr-1" />Receita
      </CarboBadge>
    );
  }
  if (n.papel === "recebida") {
    return (
      <CarboBadge variant="warning" size="sm" title="Dinheiro sai">
        <ArrowDownLeft className="h-3 w-3 mr-1" />Despesa
      </CarboBadge>
    );
  }
  // ⚠️ `indefinido` APARECE. Colapsá-lo num dos dois inventaria direção de
  // dinheiro a partir de ausência — e aqui isso entra direto num total.
  return <CarboBadge variant="outline" size="sm">Indefinida</CarboBadge>;
}

// ⚠️ Cancelamento e substituição têm rótulos DIFERENTES de propósito: os dois
// tiram a nota do total, mas na substituição existe uma nota nova e o valor não
// sumiu. Quem confere o mês precisa saber qual é qual.
function selo(n: NfseRow) {
  if (n.cancelada) {
    const sub = (n.cancelamento_tipo ?? "").toUpperCase().includes("SUBSTITU");
    if (!sub) {
      return <CarboBadge variant="cancelled" size="sm"><Ban className="h-3 w-3 mr-1" />Cancelada</CarboBadge>;
    }
    return (
      <CarboBadge variant="warning" size="sm"
                  title={n.substituicao_motivo ?? n.cancelamento_motivo ?? undefined}>
        <Repeat className="h-3 w-3 mr-1" />
        {n.substituida_por_numero ? `Substituída pela ${n.substituida_por_numero}` : "Substituída"}
      </CarboBadge>
    );
  }
  if (n.substitui_chave) {
    return <CarboBadge variant="info" size="sm"><Repeat className="h-3 w-3 mr-1" />Substitui outra</CarboBadge>;
  }
  if (n.confirmada_tomador) {
    return <CarboBadge variant="success" size="sm"><CheckCircle2 className="h-3 w-3 mr-1" />Confirmada</CarboBadge>;
  }
  return <CarboBadge variant="outline" size="sm">Válida</CarboBadge>;
}

function Arquivos({ n }: { n: NfseRow }) {
  const [baixando, setBaixando] = useState(false);
  return (
    <div className="flex items-center gap-1">
      {/* ⚠️ O XML vem PRIMEIRO de propósito: ele é o documento fiscal. O PDF é
          uma representação nossa — ver `lib/nfsePdf.ts`. */}
      <CarboButton
        variant="outline" size="sm" disabled={baixando}
        title="Baixar XML assinado"
        onClick={async () => {
          setBaixando(true);
          try { await baixarXmlNfse(n); }
          catch (e) { toast.error((e as Error).message); }
          finally { setBaixando(false); }
        }}
      >
        {baixando
          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
          : <FileCode2 className="h-3.5 w-3.5" />}
        <span className="ml-1">XML</span>
      </CarboButton>

      <CarboButton
        variant="outline" size="sm"
        title="PDF gerado do XML"
        onClick={() => {
          try { gerarPdfNfse(n); }
          catch (e) { toast.error("Não consegui gerar o PDF: " + (e as Error).message); }
        }}
      >
        <FileDown className="h-3.5 w-3.5" />
        <span className="ml-1">PDF</span>
      </CarboButton>

      {/* ⚠️ Copiar a chave é o que dá acesso à DANFSE OFICIAL, na consulta
          pública do portal. O PDF daqui não substitui aquele layout — e sem
          este botão a pessoa teria de transcrever 50 dígitos à mão. */}
      <CarboButton
        variant="ghost" size="sm"
        title="Copiar chave de acesso"
        disabled={!n.chave_acesso}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(n.chave_acesso ?? "");
            toast.success("Chave copiada — cole na consulta pública do gov.br");
          } catch {
            toast.error("O navegador bloqueou a cópia.");
          }
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </CarboButton>
    </div>
  );
}

export default function NfseNacional() {
  // O estado mora na URL, como no seletor do e-commerce: sem isso o F5 devolve
  // a aba errada e não dá para mandar "olha 2025" a alguém.
  const [params, setParams] = useSearchParams();
  const papel = (params.get("papel") as Papel) || "emitida";
  const ano = params.get("ano") || "todos";
  const ler = (k: string) => params.get(k) ?? (CHAVE_ANTIGA[k] ? params.get(CHAVE_ANTIGA[k]) : null);
  const situacao = (ler("situacao") as Situacao) || "todas";
  const mes = params.get("mes") || "todos";
  const busca = ler("busca") || "";
  const ordem = (ler("ordem") as Ordem) || "data";
  const dir = ler("direcao") === "asc" ? "asc" : "desc";
  const tamanho = Number(ler("tamanho")) || 50;
  const pagina = Math.max(1, Number(ler("pagina")) || 1);

  const troca = (chave: string, valor: string) => {
    const p = paramsAtuais();
    // ⚠️ O que sai da URL é o valor IGUAL AO PADRÃO DAQUELE parâmetro — nunca
    // o texto "todas"/"todos".
    //
    // O defeito que isto corrige: a aba "Todas" NÃO funcionava. `troca()`
    // apagava qualquer valor chamado "todas", e o padrão de `papel` é
    // `emitida` — então clicar em Todas apagava o parâmetro e a tela voltava
    // para Emitidas. Funcionava em `sit` e `ano` por COINCIDÊNCIA: nesses dois
    // o padrão é mesmo "todas"/"todos".
    //
    // Decidir "isto é o padrão" pelo texto do valor, e não por qual parâmetro
    // é, é a mesma família de erro do `Math.round` inventando `×1`: uma regra
    // que acerta enquanto os casos coincidem e erra calada quando divergem.
    if (valor === PADRAO[chave]) p.delete(chave);
    else p.set(chave, valor);
    // ⚠️ Filtrar SEMPRE volta para a página 1. Sem isso, quem está na página 7
    // e troca o ano cai numa lista de 2 páginas e vê a tela VAZIA — e lê isso
    // como "não tem nota nesse ano", que é a conclusão errada.
    if (chave !== "pagina") p.delete("pagina");
    setParams(p, { replace: true });
  };

  // Clicar no cabeçalho: primeira vez ordena, segunda inverte.
  const ordenar = (col: Ordem) => {
    const p = paramsAtuais();
    if (ordem === col) p.set("direcao", dir === "asc" ? "desc" : "asc");
    else { p.set("ordem", col); p.set("direcao", col === "valor" || col === "data" ? "desc" : "asc"); }
    p.delete("pagina");
    setParams(p, { replace: true });
  };

  // Cabeçalho clicável. ⚠️ A seta mostra o estado ATUAL: `ChevronsUpDown`
  // significa "dá para ordenar por aqui", e a seta cheia, "é por aqui que está
  // ordenado agora". Sem essa distinção a pessoa não sabe se o clique fez algo.
  const Ord = ({ col, children, fim }: { col: Ordem; children: React.ReactNode; fim?: boolean }) => {
    const ativa = ordem === col;
    const Icone = !ativa ? ChevronsUpDown : dir === "asc" ? ChevronUp : ChevronDown;
    return (
      <button
        type="button"
        onClick={() => ordenar(col)}
        className={`inline-flex items-center gap-1 hover:text-foreground transition-colors ${
          ativa ? "text-foreground font-medium" : ""} ${fim ? "justify-end w-full" : ""}`}
        title={`Ordenar por ${col}`}
      >
        {children}
        <Icone className={`h-3 w-3 ${ativa ? "" : "opacity-40"}`} />
      </button>
    );
  };

  const { data: notas, isLoading, error, refetch } = useNfse();
  const { data: saude, error: erroSaude, refetch: relerSaude } = useNfseSaude();

  const anos = useMemo(() => {
    const s = new Set<string>();
    for (const n of notas ?? []) {
      if (n.emitida_em) s.add(String(new Date(n.emitida_em).getFullYear()));
    }
    return Array.from(s).sort().reverse();
  }, [notas]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const filtradas = (notas ?? []).filter((n) => {
      if (papel !== "todas" && n.papel !== papel) return false;
      if (situacao === "validas" && n.cancelada) return false;
      if (situacao === "canceladas" && !n.cancelada) return false;
      if (ano !== "todos" || mes !== "todos") {
        if (!n.emitida_em) return false;
        const d = new Date(n.emitida_em);
        if (ano !== "todos" && String(d.getFullYear()) !== ano) return false;
        if (mes !== "todos" && String(d.getMonth() + 1) !== mes) return false;
      }
      if (!termo) return true;
      return [n.numero, n.emit_nome, n.toma_nome, n.emit_cnpj, n.toma_doc,
              n.descricao, n.chave_acesso]
        .some((c) => (c ?? "").toLowerCase().includes(termo));
    });

    // ⚠️ Ordenação ESTÁVEL: todo critério desempata pelo `nsu`, que é único.
    // Sem isso, duas notas do mesmo dia (ou do mesmo valor, que é comum aqui —
    // R$ 400,00 aparece dezenas de vezes) trocam de lugar entre renderizações,
    // e ao PAGINAR a mesma linha pode sair em duas páginas enquanto outra não
    // sai em nenhuma. É a mesma lição do `lerTudo`, agora no front.
    const sinal = dir === "asc" ? 1 : -1;
    const txt = (s: string | null) => (s ?? "").toLocaleLowerCase("pt-BR");
    const cmp: Record<Ordem, (a: NfseRow, b: NfseRow) => number> = {
      nota: (a, b) => (Number(a.numero ?? 0) || 0) - (Number(b.numero ?? 0) || 0),
      data: (a, b) =>
        new Date(a.emitida_em ?? 0).getTime() - new Date(b.emitida_em ?? 0).getTime(),
      contraparte: (a, b) => txt(contraparte(a)).localeCompare(txt(contraparte(b)), "pt-BR"),
      servico: (a, b) => txt(a.descricao).localeCompare(txt(b.descricao), "pt-BR"),
      valor: (a, b) => num(a.valor_liquido) - num(b.valor_liquido),
      // Agrupa por estado, não por texto do selo: cancelada junto de cancelada.
      situacao: (a, b) => (a.cancelada ? 1 : 0) - (b.cancelada ? 1 : 0),
    };
    return [...filtradas].sort((a, b) => cmp[ordem](a, b) * sinal || a.nsu - b.nsu);
  }, [notas, papel, ano, mes, situacao, busca, ordem, dir]);

  // ⚠️ Os totais são SEPARADOS por direção, sempre — inclusive quando a aba é
  // de um papel só. É o que impede a aba "Todas" de voltar a mostrar um número
  // que soma dinheiro que entra com dinheiro que sai.
  //
  // Nota cancelada NÃO entra no total, mas CONTINUA na lista: escondê-la faria
  // o número fechar e a conferência ficar impossível — a razão de o usuário
  // bloqueado não sumir da tela de Usuários.
  const resumo = useMemo(() => {
    const validas = lista.filter((n) => !n.cancelada);
    const soma = (p: string) =>
      validas.filter((n) => n.papel === p).reduce((s, n) => s + num(n.valor_liquido), 0);
    const receita = soma("emitida");
    const despesa = soma("recebida");
    return {
      total: lista.length,
      canceladas: lista.length - validas.length,
      indefinidas: validas.filter((n) => n.papel === "indefinido").length,
      receita,
      despesa,
      saldo: receita - despesa,
      retido: validas.reduce((s, n) => s + num(n.total_retido), 0),
    };
  }, [lista]);

  // ⚠️ A paginação corta DEPOIS do resumo: os cartões somam o FILTRO inteiro,
  // não a página. Somar só o que está à vista daria um total que muda quando a
  // pessoa vira a página — e ninguém desconfiaria do número.
  const paginas = Math.max(1, Math.ceil(lista.length / tamanho));
  const pgSegura = Math.min(pagina, paginas);
  const daPagina = lista.slice((pgSegura - 1) * tamanho, pgSegura * tamanho);

  // O aviso só aparece quando é VERDADEIRO para o que está na tela. Aviso
  // permanente vira paisagem e deixa de ser lido.
  const avisoHistorico =
    papel !== "recebida" && ano !== "todos" && Number(ano) < ANO_INICIO_EMITIDAS;

  return (
    <div className="space-y-5 max-w-[1500px] mx-auto">
      <CarboPageHeader
        title="NFS-e Nacional"
        icon={FileSpreadsheet}
        iconColor="blue"
      />

      {erroSaude && <ErroDeLeitura compacto erro={erroSaude} tentar={relerSaude} o="a situação da leitura" />}
      {saude && (
        <CarboCard>
          <CarboCardContent className="py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span className="text-muted-foreground">
              Último NSU lido: <strong className="text-foreground">{saude.ultimo_nsu}</strong>
            </span>
            <span className="text-muted-foreground">
              {saude.notas} notas · {saude.eventos} eventos
            </span>
            <span className="text-muted-foreground">
              Última leitura: <strong className="text-foreground">
                {saude.ultima_rodada ? new Date(saude.ultima_rodada).toLocaleString("pt-BR") : "nunca"}
              </strong>
            </span>
            {saude.parada && (
              <CarboBadge variant="warning" size="sm">
                <AlertTriangle className="h-3 w-3 mr-1" />Sem leitura há mais de 3 h
              </CarboBadge>
            )}
            {saude.malformados > 0 && (
              <CarboBadge variant="destructive" size="sm">
                {saude.malformados} documento(s) que não abriram
              </CarboBadge>
            )}
            {saude.ultimo_erro && (
              <CarboBadge variant="destructive" size="sm">Erro na última leitura</CarboBadge>
            )}
          </CarboCardContent>
        </CarboCard>
      )}

      {/* ⚠️ QUATRO cartões, e Receita e Despesa NUNCA se fundem num só. Na aba
          "Todas" o quarto é o SALDO — explícito, com sinal —, em vez de um
          "valor líquido" que somaria as duas pontas. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <CarboKPI title="Notas no filtro" value={error ? "—" : resumo.total}
                  icon={FileSpreadsheet} iconColor="blue" animated />
        <CarboKPI title="Receita (emitidas válidas)" value={error ? "—" : fmtBRL(resumo.receita)}
                  icon={ArrowUpRight} iconColor="green" />
        <CarboKPI title="Despesa (recebidas válidas)" value={error ? "—" : fmtBRL(resumo.despesa)}
                  icon={ArrowDownLeft} iconColor="warning" />
        {papel === "todas" ? (
          <CarboKPI title="Saldo (receita − despesa)" value={error ? "—" : fmtBRL(resumo.saldo)}
                    icon={Scale} iconColor={resumo.saldo >= 0 ? "green" : "destructive"} />
        ) : (
          <CarboKPI title="Canceladas" value={error ? "—" : resumo.canceladas}
                    icon={Ban} iconColor={resumo.canceladas ? "destructive" : "muted"} animated />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={papel} onValueChange={(v) => troca("papel", v)} className="min-w-0 max-w-full">
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="emitida">Emitidas · receita</TabsTrigger>
            <TabsTrigger value="recebida">Recebidas · despesa</TabsTrigger>
            <TabsTrigger value="todas">Todas</TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs value={situacao} onValueChange={(v) => troca("situacao", v)} className="min-w-0 max-w-full">
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="todas">Todas</TabsTrigger>
            <TabsTrigger value="validas">Só válidas</TabsTrigger>
            <TabsTrigger value="canceladas">Canceladas</TabsTrigger>
          </TabsList>
        </Tabs>

        <Tabs value={ano} onValueChange={(v) => troca("ano", v)} className="min-w-0 max-w-full">
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="todos">Todos os anos</TabsTrigger>
            {anos.map((a) => <TabsTrigger key={a} value={a}>{a}</TabsTrigger>)}
          </TabsList>
        </Tabs>

        {/* Mês só aparece com um ano escolhido: "março" sem ano junta março de
            quatro anos diferentes num total só, que não é o que se pergunta. */}
        {ano !== "todos" && (
          <select
            className="h-9 rounded-md border border-border bg-background px-2 text-sm"
            value={mes}
            onChange={(e) => troca("mes", e.target.value)}
          >
            <option value="todos">Todos os meses</option>
            {MESES.map((m, i) => (
              <option key={m} value={String(i + 1)}>{m}</option>
            ))}
          </select>
        )}

        <div className="ml-auto w-full sm:w-72">
          <CarboSearchInput
            placeholder="Nº, CNPJ, nome, descrição ou chave…"
            value={busca}
            onChange={(e) => troca("busca", e.target.value)}
          />
        </div>
      </div>

      {resumo.indefinidas > 0 && (
        <CarboCard>
          <CarboCardContent className="py-3 flex items-start gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />
            <span className="text-muted-foreground">
              {resumo.indefinidas} nota(s) com direção <strong>indefinida</strong>, fora da receita e da despesa.
            </span>
          </CarboCardContent>
        </CarboCard>
      )}

      {avisoHistorico && (
        <CarboCard>
          <CarboCardContent className="py-3 flex items-start gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />
            <span className="text-muted-foreground">
              Emissão pelo sistema nacional só a partir de{" "}
              <strong className="text-foreground">janeiro de {ANO_INICIO_EMITIDAS}</strong>: não há notas emitidas em {ano} no portal.
            </span>
          </CarboCardContent>
        </CarboCard>
      )}

      <CarboCard>
        <CarboCardContent className="p-0">
          {error ? (
            <ErroDeLeitura erro={error} tentar={refetch} o="as notas" className="m-4" />
          ) : isLoading ? (
            <div className="p-4 space-y-2">
              {Array.from({ length: 8 }).map((_, i) => <CarboSkeleton key={i} className="h-10" />)}
            </div>
          ) : lista.length === 0 ? (
            <CarboEmptyState
              icon={FileSpreadsheet}
              title="Nenhuma nota neste filtro"
            />
          ) : (
            // ⚠️ SEIS colunas, não dez. Com dez a tabela estourava a largura e
            // exigia rolar para ver situação e arquivos — ou seja, o que a
            // pessoa mais precisa ficava fora da primeira olhada.
            //
            // O que foi FUNDIDO, e por quê:
            //   Nº + Emissão        → mesma identidade do documento
            //   Contraparte + Município → quem é e onde
            //   Serviço R$ + Líquido    → o líquido MANDA; o valor do serviço
            //                              só aparece quando DIVERGE
            //   Direção             → deixou de ser coluna: a seta vai colada
            //                          ao valor, que é onde o olho procura
            <CarboTable className="min-w-[960px]">
              <CarboTableHeader>
                <CarboTableRow>
                  {/* A coluna "Nota" carrega número E data, então ela oferece
                      os DOIS critérios — ordenar por número e ordenar por data
                      são perguntas diferentes, e fundi-las perderia uma. */}
                  <CarboTableHead className="w-[118px]">
                    <Ord col="nota">Nº</Ord>
                    <span className="text-muted-foreground mx-1">·</span>
                    <Ord col="data">data</Ord>
                  </CarboTableHead>
                  <CarboTableHead className="w-[260px]">
                    <Ord col="contraparte">
                      {papel === "emitida" ? "Tomador" : papel === "recebida" ? "Prestador" : "Contraparte"}
                    </Ord>
                  </CarboTableHead>
                  <CarboTableHead><Ord col="servico">Serviço</Ord></CarboTableHead>
                  <CarboTableHead className="w-[150px] text-right">
                    <Ord col="valor" fim>Valor</Ord>
                  </CarboTableHead>
                  <CarboTableHead className="w-[150px]"><Ord col="situacao">Situação</Ord></CarboTableHead>
                  <CarboTableHead className="w-[112px]">Arquivos</CarboTableHead>
                </CarboTableRow>
              </CarboTableHeader>
              <CarboTableBody>
                {daPagina.map((n) => {
                  // ⚠️ `valor_servico` e `valor_liquido` continuam SEPARADOS no
                  // dado — divergem em 7 das 697, com R$ 6.541,77 de retenção.
                  // O que mudou é só a APRESENTAÇÃO: mostrar os dois em toda
                  // linha gastava uma coluna inteira para repetir o mesmo
                  // número 690 vezes. Agora o serviço aparece **só quando
                  // difere**, que é exatamente quando ele informa algo.
                  const divergem = num(n.valor_servico) !== num(n.valor_liquido);
                  const receita = n.papel === "emitida";
                  const despesa = n.papel === "recebida";
                  return (
                    <CarboTableRow key={`${n.ambiente}-${n.nsu}`}
                                   className={n.cancelada ? "opacity-60" : undefined}>
                      <CarboTableCell>
                        <div className="font-medium leading-tight">{n.numero ?? "—"}</div>
                        <div className="text-xs text-muted-foreground leading-tight">
                          {fmtData(n.emitida_em)}
                        </div>
                      </CarboTableCell>

                      <CarboTableCell>
                        <div className="truncate max-w-[248px] leading-tight" title={contraparte(n)}>
                          {contraparte(n)}
                        </div>
                        <div className="text-xs text-muted-foreground leading-tight truncate max-w-[248px]">
                          {n.municipio_emissao ?? "—"}
                        </div>
                      </CarboTableCell>

                      <CarboTableCell className="max-w-[320px] truncate"
                                      title={n.descricao ?? n.servico_nacional ?? ""}>
                        {n.descricao ?? n.servico_nacional ?? "—"}
                      </CarboTableCell>

                      {/* A seta diz a direção do dinheiro SEM coluna própria, e
                          fica colada ao número que ela qualifica. */}
                      <CarboTableCell className="text-right">
                        <div className="flex items-center justify-end gap-1 tabular-nums font-medium">
                          {receita && <ArrowUpRight className="h-3.5 w-3.5 text-success shrink-0" />}
                          {despesa && <ArrowDownLeft className="h-3.5 w-3.5 text-warning shrink-0" />}
                          <span title={receita ? "Receita" : despesa ? "Despesa" : "Direção indefinida"}>
                            {fmtBRL(num(n.valor_liquido))}
                          </span>
                        </div>
                        {divergem && (
                          <div className="text-xs text-muted-foreground leading-tight tabular-nums"
                               title={`Retido: ${fmtBRL(num(n.total_retido))}`}>
                            serviço {fmtBRL(num(n.valor_servico))}
                          </div>
                        )}
                      </CarboTableCell>

                      <CarboTableCell>{selo(n)}</CarboTableCell>
                      <CarboTableCell><Arquivos n={n} /></CarboTableCell>
                    </CarboTableRow>
                  );
                })}
              </CarboTableBody>
            </CarboTable>
          )}
        </CarboCardContent>
      </CarboCard>

      {lista.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              {(pgSegura - 1) * tamanho + 1}–{Math.min(pgSegura * tamanho, lista.length)} de{" "}
              <strong className="text-foreground">{lista.length}</strong> notas
            </span>
            <select
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
              value={tamanho}
              onChange={(e) => troca("tamanho", e.target.value)}
            >
              {TAMANHOS.map((t) => <option key={t} value={t}>{t} por página</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <CarboButton size="sm" variant="outline" disabled={pgSegura <= 1}
                         onClick={() => troca("pagina", String(pgSegura - 1))}>
              <ChevronLeft className="h-4 w-4" /> Anterior
            </CarboButton>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              Página {pgSegura} de {paginas}
            </span>
            <CarboButton size="sm" variant="outline" disabled={pgSegura >= paginas}
                         onClick={() => troca("pagina", String(pgSegura + 1))}>
              Próxima <ChevronRight className="h-4 w-4" />
            </CarboButton>
          </div>
        </div>
      )}
    </div>
  );
}
