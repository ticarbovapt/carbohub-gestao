// O que o PÓS-VENDA julga de cada pedido, como a Esteira o mostra.
// A regra mora no banco (`carbo_posvenda`); aqui só se lê e se dá nome.
// Quem lê é o `useAtencaoEsteira` (função `carbo_esteira_atencao`, 20261340).
// IDÊNTICO em admin · mkt · atendimento.
//
// Por que existe (29/12/2026): a Esteira contava 727 "precisam de atenção" por
// regras da TELA e o Pós-venda, 470 pelas do banco. Uma régua só: a do banco.

export type Atencao = "responder" | "agir";
export type Aguardando = "transportadora" | "reenvio" | "cliente";

export interface JulgamentoDoPedido {
  bling_id: number;
  /** transportadora · vencida · cancelada · nao_postado · sem_etiqueta · sem_nf · parado · atrasado */
  problema: string | null;
  atencao: Atencao | null;
  aguardando: Aguardando | null;
  desde: string | null;
  previsao: string | null;
  dias_uteis: number | null;
  transp_em: string | null;
  transp_titulo: string | null;
  transp_problema: string | null;
  trato: string | null;
  caso: string | null;
  reclamou: boolean;
  antiga: boolean;
  respondida: boolean;
  cliente: string | null;
  pedido: string | null;
  canal: string | null;
  etapa: string | null;
}

const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

/** Lista do banco → mapa por pedido. Linha sem pedido fica de fora (`Number(null)` é 0). */
export function mapaDeJulgamentos(lista: unknown): Map<number, JulgamentoDoPedido> {
  const m = new Map<number, JulgamentoDoPedido>();
  if (!Array.isArray(lista)) return m;
  for (const x of lista as Record<string, unknown>[]) {
    const cru = x?.bling_id;
    const id = cru === null || cru === undefined || cru === "" ? NaN : Number(cru);
    if (!Number.isFinite(id) || id === 0) continue;
    const at = txt(x.atencao), ag = txt(x.aguardando);
    const du = x.dias_uteis === null || x.dias_uteis === undefined ? NaN : Number(x.dias_uteis);
    m.set(id, {
      bling_id: id,
      problema: txt(x.problema),
      atencao: at === "responder" || at === "agir" ? at : null,
      aguardando: ag === "transportadora" || ag === "reenvio" || ag === "cliente" ? ag : null,
      desde: txt(x.desde), previsao: txt(x.previsao),
      dias_uteis: Number.isFinite(du) ? du : null,
      transp_em: txt(x.transp_em), transp_titulo: txt(x.transp_titulo), transp_problema: txt(x.transp_problema),
      trato: txt(x.trato), caso: txt(x.caso),
      reclamou: x.reclamou === true, antiga: x.antiga === true, respondida: x.respondida === true,
      cliente: txt(x.cliente), pedido: txt(x.pedido), canal: txt(x.canal), etapa: txt(x.etapa),
    });
  }
  return m;
}

const FINAL = ["reembolsado", "resolvido", "sem_solucao"];

/** O problema da entrega pede alguém (o `problemaPendente` do Pós-venda). */
export function problemaPedeAlguem(j: JulgamentoDoPedido): boolean {
  return !!j.problema && j.caso !== "aberto" && !FINAL.includes(j.trato ?? "") && !j.aguardando;
}

/**
 * Está na fila "Para tratar" do Pós-venda: pede atenção e não é só uma
 * reclamação de mais de 30 dias (essas ficam em "Antigas", fora do número).
 * ⚠️ É o MESMO recorte da tela do Pós-venda (`precisaDeAtencao` sem `ehAntiga`).
 */
export function naFila(j: JulgamentoDoPedido | null | undefined): boolean {
  if (!j || !j.atencao) return false;
  return !(j.reclamou && j.antiga && !problemaPedeAlguem(j));
}

export type MotivoDaFila =
  | "responder" | "transportadora" | "parado" | "nao_saiu" | "atrasado" | "etiqueta" | "reclamacao";

/** Do mais urgente para o menos: é a ordem na coluna e a dos botões. */
export const MOTIVOS_DA_FILA: { id: MotivoDaFila; rotulo: string }[] = [
  { id: "responder", rotulo: "Cliente esperando resposta" },
  { id: "transportadora", rotulo: "Problema na transportadora" },
  { id: "parado", rotulo: "Parado na transportadora" },
  { id: "nao_saiu", rotulo: "Não saiu do CD" },
  { id: "atrasado", rotulo: "Atrasado" },
  { id: "etiqueta", rotulo: "Etiqueta vencida ou cancelada" },
  { id: "reclamacao", rotulo: "Cliente reclamou" },
];

