// O problema que a TRANSPORTADORA registrou num pedido (avaria, extravio,
// devolução…), como a Esteira o mostra. Regras PURAS; quem lê o banco é o
// `useProblemasTransp` (função `carbo_esteira_problemas_transp`, 20261338).
// IDÊNTICO em admin · mkt · atendimento.

export type EstadoDoProblema = "pendente" | "em_tratamento" | "resolvido";

export interface ProblemaTransp {
  bling_id: number;
  problema: string;
  titulo: string | null;
  em: string | null;
  situacao: string | null;
  ultimo_titulo: string | null;
  ultimo_em: string | null;
  lido_em: string | null;
  estado: EstadoDoProblema;
  porque: string | null;
}

const ROTULO: Record<string, string> = {
  avaria: "Avaria",
  extravio: "Extravio",
  devolucao: "Devolução ao remetente",
  recusado: "Recusado na entrega",
  apreensao: "Apreendido",
  entrega_falhou: "Entrega não efetuada",
  entrega_parcial: "Entrega parcial",
  coleta: "Coleta não efetuada",
  etiqueta_expirada: "Etiqueta expirou",
  outro: "Problema na transportadora",
};

/** O nome do problema; tipo que a lista não conhece vira o nome genérico. */
export function rotuloDoProblema(problema: string | null | undefined): string {
  return ROTULO[String(problema ?? "")] ?? ROTULO.outro;
}

const PORQUE: Record<string, string> = {
  caso_aberto: "caso aberto no Pós-venda",
  reenvio: "reenvio no quadro",
  em_contato: "em contato com o cliente",
  reenviado: "reenviado",
  aguardando_transportadora: "aguardando a transportadora",
  reembolsado: "reembolsado",
  resolvido: "resolvido",
  sem_solucao: "sem solução",
};

/** Por que o problema está em tratamento ou resolvido, em palavras da tela. */
export function porqueDoProblema(porque: string | null | undefined): string | null {
  const p = String(porque ?? "");
  return p ? (PORQUE[p] ?? null) : null;
}

/** Os mais graves primeiro: é a ordem dentro da coluna e a dos botões. */
export const ORDEM_DO_PROBLEMA = [
  "avaria", "extravio", "devolucao", "recusado", "apreensao",
  "entrega_falhou", "entrega_parcial", "coleta", "etiqueta_expirada", "outro",
] as const;

export function pesoDoProblema(problema: string | null | undefined): number {
  const i = (ORDEM_DO_PROBLEMA as readonly string[]).indexOf(String(problema ?? ""));
  return i < 0 ? ORDEM_DO_PROBLEMA.length : i;
}

/** Problema que ninguém pegou ainda: é o que pede gente. */
export function problemaPendente(p: ProblemaTransp | null | undefined): boolean {
  return !!p && p.estado === "pendente";
}

const dia = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
};

export interface AlertaDoProblema { nivel: "erro" | "aviso"; texto: string; dica: string }

/**
 * O alerta do card. Pendente é vermelho; em tratamento é âmbar e diz com quem
 * está; resolvido não é alerta (o card não precisa de ninguém).
 */
export function alertaDoProblema(p: ProblemaTransp | null | undefined): AlertaDoProblema | null {
  if (!p || p.estado === "resolvido") return null;
  const nome = rotuloDoProblema(p.problema);
  const quando = dia(p.em);
  const dica = [p.titulo, quando ? `registrado pela transportadora em ${quando}` : "registrado pela transportadora"]
    .filter(Boolean).join(" · ");
  if (p.estado === "em_tratamento") {
    const com = porqueDoProblema(p.porque);
    return { nivel: "aviso", texto: `${nome.toLowerCase()} · ${com ?? "em tratamento"}`, dica };
  }
  return { nivel: "erro", texto: quando ? `${nome.toLowerCase()} · ${quando}` : nome.toLowerCase(), dica };
}

/** Lista do banco → mapa por pedido. Linha sem pedido ou sem problema é descartada. */
export function mapaDeProblemas(lista: unknown): Map<number, ProblemaTransp> {
  const m = new Map<number, ProblemaTransp>();
  if (!Array.isArray(lista)) return m;
  for (const x of lista as Record<string, unknown>[]) {
    // ⚠️ `Number(null)` é 0: pedido sem número não pode virar o "pedido 0".
    const cru = x?.bling_id;
    const id = cru === null || cru === undefined || cru === "" ? NaN : Number(cru);
    const problema = String(x?.problema ?? "");
    if (!Number.isFinite(id) || id === 0 || !problema) continue;
    const estado = String(x?.estado ?? "pendente");
    m.set(id, {
      bling_id: id, problema,
      titulo: (x.titulo as string) ?? null, em: (x.em as string) ?? null,
      situacao: (x.situacao as string) ?? null,
      ultimo_titulo: (x.ultimo_titulo as string) ?? null, ultimo_em: (x.ultimo_em as string) ?? null,
      lido_em: (x.lido_em as string) ?? null,
      estado: estado === "resolvido" || estado === "em_tratamento" ? estado : "pendente",
      porque: (x.porque as string) ?? null,
    });
  }
  return m;
}

/** Quantos pendentes de cada tipo, do mais grave para o menos (para os botões). */
export function contarPendentes(ps: Iterable<ProblemaTransp>): { problema: string; n: number }[] {
  const c = new Map<string, number>();
  for (const p of ps) if (p.estado === "pendente") c.set(p.problema, (c.get(p.problema) ?? 0) + 1);
  return [...c.entries()].map(([problema, n]) => ({ problema, n }))
    .sort((a, b) => pesoDoProblema(a.problema) - pesoDoProblema(b.problema));
}
