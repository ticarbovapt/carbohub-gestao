// Regras PURAS do quadro de Reenvios (Esteira do On-line, `?quadro=reenvios`).
// IDÊNTICO em admin · mkt · atendimento. Quem decide a coluna é o BANCO
// (`carbo_reenvios_quadro`, migração 20261327); aqui só rótulo, busca e conta.
// Teste: `src/test/esteira/reenvios.test.ts`.

export type ColunaReenvio = "aguardando" | "etiqueta" | "em_transito" | "problema" | "entregue" | "nao_enviar";

export interface Reenvio {
  id: string;
  bling_id: number;
  coluna: ColunaReenvio;
  /** Por que está em "Com problema": avaria, extravio, devolucao, atrasado, parado, etiqueta_vencida… */
  alerta: string | null;
  alerta_titulo: string | null;
  origem: "caso" | "tratativa" | "melhor_envio" | "manual";
  motivo: string | null;
  observacao: string | null;
  criado_em: string;
  pedido: string | null;
  canal: string | null;
  cliente: string | null;
  cliente_fone: string | null;
  cidade: string | null;
  uf: string | null;
  data_pedido: string | null;
  me_id: string | null;
  vinculo: "codigo" | "mesmo_pedido" | "documento" | "manual" | null;
  rastreio_digitado: string | null;
  codigo: string | null;
  transportadora: string | null;
  url_rastreio: string | null;
  etiqueta_em: string | null;
  /** O que o MELHOR ENVIO diz da etiqueta ligada (20261328): rascunho, pago, gerado, postado… */
  etiqueta_situacao?: string | null;
  protocolo?: string | null;
  gerado_em?: string | null;
  /** Quando a nossa cópia do Melhor Envio conferiu esta etiqueta pela última vez. */
  conferido_me_em?: string | null;
  postado_em: string | null;
  entregue_em: string | null;
  previsao: string | null;
  ultimo_titulo: string | null;
  ultimo_em: string | null;
  ultimo_local: string | null;
  consultado_em: string | null;
  nao_enviar_em: string | null;
  nao_enviar_motivo: string | null;
  caso: { id: string; tipo: string; status: string; passo: string; desfecho: string | null } | null;
  /** O mesmo pedido tem reembolso decidido (trava de duplicidade). */
  reembolso: string | null;
}

export const COLUNAS_REENVIO: { key: ColunaReenvio; label: string; color: string }[] = [
  { key: "aguardando", label: "Aguardando etiqueta", color: "#f59e0b" },
  { key: "etiqueta", label: "Etiqueta gerada", color: "#6366f1" },
  { key: "em_transito", label: "Em trânsito", color: "#0ea5e9" },
  { key: "problema", label: "Com problema", color: "#ef4444" },
  { key: "entregue", label: "Entregue", color: "#10b981" },
];
// A coluna recolhida: o que uma pessoa tirou do quadro, com o motivo. Antes da
// postagem é "não enviar"; depois dela é "encerrado" (o pacote saiu e o caso se
// resolveu de outro jeito: devolução pedida por nós, reembolso, acordo).
export const COLUNA_NAO_ENVIAR = { key: "nao_enviar" as const, label: "Encerrados", color: "#94a3b8" };

/** Dá para tirar do quadro: ainda não entregue e ainda não encerrado. */
export function podeEncerrar(r: Reenvio): boolean {
  return !r.nao_enviar_em && r.coluna !== "entregue" && r.coluna !== "nao_enviar";
}
/** O reenvio já foi postado: tirar do quadro é ENCERRAR, não "não enviar". */
export const jaFoiPostado = (r: Reenvio) => !!r.postado_em;

const ALERTA: Record<string, string> = {
  avaria: "Avaria", extravio: "Extravio", apreensao: "Apreensão", recusado: "Recusado",
  devolucao: "Devolvido ao remetente", coleta: "Problema na coleta", etiqueta_expirada: "Etiqueta expirada",
  entrega_falhou: "Entrega não realizada", entrega_parcial: "Entrega parcial", outro: "Problema na transportadora",
  atrasado: "Atrasado", parado: "Parado", etiqueta_cancelada: "Etiqueta cancelada", etiqueta_vencida: "Etiqueta vencida",
};
export const rotuloDoAlerta = (a: string | null | undefined) => (a ? ALERTA[a] ?? a : "");

