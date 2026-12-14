import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// ─────────────────────────────────────────────────────────────────────────────
// Caixas e Bancos (20261274). Quem fala com o Bling é a função `fin-caixas`;
// a lista sai do espelho (`fin_caixas_lista`, jsonb paginada, com o saldo de
// cada linha). "Ao vivo" = a tela pede à função que RELEIA no Bling o período e
// a conta que ela mostra (ao abrir, a cada 2 min e ao voltar à aba) e então
// relê o espelho.
// ⚠️ A API do Bling não tem saldo: o saldo é a soma do espelho, e só vale com o
// histórico lido (`historico.completo`) — a tela diz quando ainda não está.
// ─────────────────────────────────────────────────────────────────────────────

export type ContaBling = 1 | 2;
export type TipoMov = "todos" | "entradas" | "saidas";

export interface ContaFinanceira { id: number; nome: string; tipo: string | null }
export interface Lancamento {
  bling_id: number;
  data: string;
  competencia: string | null;
  deb_cred: "D" | "C";
  valor: number;
  historico: string | null;
  categoria: string | null;
  categoria_id: number | null;
  contato_id?: number | null;
  contato_nome: string | null;
  contato_doc: string | null;
  conta_financeira: string | null;
  conta_financeira_id: number | null;
  origem_tipo: string | null;
  transferencia: boolean | null;
  saldo_apos: number;
  com_detalhe: boolean;
  par_transferencia?: boolean;
}
export interface ListaCaixas {
  itens: Lancamento[];
  total: number;
  resumo: { saldo_inicial: number; entradas: number; saidas: number; saldo_final: number; quantidade: number; saldo_atual: number };
  historico: { completo: boolean; lido_desde: string | null; ultima_ok: string | null; ultimo_erro: string | null };
}

const db = supabase as unknown as { rpc: (fn: string, args?: any) => any; from: (t: string) => any };

/** Nunca lança: devolve `ok: false` com a mensagem que a tela deve mostrar. */
export async function chamarCaixas<T = Record<string, unknown>>(
  acao: string, conta: ContaBling, corpo: Record<string, unknown> = {},
): Promise<{ ok: boolean; mensagem?: string; pulado?: string } & Partial<T>> {
  try {
    const { data, error } = await supabase.functions.invoke("fin-caixas", { body: { acao, conta, ...corpo } });
    if (error) {
      // `functions.invoke` em não-2xx só diz "non-2xx status code": o motivo está no CORPO.
      let msg = error.message;
      let pulado: string | undefined;
      try {
        const c = await (error as any).context?.json?.();
        if (c?.mensagem || c?.erro) msg = c.mensagem ?? c.erro;
        pulado = c?.pulado;
      } catch { /* mantém a genérica */ }
      return { ok: false, mensagem: msg, pulado } as any;
    }
    return data as any;
  } catch (e) {
    return { ok: false, mensagem: e instanceof Error ? e.message : String(e) } as any;
  }
}

export function useContasFinanceiras(conta: ContaBling, ligado = true) {
  return useQuery({
    queryKey: ["caixas-contas", conta],
    enabled: ligado,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<ContaFinanceira[]> => {
      const r = await chamarCaixas<{ contas: ContaFinanceira[] }>("contas", conta);
      if (!r.ok) throw new Error(r.mensagem ?? "Não foi possível ler as contas do Bling.");
      return r.contas ?? [];
    },
  });
}

export function useCaixasConfig() {
  return useQuery({
    queryKey: ["fin_caixas_config"],
    staleTime: 60_000,
    queryFn: async (): Promise<Record<ContaBling, boolean>> => {
      const { data, error } = await db.from("fin_caixas_config").select("conta, escrita_ativa");
      const ligado: Record<ContaBling, boolean> = { 1: false, 2: false };
      if (error || !data) return ligado;
      for (const r of data as { conta: number; escrita_ativa: boolean }[]) {
        if (r.conta === 1 || r.conta === 2) ligado[r.conta] = !!r.escrita_ativa;
      }
      return ligado;
    },
  });
}

/**
 * Relê o período no Bling. A lista é relida quando termina (com mudança ou não),
 * então o que a pessoa vê é sempre o que o Bling disse por último.
 */
export function useSincronizarCaixas(conta: ContaBling, cf: number | null, de: string, ate: string) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["caixas-sincronizar", conta, cf, de, ate],
    enabled: !!cf && !!de && !!ate,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    retry: false,
    queryFn: async () => {
      const r = await chamarCaixas<{ lidos: number; completa: boolean; em: string }>("sincronizar", conta,
        { contaFinanceiraId: cf, de, ate });
      if (!r.ok) throw new Error(r.mensagem ?? "Não foi possível ler o Bling.");
      return { lidos: r.lidos ?? 0, completa: r.completa ?? false, em: r.em ?? new Date().toISOString() };
    },
  });
  useEffect(() => {
    if (q.dataUpdatedAt) qc.invalidateQueries({ queryKey: ["caixas-lista", conta] });
  }, [q.dataUpdatedAt, conta, qc]);
  return q;
}

