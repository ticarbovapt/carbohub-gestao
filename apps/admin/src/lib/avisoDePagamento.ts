/**
 * Coluna "Pago" da Esteira: o aviso "recebemos o seu pagamento" de cada pedido
 * (`carbo_pagamento_aviso_situacao`, 20261353). Regras PURAS; IDÊNTICO em
 * admin · mkt · atendimento. Teste em `src/test/esteira/avisoDePagamento.test.ts`.
 *
 * ⚠️ Só as lojas próprias recebem este aviso (PayT e Nuvemshop). Nos outros
 * canais quem fala com o comprador é a plataforma: o card não mostra nada.
 */

export type SituacaoDoAviso =
  | "lido" | "entregue" | "enviado" | "falhou" | "ignorado" | "na_fila"
  | "sem_telefone" | "desligado" | "antes_de_ligar" | "nao_enviado" | "sem_registro";

export interface AvisoDePagamento {
  situacao: SituacaoDoAviso;
  em: string | null;
  motivo: string | null;
  codigo: number | null;
}

export interface PedidoDoPago { platform: string; pedido: string }

const SITUACOES: SituacaoDoAviso[] = [
  "lido", "entregue", "enviado", "falhou", "ignorado", "na_fila",
  "sem_telefone", "desligado", "antes_de_ligar", "nao_enviado", "sem_registro",
];

export const recebeAvisoDePagamento = (platform: string) => platform === "payt" || platform === "nuvemshop";

export const chaveDoAvisoDePagamento = (platform: string, pedido: string) => `${platform}:${pedido}`;

/** Os pedidos a perguntar ao banco: só as lojas próprias, sem repetir, em ordem estável. */
export function pedidosParaPerguntar(linhas: { platform: string; pedido_loja: string }[]): PedidoDoPago[] {
  const vistos = new Set<string>();
  const saida: PedidoDoPago[] = [];
  for (const l of linhas) {
    if (!recebeAvisoDePagamento(l.platform) || !l.pedido_loja) continue;
    const k = chaveDoAvisoDePagamento(l.platform, l.pedido_loja);
    if (vistos.has(k)) continue;
    vistos.add(k);
    saida.push({ platform: l.platform, pedido: l.pedido_loja });
  }
  return saida.sort((a, b) => chaveDoAvisoDePagamento(a.platform, a.pedido).localeCompare(chaveDoAvisoDePagamento(b.platform, b.pedido)));
}

/** A resposta do banco, por pedido. Situação desconhecida fica de fora (o card não inventa). */
export function lerAvisosDePagamento(data: unknown): Map<string, AvisoDePagamento> {
  const mapa = new Map<string, AvisoDePagamento>();
  const itens = (data as { itens?: unknown } | null)?.itens;
  if (!Array.isArray(itens)) return mapa;
  for (const x of itens as Record<string, unknown>[]) {
    const platform = typeof x?.platform === "string" ? x.platform : null;
    const pedido = typeof x?.pedido === "string" ? x.pedido : null;
    const situacao = SITUACOES.find((s) => s === x?.situacao);
    if (!platform || !pedido || !situacao) continue;
    mapa.set(chaveDoAvisoDePagamento(platform, pedido), {
      situacao,
      em: typeof x.em === "string" ? x.em : null,
      motivo: typeof x.motivo === "string" && x.motivo.trim() ? x.motivo.trim() : null,
      codigo: typeof x.codigo === "number" ? x.codigo : null,
    });
  }
  return mapa;
}

export interface EtiquetaDoAviso {
  texto: string;
  tom: "ok" | "espera" | "erro" | "neutro";
  /** O porquê, para quem passa o mouse. */
  dica?: string;
}

/** O que o card do Pago diz do aviso. `null` = nada a dizer. */
export function etiquetaDoAviso(a: AvisoDePagamento | undefined): EtiquetaDoAviso | null {
  if (!a) return null;
  switch (a.situacao) {
    case "lido":     return { texto: "pagamento avisado · lido", tom: "ok" };
    case "entregue": return { texto: "pagamento avisado · entregue", tom: "ok" };
    case "enviado":  return { texto: "pagamento avisado", tom: "ok" };
    case "falhou":
      return { texto: "aviso de pagamento falhou", tom: "erro",
               dica: a.motivo ?? (a.codigo ? `código ${a.codigo}` : undefined) };
    case "na_fila":  return { texto: "aviso de pagamento na fila", tom: "espera", dica: a.motivo ?? undefined };
    case "ignorado": return { texto: "sem aviso de pagamento", tom: "neutro", dica: a.motivo ?? undefined };
    case "sem_telefone":   return { texto: "sem aviso de pagamento", tom: "neutro", dica: "sem telefone" };
    case "desligado":      return { texto: "sem aviso de pagamento", tom: "neutro", dica: "aviso desligado" };
    case "antes_de_ligar": return { texto: "sem aviso de pagamento", tom: "neutro", dica: "compra de antes de o aviso ser ligado" };
    case "nao_enviado":    return { texto: "sem aviso de pagamento", tom: "neutro", dica: "fora do prazo do aviso" };
    default: return null;
  }
}
