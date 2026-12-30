/**
 * Este pedido já tem (ou teve) atendimento? (20261347)
 *
 * O banco (`carbo_esteira_atendimentos`) devolve a conversa de WhatsApp do
 * telefone do pedido, com a situação que as Conversas mostram, e o último caso
 * de pós-venda. Aqui isso vira UMA linha para o card. Só leitura.
 */
export interface ConversaDoPedido {
  numero_id: string;
  numero: string | null;
  wa_id: string;
  /** aberto (o cliente espera resposta) · em_atendimento · aguardando · resolvido · null */
  status: string | null;
  responsavel: string | null;
  cliente_em: string | null;
  resposta_em: string | null;
}
export interface CasoDoPedido {
  status: string;
  tipo: string | null;
  desfecho: string | null;
  aberto_em: string | null;
  encerrado_em: string | null;
}
export interface AtendimentoDoPedido {
  bling_id: number;
  conversa: ConversaDoPedido | null;
  caso: CasoDoPedido | null;
}

const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export function mapaDeAtendimentos(lista: unknown): Map<number, AtendimentoDoPedido> {
  const m = new Map<number, AtendimentoDoPedido>();
  if (!Array.isArray(lista)) return m;
  for (const x of lista as Array<Record<string, any>>) {
    const id = Number(x?.bling_id);
    if (!Number.isFinite(id)) continue;
    const c = x.conversa, k = x.caso;
    m.set(id, {
      bling_id: id,
      conversa: c && txt(c.wa_id) && txt(c.numero_id) ? {
        numero_id: String(c.numero_id), numero: txt(c.numero), wa_id: String(c.wa_id),
        status: txt(c.status), responsavel: txt(c.responsavel),
        cliente_em: txt(c.cliente_em), resposta_em: txt(c.resposta_em),
      } : null,
      caso: k && txt(k.status) ? {
        status: String(k.status), tipo: txt(k.tipo), desfecho: txt(k.desfecho),
        aberto_em: txt(k.aberto_em), encerrado_em: txt(k.encerrado_em),
      } : null,
    });
  }
  return m;
}

/** "há 3 h", "há 2 d", "agora". */
export function haQuanto(iso: string | null, agora = Date.now()): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  const min = Math.max(0, Math.floor((agora - t) / 60_000));
  if (min < 2) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 48 * 60) return `há ${Math.floor(min / 60)} h`;
  return `há ${Math.floor(min / 1440)} d`;
}

const dia = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
};

const primeiroNome = (n: string | null) => (n ? n.trim().split(/\s+/)[0] : null);

const DESFECHO: Record<string, string> = {
  troca: "troca", reenvio: "reenvio", reembolso_integral: "reembolso", reembolso_parcial: "reembolso parcial",
  reembolso_fora: "reembolso", resolvido: "resolvido", recusado: "recusado", sem_retorno: "sem retorno do cliente",
  sem_solucao: "sem solução", cancelado: "cancelado",
};

export type NivelDoAtendimento = "espera" | "andando" | "passado" | "nenhum";
export interface ResumoDoAtendimento { nivel: NivelDoAtendimento; texto: string }

/**
 * A linha do card. A ordem é a urgência: o cliente esperando resposta vem
 * antes de tudo; depois o que está andando (conversa ou caso); depois o que já
 * passou; e, por fim, "sem atendimento" — a ausência também aparece.
 */
export function resumoDoAtendimento(a: AtendimentoDoPedido | null | undefined, agora = Date.now()): ResumoDoAtendimento {
  const c = a?.conversa ?? null, k = a?.caso ?? null;
  const com = (n: string | null) => (primeiroNome(n) ? ` · ${primeiroNome(n)}` : "");

  if (c?.status === "aberto") {
    const quando = haQuanto(c.cliente_em, agora);
    return { nivel: "espera", texto: `cliente esperando${quando ? ` ${quando}` : " resposta"}${com(c.responsavel)}` };
  }
  if (k?.status === "aberto") {
    return { nivel: "andando", texto: `caso aberto${dia(k.aberto_em) ? ` em ${dia(k.aberto_em)}` : ""}` };
  }
  if (c?.status === "em_atendimento") {
    return { nivel: "andando", texto: `em atendimento${com(c.responsavel)}` };
  }
  if (c?.status === "aguardando") {
    return { nivel: "andando", texto: `aguardando o cliente${com(c.responsavel)}` };
  }
  if (c?.status === "resolvido") {
    const quando = dia(c.resposta_em ?? c.cliente_em);
    return { nivel: "passado", texto: `já atendido${com(c.responsavel)}${quando ? ` · ${quando}` : ""}` };
  }
  if (k) {
    const como = DESFECHO[k.desfecho ?? ""] ?? k.desfecho ?? "encerrado";
    return { nivel: "passado", texto: `caso encerrado: ${como}${dia(k.encerrado_em) ? ` · ${dia(k.encerrado_em)}` : ""}` };
  }
  if (c) {
    const quando = dia(c.cliente_em ?? c.resposta_em);
    return { nivel: "passado", texto: `já conversou${quando ? ` em ${quando}` : ""}` };
  }
  return { nivel: "nenhum", texto: "sem atendimento" };
}

/** O endereço da conversa no Carbo Atendimento. */
export function linkDaConversa(c: ConversaDoPedido): string {
  return `https://atendimento.carbohub.com.br/conversas?numero=${encodeURIComponent(c.numero_id)}&de=${encodeURIComponent(c.wa_id)}`;
}
