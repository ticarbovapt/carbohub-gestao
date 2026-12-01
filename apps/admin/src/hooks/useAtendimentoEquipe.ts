// ─────────────────────────────────────────────────────────────────────────────
// Equipe da célula de atendimento (Admin). Plano: docs/atendimento-celula/PLANO.md
//
// ⚠️ Tudo passa por função do banco (as tabelas não têm policy): a lista é
// paginada e contada NO BANCO (`carbo_atend_equipe`, jsonb), pronta para 1 ou
// 500 pessoas. Erro do banco SOBE — "falha vira lista vazia" é a doença do repo.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type SituacaoMembro = "disponivel" | "pausado" | "ausente" | "fora_horario" | "fora";
export type MotivoAusencia = "folga" | "ferias" | "atestado" | "outro";
export type PapelMembro = "atendente" | "lider";

export interface Ausencia { id: string; motivo: MotivoAusencia; de: string; ate: string; observacao: string | null }

export interface Fila {
  codigo: string; rotulo: string; tipo: string; numero_id: string | null;
  ativa: boolean; distribuicao_ativa: boolean; membros: number; disponiveis: number;
}

export interface Membro {
  user_id: string; nome: string; avatar_url: string | null; papel: PapelMembro;
  ativo: boolean; pausado: boolean; pausado_desde: string | null; capacidade: number | null;
  filas: string[]; situacao: SituacaoMembro; ausencia_atual: Ausencia | null;
  proximas_ausencias: Ausencia[]; tem_app: boolean; entrou_em: string; saiu_em: string | null;
  escala?: EscalaJson | null;
}

// ── Jornada / escala (migração 20261238) ────────────────────────────────────
// `dias` nulo = sem escala (recebe a qualquer hora). Horário nulo = o dia todo.
export interface Escala { vigente_desde: string; dias: number[] | null; hora_inicio?: string | null; hora_fim?: string | null }
export interface EscalaJson { atual?: Escala; proxima?: Escala }
export interface EscalaLida {
  hoje: string; no_horario: boolean; escala: EscalaJson | null;
  historico: (Escala & { atualizado_em: string; por_nome: string | null })[];
}

export function useEscala(userId: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "escala", userId],
    queryFn: () => chamar<EscalaLida>("carbo_atend_escala_ler", { p_user: userId }),
    enabled: !!userId,
  });
}

export interface EquipeResposta {
  hoje: string; pagina: number; por_pagina: number; total: number;
  contagens: Record<"ativos" | SituacaoMembro, number>;
  filas: Fila[]; linhas: Membro[];
}

export interface FiltrosEquipe { busca: string; fila: string; situacao: string; pagina: number; porPagina: number }

const CHAVE = ["atend-equipe"] as const;

// O PostgREST tipa as RPCs pelo esquema gerado; estas são novas.
const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useEquipe(f: FiltrosEquipe) {
  return useQuery({
    queryKey: [...CHAVE, "lista", f],
    queryFn: () => chamar<EquipeResposta>("carbo_atend_equipe", {
      p_busca: f.busca || null,
      p_fila: f.fila || null,
      p_situacao: f.situacao || "ativos",
      p_pagina: f.pagina,
      p_por_pagina: f.porPagina,
    }),
    placeholderData: keepPreviousData,
  });
}

export interface Candidato { user_id: string; nome: string; avatar_url: string | null; saiu_da_equipe: boolean }

export function useCandidatos(busca: string, ativo: boolean) {
  return useQuery({
    queryKey: [...CHAVE, "candidatos", busca],
    queryFn: () => chamar<Candidato[]>("carbo_atend_candidatos", { p_busca: busca || null }),
    enabled: ativo,
  });
}

export function useAusenciasDoMembro(userId: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "ausencias", userId],
    queryFn: () => chamar<{ vigentes: Ausencia[]; passadas: Ausencia[] }>("carbo_atend_membro_ausencias", { p_user: userId }),
    enabled: !!userId,
  });
}