const MOTIVO: Record<string, string> = {
  faltante: "Faltou item", avaria: "Avaria", defeito: "Defeito", errado: "Produto errado",
  arrependimento: "Arrependimento", nao_recebeu: "Não recebeu", nao_recebido: "Não recebeu", atraso: "Atraso", devolvido: "Devolvido ao remetente",
  compensacao: "Compensação", outro: "Outro",
};
/** O motivo do reenvio: o tipo do caso por extenso, ou o que foi escrito à mão. */
export const rotuloDoMotivo = (m: string | null | undefined) => (m ? MOTIVO[m] ?? m : "");

export const ROTULO_ORIGEM: Record<Reenvio["origem"], string> = {
  caso: "Caso de pós-venda", tratativa: "Marcado como reenviado", melhor_envio: "Segunda etiqueta no Melhor Envio", manual: "Lançado à mão",
};
export const ROTULO_VINCULO: Record<NonNullable<Reenvio["vinculo"]>, string> = {
  codigo: "pelo código digitado", mesmo_pedido: "segunda etiqueta do pedido", documento: "pelo CPF/CNPJ", manual: "escolhida à mão",
};

const ROTULO_ETIQUETA: Record<string, string> = {
  rascunho: "No carrinho", pago: "Paga, ainda não gerada", gerado: "Gerada", postado: "Postada",
  entregue: "Entregue", vencido: "Vencida", cancelado: "Cancelada",
};
/** A situação da etiqueta como o Melhor Envio a informa. Desconhecida sai como veio. */
export function rotuloDaEtiqueta(situacao: string | null | undefined): string | null {
  if (!situacao) return null;
  return ROTULO_ETIQUETA[situacao] ?? situacao;
}

/**
 * O reenvio tem etiqueta e ninguém (nem o Melhor Envio, nem a transportadora)
 * registrou a postagem: é o que a coluna "Etiqueta gerada" mostra.
 */
export function semPostagem(r: Reenvio): boolean {
  return r.coluna === "etiqueta" && !!r.me_id && !r.postado_em;
}

const semAcento = (s: string) => s.normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** A busca do quadro: nome, pedido, rastreio, cidade ou telefone (só dígitos). */
export function reenvioCasaBusca(r: Reenvio, termo: string): boolean {
  const t = semAcento(termo.trim());
  if (!t) return true;
  const texto = semAcento([r.cliente, r.pedido, r.codigo, r.rastreio_digitado, r.cidade, r.transportadora, r.observacao].filter(Boolean).join(" "));
  if (texto.includes(t)) return true;
  const d = t.replace(/\D/g, "");
  return d.length >= 4 && (r.cliente_fone ?? "").replace(/\D/g, "").includes(d);
}