export function useListaCaixas(conta: ContaBling, cf: number | null, de: string, ate: string,
  tipo: TipoMov, busca: string, pagina: number, porPagina: number) {
  return useQuery({
    queryKey: ["caixas-lista", conta, cf, de, ate, tipo, busca, pagina, porPagina],
    enabled: !!cf && !!de && !!ate,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<ListaCaixas> => {
      const { data, error } = await db.rpc("fin_caixas_lista", {
        p_conta: conta, p_cf: cf, p_de: de, p_ate: ate, p_tipo: tipo, p_busca: busca.trim() || null,
        p_limite: porPagina, p_offset: pagina * porPagina,
      });
      if (error) throw error;
      return data as ListaCaixas;
    },
  });
}

export interface CategoriaCaixa { id: number; nome: string; tipo: number | null }
export function useCategoriasCaixa(conta: ContaBling, ligado: boolean) {
  return useQuery({
    queryKey: ["caixas-categorias", conta],
    enabled: ligado,
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<CategoriaCaixa[]> => {
      const r = await chamarCaixas<{ categorias: CategoriaCaixa[] }>("cadastros", conta);
      if (!r.ok) throw new Error(r.mensagem ?? "Não foi possível ler as categorias do Bling.");
      return r.categorias ?? [];
    },
  });
}

export interface ContatoBling { bling_id: number; nome: string | null; fantasia: string | null; cpf_cnpj: string | null }
export async function buscarContatos(conta: ContaBling, q: string): Promise<ContatoBling[]> {
  const r = await chamarCaixas<{ contatos: ContatoBling[] }>("contatos", conta, { q });
  return r.ok ? r.contatos ?? [] : [];
}

export interface LancamentoNovo {
  data: string; competencia: string; valor: number; tipo: "entrada" | "saida";
  historico: string; contaFinanceiraId: number; categoriaId: number | null; contatoId: number | null;
}

function invalidar(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["caixas-lista"] });
  qc.invalidateQueries({ queryKey: ["caixas-sincronizar"] });
}

export function useIncluirLancamento(conta: ContaBling) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (l: LancamentoNovo) => {
      const r = await chamarCaixas<{ bling_id: number }>("incluir", conta, { lancamento: l });
      if (!r.ok) throw new Error(r.mensagem ?? "O Bling recusou o lançamento.");
      return r;
    },
    onSettled: () => invalidar(qc),
  });
}

export function useEditarLancamento(conta: ContaBling) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ blingId, lancamento }: { blingId: number; lancamento: LancamentoNovo }) => {
      const r = await chamarCaixas("editar", conta, { bling_id: blingId, lancamento });
      if (!r.ok) throw new Error(r.mensagem ?? "O Bling recusou a alteração.");
      return r;
    },
    onSettled: () => invalidar(qc),
  });
}

export function useExcluirLancamento(conta: ContaBling) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (blingId: number) => {
      const r = await chamarCaixas("excluir", conta, { bling_id: blingId });
      if (!r.ok) throw new Error(r.mensagem ?? "O Bling recusou a exclusão.");
      return r;
    },
    onSettled: () => invalidar(qc),
  });
}

/** O saldo atual de UMA conta (a soma do espelho), para a transferência. */
export function useSaldoDaConta(conta: ContaBling, cf: number | null) {
  return useQuery({
    queryKey: ["caixas-lista", conta, "saldo", cf],
    enabled: !!cf,
    queryFn: async () => {
      const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
      const { data, error } = await db.rpc("fin_caixas_lista", {
        p_conta: conta, p_cf: cf, p_de: hoje, p_ate: hoje, p_tipo: "todos", p_busca: null, p_limite: 1, p_offset: 0,
      });
      if (error) throw error;
      const l = data as ListaCaixas;
      return { saldo: Number(l.resumo?.saldo_atual ?? 0), completo: !!l.historico?.completo };
    },
  });
}

export interface TransferenciaNova {
  origemId: number; destinoId: number; valor: number; data: string; floatDias: number; historico: string;
  /** Empresa do destino; ausente = a mesma da origem. Matriz ↔ filial: saída num Bling, entrada no outro. */
  contaDestino?: ContaBling;
}
export function useTransferir(conta: ContaBling) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (t: TransferenciaNova) => {
      const r = await chamarCaixas("transferir", conta, { transferencia: t });
      if (!r.ok) throw new Error(r.mensagem ?? "O Bling recusou a transferência.");
      return r;
    },
    onSettled: () => invalidar(qc),
  });
}
