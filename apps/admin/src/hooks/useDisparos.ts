// Admin → E-commerce → Disparos. Só IO: a regra mora no banco
// (`carbo_campanha_*`, migração 20261299) e o envio em `whatsapp-disparo`.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ResultadoDisparo } from "@/lib/disparoResultado";
import { supabase } from "@/integrations/supabase/client";
import type { ParamsPublico, Publico, StatusDisparo, VarDisparo } from "@/lib/disparos";

// deno/postgrest: as funções novas não estão nos tipos gerados.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface NumeroWa {
  phone_number_id: string; rotulo: string; numero_exibicao: string | null; funcao: string | null;
  qualidade: string | null; qualidade_limite: string | null;
}
export interface ModeloDisparo {
  nome: string; idioma: string; categoria: string | null; texto: string | null;
  variaveis: string[]; enviavel: boolean; motivo: string | null;
  /** O que é cada variável, guardado na criação pela tela (20261304); nulo se ninguém disse. */
  origens?: { nome: string; de: string }[] | null;
}
export interface Previa {
  encontrados: number; nao_contatar: number; recebeu_recente: number; total: number; sem_nome: number;
  clientes: number; carrinhos: number;
  /** Quantos o filtro de disparo anterior tirou (só vem quando há filtro; 20261324). */
  fora_do_filtro?: number;
  amostra: { nome: string | null; telefone: string; origem: string; quando: string | null }[];
}
export interface DisparoLinha {
  id: string; nome: string; status: StatusDisparo; pausa_motivo: string | null; espera_motivo: string | null;
  numero_id: string; numero: string | null; modelo_nome: string; publico: string; publico_params: ParamsPublico;
  total: number; criado_em: string; criado_por_nome: string | null; iniciado_em: string | null; concluido_em: string | null;
  enviados: number; falharam: number; pulados: number; na_fila: number;
}
export interface DisparoDetalhe extends Omit<DisparoLinha, "enviados" | "falharam" | "pulados" | "na_fila"> {
  numero_exibicao: string | null; qualidade: string | null; limite: string | null;
  modelo_idioma: string; modelo_texto: string; variaveis: VarDisparo[];
  por_minuto: number; hora_inicio: number; hora_fim: number;
  contagem: {
    na_fila: number; aceitos: number; enviado: number; entregue: number; lido: number; falhou: number; pulado: number; respondeu: number;
    /** O que a Meta segurou pelo limite de marketing por pessoa, e quanto disso já dá para reenviar (20261300). */
    seguradas?: number; reenviaveis?: number;
  };
  falhas: { motivo: string; codigo: number | null; qtd: number }[];
}
export interface PessoaDisparo {
  chave: string; nome: string | null; telefone: string; origem: string | null; situacao: string;
  enviado_em: string | null; entregue_em: string | null; lido_em: string | null; wa_id: string | null;
  codigo: number | null; motivo: string | null; respondeu: boolean;
}

/**
 * ⚠️ Em resposta não-2xx o `functions.invoke` devolve só "non-2xx status code",
 * e é no corpo que a função diz o que houve ("A Meta recusou o teste (132001)…").
 */
async function chamar<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("whatsapp-disparo", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const corpo = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error([corpo?.error ?? error.message, corpo?.como_resolver].filter(Boolean).join(" "));
  }
  return data as T;
}