const diaEmBrasilia = (quando: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(quando);
/** Dias inteiros de um dia (AAAA-MM-DD ou instante) até hoje, pelo calendário de Brasília. */
export function diasCorridos(iso: string | null | undefined, agora: Date = new Date()): number | null {
  if (!iso) return null;
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : Number.isNaN(new Date(iso).getTime()) ? null : diaEmBrasilia(new Date(iso));
  if (!dia) return null;
  return Math.round((Date.parse(`${diaEmBrasilia(agora)}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 86_400_000);
}

/** Há quantos dias o problema dura: atraso conta da previsão; parado, do último evento. */
export function diasDoProblema(r: Reenvio, agora: Date = new Date()): number | null {
  const d = r.alerta === "atrasado" ? diasCorridos(r.previsao, agora)
    : r.alerta === "parado" ? diasCorridos(r.ultimo_em ?? r.postado_em, agora) : null;
  return d != null && d > 0 ? d : null;
}

/** O problema do reenvio numa frase curta: "Atrasado 6 dias", "Parado há 19 dias", "Avaria". */
export function problemaDoReenvio(r: Reenvio, agora: Date = new Date()): string {
  if (!r.alerta) return "";
  const d = diasDoProblema(r, agora);
  if (r.alerta === "atrasado" && d) return `Atrasado ${d} ${d === 1 ? "dia" : "dias"}`;
  if (r.alerta === "parado" && d) return `Parado há ${d} ${d === 1 ? "dia" : "dias"}`;
  return rotuloDoAlerta(r.alerta);
}

// O que pede ação primeiro: o que a transportadora acusou, depois a etiqueta
// morta, depois o atraso e por último o pacote sem evento.
const ORDEM_DO_PROBLEMA = ["extravio", "avaria", "devolucao", "recusado", "apreensao", "entrega_falhou", "entrega_parcial", "coleta",
  "etiqueta_cancelada", "etiqueta_vencida", "etiqueta_expirada", "outro", "atrasado", "parado"];
const pesoDoProblema = (a: string | null) => { const i = ORDEM_DO_PROBLEMA.indexOf(a ?? ""); return i < 0 ? ORDEM_DO_PROBLEMA.length : i; };

/** Os tipos de problema que existem no quadro agora, com a contagem (para filtrar num clique). */
export function problemasDoQuadro(itens: Reenvio[]): { alerta: string; rotulo: string; n: number }[] {
  const m = new Map<string, number>();
  for (const r of itens) if (r.coluna === "problema" && r.alerta) m.set(r.alerta, (m.get(r.alerta) ?? 0) + 1);
  return [...m].map(([alerta, n]) => ({ alerta, rotulo: rotuloDoAlerta(alerta), n }))
    .sort((a, b) => pesoDoProblema(a.alerta) - pesoDoProblema(b.alerta));
}

export function porColunaDeReenvio(itens: Reenvio[], agora: Date = new Date()): Map<ColunaReenvio, Reenvio[]> {
  const m = new Map<ColunaReenvio, Reenvio[]>();
  for (const r of itens) {
    const lista = m.get(r.coluna);
    if (lista) lista.push(r); else m.set(r.coluna, [r]);
  }
  // Quem espera há mais tempo primeiro; entregue, o mais recente primeiro; com
  // problema, o mais grave e, dentro dele, o que dura há mais dias.
  for (const [col, lista] of m) {
    lista.sort((a, b) => (col === "entregue"
      ? String(b.entregue_em ?? b.criado_em).localeCompare(String(a.entregue_em ?? a.criado_em))
      : col === "problema"
        ? pesoDoProblema(a.alerta) - pesoDoProblema(b.alerta)
          || (diasDoProblema(b, agora) ?? 0) - (diasDoProblema(a, agora) ?? 0)
          || String(a.criado_em).localeCompare(String(b.criado_em))
        : String(a.criado_em).localeCompare(String(b.criado_em))));
  }
  return m;
}

export interface ResumoReenvios { abertos: number; semEtiqueta: number; comProblema: number; entregues: number; comReembolso: number }
export function resumoDosReenvios(itens: Reenvio[]): ResumoReenvios {
  const vivos = itens.filter((r) => r.coluna !== "nao_enviar");
  return {
    abertos: vivos.filter((r) => r.coluna !== "entregue").length,
    semEtiqueta: vivos.filter((r) => r.coluna === "aguardando").length,
    comProblema: vivos.filter((r) => r.coluna === "problema").length,
    entregues: vivos.filter((r) => r.coluna === "entregue").length,
    // Reenvio que ainda vai sair e o pedido já tem reembolso: alguém precisa olhar.
    comReembolso: vivos.filter((r) => r.reembolso && (r.coluna === "aguardando" || r.coluna === "etiqueta")).length,
  };
}

/** Dias inteiros entre um instante e agora (nunca negativo). */
export function diasDesde(iso: string | null | undefined, agora: Date = new Date()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((agora.getTime() - t) / 86_400_000));
}
