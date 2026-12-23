// ─────────────────────────────────────────────────────────────────────────────
// Assistente do site (migrações 20261311 e 20261312): as conversas do chat de
// carbovapt.com, lidas pelas funções `carbo_vapt_chat_*`.
// ⚠️ Funções jsonb; erro SOBE (nunca vira quadro vazio).
// ⚠️ As tabelas não têm policy, então o Realtime não entrega: a novidade chega
// pela releitura de 60 s.
// ─────────────────────────────────────────────────────────────────────────────
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { COLUNAS, type Situacao } from "@/lib/assistenteSite";

export interface CartaoAssistente {
  id: string; tipo: "cliente" | "licenciamento" | "outro"; etapa: string;
  nome: string | null; telefone: string | null; centro: string | null; cidade: string | null;
  valor: number | null; forma_pagamento: string | null; veiculo: string | null; empresa: string | null;
  duvida: string | null; abriu_whatsapp: boolean; pago: boolean; teste: boolean;
  atendida_em: string | null; criado_em: string; atualizado_em: string;
}
export interface ColunaDoQuadro { id: string; total: number; limite: number; itens: CartaoAssistente[] }
export interface QuadroAssistente {
  dias: number; situacao: Situacao; teste: boolean; abertas: number; atendidas: number; colunas: ColunaDoQuadro[];
}

export interface ClienteDoChat {
  nomeCompleto?: string; nome?: string; whatsapp?: string; tipoVeiculo?: string; modelo?: string; ano?: string;
  categoria?: string; valor?: number; combustivel?: string; centro?: { nome?: string; cidade?: string; uf?: string };
  cidade?: string; pagamento?: string; semana?: string; periodo?: string;
  notaFiscal?: { tipo?: string; nome?: string; doc?: string; email?: string; endereco?: string; contato?: string };
}
export interface FichaDoChat {
  nome?: string; empresa?: string; cidade?: string; whatsapp?: string; email?: string; tempoDeMercado?: string;
  instagram?: string; veiculosPorDia?: string; tiposDeVeiculo?: string[]; outrosTipos?: string; equipe?: string;
  jaFazDescarbonizacao?: string; tecnicaAtual?: string; trabalhaMaisCom?: string; maiorDesafio?: string;
}
export interface ConversaAssistente extends CartaoAssistente {
  email: string | null; pago_em: string | null; eventos: number;
  atendida_nota: string | null; atendida_por_nome: string | null;
  dados: { cliente?: ClienteDoChat; ficha?: FichaDoChat; linhas?: string[]; mensagemDoWhatsapp?: string };
}
export interface DetalheAssistente {
  conversa: ConversaAssistente | null;
  eventos: { id: number; tipo: string; recebido_em: string }[];
}

const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(nome, args);

const CHAVE = ["assistente-site"] as const;

export function useQuadroAssistente(f: { dias: number; busca: string; situacao: Situacao; teste: boolean; ver: number }) {
  return useQuery({
    queryKey: [...CHAVE, "quadro", f.dias, f.busca, f.situacao, f.teste, f.ver],
    queryFn: async () => {
      const { data, error } = await rpc("carbo_vapt_chat_quadro", {
        p_colunas: COLUNAS.map((c) => ({ id: c.id, etapas: c.etapas, limite: f.ver })),
        p_dias: f.dias, p_busca: f.busca || null, p_situacao: f.situacao, p_teste: f.teste,
      });
      if (error) throw new Error(error.message);
      return data as QuadroAssistente;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

export function useConversaAssistente(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE, "conversa", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await rpc("carbo_vapt_chat_detalhe", { p_id: id });
      if (error) throw new Error(error.message);
      return data as DetalheAssistente;
    },
  });
}

export function useMarcarAtendida() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { id: string; atendida: boolean; nota?: string }) => {
      const { error } = await rpc("carbo_vapt_chat_marcar", { p_id: a.id, p_atendida: a.atendida, p_nota: a.nota || null });
      if (error) throw new Error(error.message);
    },
    onSettled: () => { qc.invalidateQueries({ queryKey: CHAVE }); },
  });
}