export function useNumerosWa() {
  return useQuery({
    queryKey: ["disparos", "numeros"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<NumeroWa[]> => {
      const { data, error } = await db.from("carbo_wa_numeros")
        .select("phone_number_id, rotulo, numero_exibicao, funcao, qualidade, qualidade_limite")
        .eq("ativo", true).order("rotulo");
      if (error) throw error;
      return (data ?? []) as NumeroWa[];
    },
  });
}

export interface ModeloDaConta {
  nome: string; idioma: string; categoria: string | null; status: string | null; texto: string | null; motivo_recusa: string | null;
  qualidade?: string | null; enviavel?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  componentes?: any[];
}
interface LeituraDeModelos { modelos: ModeloDisparo[]; todos?: ModeloDaConta[] }
const lerModelos = (numeroId: string) => ({
  queryKey: ["disparos", "modelos", numeroId],
  enabled: !!numeroId,
  retry: false,
  staleTime: 2 * 60 * 1000,
  queryFn: () => chamar<LeituraDeModelos>({ acao: "modelos", numero_id: numeroId }),
});

/** Os modelos APROVADOS da conta do número, lidos da Meta agora. */
export function useModelos(numeroId: string) {
  return useQuery({ ...lerModelos(numeroId), select: (d: LeituraDeModelos) => d.modelos ?? [] });
}

/** TODOS os modelos da conta, com a situação na Meta (aba Modelos). Mesma leitura, mesmo cache. */
export function useModelosDaConta(numeroId: string) {
  return useQuery({
    ...lerModelos(numeroId),
    select: (d: LeituraDeModelos) => d.todos ?? [],
    // Modelo em análise: relê de minuto em minuto, para a aprovação aparecer sozinha.
    refetchInterval: (q) => ((q.state.data?.todos ?? []).some((m) => String(m.status ?? "").toUpperCase() === "PENDING") ? 60_000 : false),
  });
}

export interface NovoModeloTela {
  numero_id: string; nome: string; categoria: "MARKETING" | "UTILITY"; cabecalho?: string; corpo: string; exemplos: string[]; rodape?: string;
  botoes?: { tipo: string; texto: string; destino?: string }[]; origens?: { nome: string; de: string }[];
}
export function useCriarModelo() {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; nome: string; status: string; aviso?: string }, Error, NovoModeloTela>({
    mutationFn: (m) => chamar({ acao: "criar_modelo", ...m }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["disparos", "modelos"] }),
  });
}

export function usePrevia(publico: Publico | "", params: ParamsPublico) {
  return useQuery({
    queryKey: ["disparos", "previa", publico, params],
    enabled: !!publico,
    staleTime: 30 * 1000,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<Previa> => {
      const { data, error } = await db.rpc("carbo_campanha_previa", { p_publico: publico, p_params: params });
      if (error) throw error;
      return data as Previa;
    },
  });
}

export function useDisparos() {
  return useQuery({
    queryKey: ["disparos", "lista"],
    queryFn: async (): Promise<DisparoLinha[]> => {
      const { data, error } = await db.rpc("carbo_campanha_lista");
      if (error) throw error;
      return (data ?? []) as DisparoLinha[];
    },
    refetchInterval: (q) => ((q.state.data ?? []).some((d) => d.status === "enviando") ? 10_000 : false),
  });
}

export function useDisparo(id: string) {
  return useQuery({
    queryKey: ["disparos", "detalhe", id],
    enabled: !!id,
    queryFn: async (): Promise<DisparoDetalhe | null> => {
      const { data, error } = await db.rpc("carbo_campanha_detalhe", { p_id: id });
      if (error) throw error;
      return (data ?? null) as DisparoDetalhe | null;
    },
    // Enviando: de 5 em 5 s. Depois: entregue e lido ainda chegam por um tempo.
    refetchInterval: (q) => (q.state.data?.status === "enviando" ? 5_000
      : q.state.data && q.state.data.status !== "rascunho" ? 60_000 : false),
  });
}

/** Uma página das pessoas. ⚠️ Antes da 20261302 a função não conhece `p_busca`: aí vai sem ela. */
async function paginaDePessoas(id: string, filtro: string, pagina: number, porPagina: number, busca: string) {
  const base = { p_id: id, p_filtro: filtro, p_pagina: pagina, p_por_pagina: porPagina };
  let r = await db.rpc("carbo_campanha_pessoas", busca ? { ...base, p_busca: busca } : base);
  if (r.error?.code === "PGRST202" && busca) r = await db.rpc("carbo_campanha_pessoas", base);
  if (r.error) throw r.error;
  return (r.data ?? { total: 0, linhas: [] }) as { total: number; linhas: PessoaDisparo[] };
}