const DO_PROBLEMA: Record<string, MotivoDaFila> = {
  transportadora: "transportadora", parado: "parado", atrasado: "atrasado",
  nao_postado: "nao_saiu", sem_etiqueta: "nao_saiu", sem_nf: "nao_saiu",
  vencida: "etiqueta", cancelada: "etiqueta",
};

/**
 * Por que o pedido está na fila. O cliente esperando resposta vem primeiro
 * (o prazo dele corre); depois o problema da entrega; por fim a reclamação
 * que já foi respondida e ainda pede uma ação.
 */
export function motivoDaFila(j: JulgamentoDoPedido | null | undefined): MotivoDaFila | null {
  if (!j || !naFila(j)) return null;
  if (j.atencao === "responder") return "responder";
  if (problemaPedeAlguem(j)) return DO_PROBLEMA[j.problema ?? ""] ?? "transportadora";
  return "reclamacao";
}

export function pesoDoMotivo(m: MotivoDaFila | null): number {
  const i = MOTIVOS_DA_FILA.findIndex((x) => x.id === m);
  return i < 0 ? MOTIVOS_DA_FILA.length : i;
}

const dia = (iso: string | null) => {
  if (!iso) return null;
  // Data pura ("2026-12-24") é lida ao meio-dia, para não voltar um dia.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
};
const diasDesde = (iso: string | null, agora: number) => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.floor((agora - t) / 86_400_000)) : null;
};

export interface AlertaDoJulgamento { nivel: "erro" | "aviso"; texto: string; dica?: string; tipo: "cliente" | "entrega" | "espera" }

/** O texto do problema da entrega, com o número que o explica. */
export function textoDoProblema(j: JulgamentoDoPedido, agora = Date.now()): string {
  const du = j.dias_uteis !== null ? ` · ${j.dias_uteis} dias úteis` : "";
  switch (j.problema) {
    case "parado": {
      const d = diasDesde(j.transp_em, agora);
      return d !== null ? `parado na transportadora há ${d}d` : "parado na transportadora";
    }
    case "atrasado": { const p = dia(j.previsao); return p ? `atrasado · previa ${p}` : "atrasado"; }
    case "nao_postado": return `não coletado${du}`;
    case "sem_etiqueta": return `sem etiqueta${du}`;
    case "sem_nf": return `sem nota${du}`;
    case "vencida": return "etiqueta vencida";
    case "cancelada": return "etiqueta cancelada";
    default: return "problema na transportadora";
  }
}

const ESPERA: Record<Aguardando, string> = {
  transportadora: "aguardando a transportadora",
  reenvio: "reenvio em andamento",
  cliente: "aguardando o cliente",
};

/**
 * Os alertas do card pelo julgamento do Pós-venda, do mais grave para o menos.
 * `textoTransp` é o nome do problema quando a transportadora o registrou
 * ("avaria · 23/12"); sem ele, o texto genérico.
 */
export function alertasDoJulgamento(
  j: JulgamentoDoPedido | null | undefined, textoTransp?: string | null, agora = Date.now(),
): AlertaDoJulgamento[] {
  if (!j) return [];
  const a: AlertaDoJulgamento[] = [];
  const fila = naFila(j);
  if (fila && j.atencao === "responder") a.push({ nivel: "erro", texto: "cliente esperando resposta", tipo: "cliente" });
  if (fila && problemaPedeAlguem(j)) {
    const texto = j.problema === "transportadora" && textoTransp ? textoTransp : textoDoProblema(j, agora);
    a.push({ nivel: "erro", texto, dica: j.transp_titulo ?? undefined, tipo: "entrega" });
  }
  if (fila && j.atencao === "agir" && j.reclamou && !problemaPedeAlguem(j))
    a.push({ nivel: "erro", texto: "cliente reclamou", tipo: "cliente" });
  if (j.aguardando) {
    const oque = j.problema === "transportadora" && textoTransp ? textoTransp.split(" · ")[0] : null;
    a.push({ nivel: "aviso", texto: oque ? `${oque} · ${ESPERA[j.aguardando]}` : ESPERA[j.aguardando], tipo: "espera" });
  }
  return a;
}

/** Quantos na fila por motivo, na ordem dos botões; motivo sem ninguém não aparece. */
export function contarPorMotivo(js: Iterable<JulgamentoDoPedido>): { motivo: MotivoDaFila; rotulo: string; n: number }[] {
  const c = new Map<MotivoDaFila, number>();
  for (const j of js) { const m = motivoDaFila(j); if (m) c.set(m, (c.get(m) ?? 0) + 1); }
  return MOTIVOS_DA_FILA.filter((m) => c.has(m.id)).map((m) => ({ motivo: m.id, rotulo: m.rotulo, n: c.get(m.id)! }));
}