export interface HistItem { id: number; em: string; acao: string; detalhe: Record<string, unknown> | null; por_nome: string | null }

export function useHistoricoDoMembro(userId: string | null, antes: number | null) {
  return useQuery({
    queryKey: [...CHAVE, "hist", userId, antes],
    queryFn: () => chamar<{ linhas: HistItem[]; proximo: number | null }>("carbo_atend_membro_hist", { p_user: userId, p_antes: antes, p_limite: 30 }),
    enabled: !!userId,
  });
}

function useAcao<A>(nome: string, montar: (a: A) => Record<string, unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: A) => chamar<{ ok: boolean }>(nome, montar(a)),
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE }),
  });
}

export const useSalvarMembro = () =>
  useAcao<{ userId: string; papel: PapelMembro; filas: string[]; capacidade: number | null }>(
    "carbo_atend_membro_salvar",
    (a) => ({ p_user: a.userId, p_papel: a.papel, p_filas: a.filas, p_capacidade: a.capacidade }),
  );

export const usePausarMembro = () =>
  useAcao<{ userId: string; pausar: boolean }>("carbo_atend_membro_pausar", (a) => ({ p_user: a.userId, p_pausar: a.pausar }));

export const useRemoverMembro = () =>
  useAcao<{ userId: string }>("carbo_atend_membro_remover", (a) => ({ p_user: a.userId }));

export const useRegistrarAusencia = () =>
  useAcao<{ userId: string; motivo: MotivoAusencia; de: string; ate: string; observacao: string }>(
    "carbo_atend_ausencia_registrar",
    (a) => ({ p_user: a.userId, p_motivo: a.motivo, p_de: a.de, p_ate: a.ate, p_observacao: a.observacao || null }),
  );

export const useCancelarAusencia = () =>
  useAcao<{ id: string }>("carbo_atend_ausencia_cancelar", (a) => ({ p_id: a.id }));

export const useDefinirEscala = () =>
  useAcao<{ userId: string; desde: string; dias: number[] | null; inicio: string | null; fim: string | null }>(
    "carbo_atend_escala_definir",
    (a) => ({ p_user: a.userId, p_desde: a.desde, p_dias: a.dias, p_hora_inicio: a.inicio, p_hora_fim: a.fim }),
  );

export const useApagarEscala = () =>
  useAcao<{ userId: string; desde: string }>("carbo_atend_escala_apagar", (a) => ({ p_user: a.userId, p_desde: a.desde }));

export const MOTIVO_AUSENCIA: Record<MotivoAusencia, string> = {
  folga: "Folga", ferias: "Férias", atestado: "Atestado", outro: "Outro",
};

export const PAPEL: Record<PapelMembro, string> = { atendente: "Atendente", lider: "Líder" };

// ── Etapa 2: distribuição ───────────────────────────────────────────────────
export type ModoFila = "rodizio" | "menor_carga";
export interface Distribuicao {
  cargas: Record<string, number>;
  filas: Record<string, { modo: ModoFila; distribuir_desde: string | null }>;
}

export function useDistribuicao() {
  return useQuery({
    queryKey: [...CHAVE, "distribuicao"],
    queryFn: () => chamar<Distribuicao>("carbo_atend_cargas", {}),
    refetchInterval: 60_000,
  });
}

export const useConfigurarFila = () =>
  useAcao<{ fila: string; ativa: boolean; modo?: ModoFila }>(
    "carbo_atend_fila_configurar",
    (a) => ({ p_fila: a.fila, p_distribuicao_ativa: a.ativa, p_modo: a.modo ?? null }),
  );

export interface ResultadoRedistribuir { conversas: number; casos: number; mercado_livre?: number; shopee?: number; sem_ninguem: number; ensaio: boolean }

export async function redistribuir(userId: string, ensaio: boolean) {
  return chamar<ResultadoRedistribuir>("carbo_atend_redistribuir", { p_user: userId, p_ensaio: ensaio });
}

export const MODO_FILA: Record<ModoFila, string> = { rodizio: "Rodízio", menor_carga: "Menos ocupado" };