export const PESSOAS_POR_PAGINA = 10;

export function usePessoas(id: string, filtro: string, pagina: number, busca: string, aberto: boolean, vivo: boolean) {
  return useQuery({
    queryKey: ["disparos", "pessoas", id, filtro, pagina, busca],
    enabled: !!id && aberto,
    placeholderData: (anterior) => anterior,
    refetchInterval: vivo ? 10_000 : false,
    queryFn: () => paginaDePessoas(id, filtro, pagina, PESSOAS_POR_PAGINA, busca),
  });
}

/** Todas as pessoas do filtro, para a planilha: páginas de 200 até o fim. */
export async function lerTodasAsPessoas(id: string, filtro: string, busca: string): Promise<PessoaDisparo[]> {
  const tudo: PessoaDisparo[] = [];
  for (let pagina = 1; pagina <= 500; pagina++) {
    const r = await paginaDePessoas(id, filtro, pagina, 200, busca);
    tudo.push(...r.linhas);
    if (r.linhas.length < 200 || tudo.length >= r.total) break;
  }
  return tudo;
}

export interface NovoDisparo {
  nome: string; numero_id: string; modelo_nome: string; modelo_idioma: string;
  variaveis: VarDisparo[]; publico: Publico; params: ParamsPublico; por_minuto: number;
}

export function useCriarDisparo() {
  const qc = useQueryClient();
  return useMutation<{ id: string; total: number }, Error, NovoDisparo>({
    mutationFn: async (p) => {
      const { data, error } = await db.rpc("carbo_campanha_criar", { p });
      if (error) throw new Error(error.message);
      return data as { id: string; total: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["disparos"] }),
  });
}

export function useAcaoDisparo() {
  const qc = useQueryClient();
  return useMutation<{ reenviados?: number } | null, Error, { id: string; acao: "iniciar" | "pausar" | "cancelar" | "excluir" | "reenviar"; total?: number }>({
    mutationFn: async ({ id, acao, total }) => {
      const { data, error } = await db.rpc("carbo_campanha_acao", { p_id: id, p_acao: acao, p_total: total ?? null });
      if (error) throw new Error(error.message);
      return data as { reenviados?: number } | null;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["disparos"] }),
  });
}

export interface TesteDisparo {
  numero_id: string; modelo_nome: string; modelo_idioma: string; variaveis: VarDisparo[]; para: string; nome: string;
}
export function useTestarDisparo() {
  return useMutation<{ ok: boolean; para: string; numero: string; aviso?: string }, Error, TesteDisparo>({
    mutationFn: (t) => chamar({ acao: "testar", ...t }),
  });
}

/** Custo × resultado do disparo (20261306). `null` = a função ainda não existe no banco. */
export function useResultadoDoDisparo(id: string, dias: number) {
  return useQuery({
    queryKey: ["disparos", "resultado", id, dias],
    enabled: !!id,
    queryFn: async (): Promise<ResultadoDisparo | null> => {
      const { data, error } = await db.rpc("carbo_campanha_resultado", { p_id: id, p_dias: dias });
      if (error?.code === "PGRST202") return null;
      if (error) throw error;
      return (data ?? null) as ResultadoDisparo | null;
    },
    // As compras chegam aos poucos: relê de 2 em 2 minutos com a tela aberta.
    refetchInterval: 120_000,
  });
}

export function useDefinirCusto(id: string) {
  const qc = useQueryClient();
  return useMutation<number, Error, number>({
    mutationFn: async (custo) => {
      const { data, error } = await db.rpc("carbo_campanha_custo_definir", { p_id: id, p_custo: custo });
      if (error) throw new Error(error.message);
      return Number(data);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["disparos", "resultado", id] }); },
  });
}
