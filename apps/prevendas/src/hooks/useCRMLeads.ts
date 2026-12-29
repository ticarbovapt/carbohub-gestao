import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerSemTeto } from "@carbo/shell";
import { toast } from "sonner";
import type { CRMLead, FunnelType } from "@/types/crm";
import { getStagesForFunnel, getLostStage, isWonStage, isLostStage, isHandoffStage, isTerminalStage } from "@/types/crm";
import { useAuth } from "@/contexts/AuthContext";
import { recorteDoApp, temFilaAberta } from "@/lib/funisDoApp";
import { playMoveSuccess, playMoveError } from "@/lib/sfx";

// Leads do Carbo Sales = tabelas PRÓPRIAS (crm_sales_leads / crm_sales_lead_activities),
// isoladas do Controle. Tabelas novas não estão nos tipos gerados → cliente sem tipo.
const db = supabase as unknown as {
  from: (t: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: any }>;
};

export interface OwnerLogEntry {
  from_user: string | null;
  to_user: string;
  changed_by: string;
  changed_at: string;
}

/** Exclui um lead (RLS: dono ou gestor; no front exibimos só para gestor). */
export function useDeleteLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("crm_sales_leads").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["crm-leads"] }),
  });
}

/** Transfere o lead para outro vendedor (só gestor — validado no banco). */
export function useTransferLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ leadId, toUserId }: { leadId: string; toUserId: string }) => {
      const { error } = await db.rpc("crm_sales_lead_transfer", { p_lead: leadId, p_to: toUserId });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm-leads"] });
      qc.invalidateQueries({ queryKey: ["crm-lead-owner-log"] });
    },
  });
}

export interface LeadActivity {
  id: string;
  activity_type: string;            // note | call | task | stage_change
  subject: string | null;
  body: string | null;
  status: string | null;            // done | pending
  due_at: string | null;            // próximo passo (data prevista)
  done_at: string | null;
  stage_from: string | null;
  stage_to: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  pinned: boolean;                  // fixado no topo da timeline
}

/** Linha do tempo do lead (atividades: notas, ligações, tarefas, mudanças de etapa). */
export function useLeadActivities(leadId: string | null) {
  return useQuery({
    queryKey: ["crm-lead-activities", leadId],
    enabled: !!leadId,
    queryFn: async (): Promise<LeadActivity[]> => {
      const { data, error } = await db
        .from("crm_sales_lead_activities")
        .select("id, activity_type, subject, body, status, due_at, done_at, stage_from, stage_to, created_by, created_by_name, created_at, pinned")
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as LeadActivity[];
    },
  });
}

/** Registra uma atividade no lead (nota/ligação/tarefa). due_at = próximo passo. */
export function useAddLeadActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      lead_id: string; activity_type: string; subject?: string; body?: string;
      due_at?: string | null; created_by: string; created_by_name?: string | null;
    }) => {
      const isTask = p.activity_type === "task" && !!p.due_at;
      const { error } = await db.from("crm_sales_lead_activities").insert({
        lead_id: p.lead_id,
        activity_type: p.activity_type,
        subject: p.subject || null,
        body: p.body || null,
        due_at: p.due_at || null,
        status: isTask ? "pending" : "done",
        done_at: isTask ? null : new Date().toISOString(),
        created_by: p.created_by,
        created_by_name: p.created_by_name || null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["crm-lead-activities", v.lead_id] });
      qc.invalidateQueries({ queryKey: ["crm-leads"] });
    },
  });
}

/** Fixa/desafixa um comentário no topo da timeline do lead. */
export function useToggleActivityPin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, pinned }: { id: string; pinned: boolean; lead_id: string }) => {
      const { data, error } = await db
        .from("crm_sales_lead_activities").update({ pinned }).eq("id", id).select("id");
      if (error) throw error;
      // RLS pode bloquear o UPDATE sem erro (0 linhas). Sinaliza em vez de falhar mudo.
      if (!data || (data as unknown[]).length === 0) {
        throw new Error("Sem permissão para fixar este comentário.");
      }
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["crm-lead-activities", v.lead_id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
}

/** Histórico de posse do lead (quem → quem, quando, por quem). */
export function useLeadOwnerLog(leadId: string | null) {
  return useQuery({
    queryKey: ["crm-lead-owner-log", leadId],
    enabled: !!leadId,
    queryFn: async (): Promise<OwnerLogEntry[]> => {
      const { data, error } = await db
        .from("crm_sales_lead_owner_log")
        .select("from_user, to_user, changed_by, changed_at")
        .eq("lead_id", leadId)
        .order("changed_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as OwnerLogEntry[];
    },
  });
}

export function useCRMLeads(funnelType: FunnelType, assignedFilter?: string) {
  const { user, scope } = useAuth();
  const ownOnly = scope === "proprio" && !!user?.id;

  return useQuery({
    queryKey: ["crm-leads", funnelType, ownOnly ? user?.id : "all", assignedFilter],
    queryFn: async () => {
      // Paginado: o funil passa de 1.000 cards e o teto cortaria o mais antigo.
      return await lerSemTeto<CRMLead>(() => {
        let query = db
          .from("crm_sales_leads")
          .select("*")
          .eq("funnel_type", funnelType)
          .order("created_at", { ascending: false })
          .order("id");

        if (ownOnly) {
          // Fila aberta: o card sem dono é de quem assumir primeiro.
          query = query.or(`created_by.eq.${user!.id},assigned_to.eq.${user!.id}${
            temFilaAberta(funnelType) ? ",assigned_to.is.null" : ""}`);
        } else if (assignedFilter) {
          query = query.eq("assigned_to", assignedFilter);
        }
        return query;
      });
    },
  });
}

// Todos os leads (sem filtro de funil) — usado na visão "Todos" das Pipelines.
export function useAllCRMLeads() {
  const { user, scope } = useAuth();
  const ownOnly = scope === "proprio" && !!user?.id;

  return useQuery({
    queryKey: ["crm-leads", "all-funnels", ownOnly ? user?.id : "all"],
    queryFn: async () => {
      // Cada app vê os SEUS funis: o Pré-Vendas não carrega o Sales, e o Sales
      // não mistura os cards dos SDRs na visão "Todos".
      return await lerSemTeto<CRMLead>(() => {
        let query = recorteDoApp(db
          .from("crm_sales_leads")
          .select("*"))
          .order("created_at", { ascending: false })
          .order("id");
        if (ownOnly) query = query.or(`created_by.eq.${user!.id},assigned_to.eq.${user!.id}`);
        return query;
      });
    },
  });
}

export function useCRMStats(funnelType: FunnelType) {
  return useQuery({
    queryKey: ["crm-stats", funnelType],
    queryFn: async () => {
      // Conta e soma: cortado pelo teto, o KPI sairia menor, calado.
      const leads = await lerSemTeto<any>(() => db
        .from("crm_sales_leads")
        .select("stage, temperature, estimated_revenue, contact_attempts, updated_at")
        .eq("funnel_type", funnelType)
        .order("id"));
      const now = Date.now();
      const staleThreshold = 3 * 24 * 60 * 60 * 1000;
      return {
        total: leads.length,
        byStage: leads.reduce((acc, l) => { acc[l.stage] = (acc[l.stage] || 0) + 1; return acc; }, {} as Record<string, number>),
        hot: leads.filter((l) => l.temperature === "quente").length,
        warm: leads.filter((l) => l.temperature === "morno").length,
        cold: leads.filter((l) => l.temperature === "frio").length,
        stale: leads.filter((l) => now - new Date(l.updated_at).getTime() > staleThreshold).length,
        totalRevenue: leads.reduce((sum, l) => sum + Number(l.estimated_revenue || 0), 0),
        avgAttempts: leads.length > 0
          ? Math.round(leads.reduce((sum, l) => sum + (l.contact_attempts || 0), 0) / leads.length * 10) / 10
          : 0,
      };
    },
  });
}

export function useCRMAllStats() {
  return useQuery({
    queryKey: ["crm-all-stats"],
    queryFn: async () => {
      const data = await lerSemTeto<any>(() => db
        .from("crm_sales_leads")
        .select("funnel_type, lead_segment, stage, temperature, estimated_revenue, updated_at")
        .order("id"));
      const leads = data as {
        funnel_type: string; lead_segment: string | null; stage: string;
        temperature: string; estimated_revenue: number | null; updated_at: string;
      }[];
      const now = Date.now();
      const day3 = 3 * 24 * 60 * 60 * 1000;

      // Ganho / perda / repasse vêm de types/crm.ts — fonte única.
      // `repassado` tem balde PRÓPRIO: não é ganho (não virou receita) nem perda
      // (o negócio segue vivo no funil do closer). Antes ele somava em `ganhos`
      // E em `receita`, contando o mesmo negócio duas vezes.

      // Agregado por SEGMENTO — é o recorte que substituiu as 9 pipelines.
      const bySegment: Record<string, {
        total: number; abertos: number; ganhos: number; perdidos: number;
        repassados: number; quentes: number; parados: number; receita: number;
      }> = {};
      for (const l of leads) {
        const k = l.lead_segment || "a_definir";
        const e = bySegment[k] ?? { total: 0, abertos: 0, ganhos: 0, perdidos: 0, repassados: 0, quentes: 0, parados: 0, receita: 0 };
        e.total++;
        if (isWonStage(l.stage)) { e.ganhos++; e.receita += Number(l.estimated_revenue || 0); }
        else if (isLostStage(l.stage)) e.perdidos++;
        else if (isHandoffStage(l.stage)) e.repassados++;
        else {
          e.abertos++;
          if (l.temperature === "quente") e.quentes++;
          if (now - new Date(l.updated_at).getTime() > day3) e.parados++;
        }
        bySegment[k] = e;
      }

      return {
        total: leads.length,
        byFunnel: leads.reduce((acc, l) => { acc[l.funnel_type] = (acc[l.funnel_type] || 0) + 1; return acc; }, {} as Record<string, number>),
        bySegment,
        // "Sem atividade" e "quentes" só fazem sentido para o que está em aberto:
        // cobrar follow-up de negócio já ganho ou perdido é ruído.
        stale: leads.filter((l) => !isTerminalStage(l.stage) && now - new Date(l.updated_at).getTime() > day3).length,
        hot: leads.filter((l) => !isTerminalStage(l.stage) && l.temperature === "quente").length,
        abertos: leads.filter((l) => !isTerminalStage(l.stage)).length,
        ganhos: leads.filter((l) => isWonStage(l.stage)).length,
        repassados: leads.filter((l) => isHandoffStage(l.stage)).length,
      };
    },
  });
}

export function useCreateCRMLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (lead: Partial<CRMLead> & { funnel_type: FunnelType }) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await db
        .from("crm_sales_leads")
        .insert({ ...lead, stage: lead.stage || getStagesForFunnel(lead.funnel_type)[0]?.id || "a_contatar", created_by: user?.id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      // Invalida todos os funis (inclui a visão "Todos") — o lead pode ir pra qualquer um.
      queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
      toast.success("Lead criado!");
    },
    onError: (error: Error) => toast.error("Erro ao criar lead: " + error.message),
  });
}

export function useUpdateCRMLead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...data }: { id: string } & Partial<CRMLead>) => {
      const { data: result, error } = await db
        .from("crm_sales_leads").update(data).eq("id", id).select().single();
      if (error) throw error;
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
      toast.success("Lead atualizado!");
    },
    onError: (error: Error) => toast.error("Erro: " + error.message),
  });
}

export function useAdvanceLeadStage() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id, newStage,
    }: { id: string; newStage: string; funnelType: FunnelType }) => {
      // Repassar NÃO é avançar etapa: cria um card no Inbound com a timeline
      // junto (crm_sales_lead_repassar). Deixar passar por aqui move o card do
      // SDR e não cria nada — foi exatamente o que aconteceu no primeiro teste,
      // porque o botão "Avançar" não tinha o desvio que o arrastar tinha.
      // A guarda fica no hook, e não só nas telas, para que nenhum caminho novo
      // repita o erro em silêncio.
      if (isHandoffStage(newStage)) {
        throw new Error(
          'Use "Passar ao closer" — repassar cria o card no Inbound, não é um avanço de etapa.',
        );
      }

      const updates: Record<string, unknown> = { stage: newStage };

      if (newStage === "tentativa_1") updates.contact_attempts = 1;
      if (newStage === "tentativa_2") updates.contact_attempts = 2;
      if (["contatado", "tentativa_1", "tentativa_2"].includes(newStage)) {
        updates.last_contact_at = new Date().toISOString();
      }
      // A temperatura NÃO é mais mexida automaticamente pela etapa.
      //
      // Enquanto o sistema pintava de "quente" todo card que entrava em
      // proposta, o indicador de parado era contradito pela cor: um card
      // abandonado há três semanas continuava vermelho de urgente. Pior, a
      // temperatura deixava de significar leitura de quem conversou com o
      // cliente e passava a ser só um espelho da coluna — informação
      // duplicada, e a menos confiável das duas.
      //
      // Continua editável à mão no detalhe do lead, que é onde ela vale.
      // Carimba a data de fechamento. A lista literal daqui esquecia `ganho` e
      // `recomprou` — todo negócio fechado no Inbound e no Follow up ficava sem
      // data, o que inviabiliza qualquer série de "ganhos por dia".
      if (isWonStage(newStage)) updates.won_at = new Date().toISOString();

      // Arrastar direto para a coluna de perda nunca carimbava `lost_at`. A tela
      // de gestão conta perda pela data, então o card sumia da estatística. O
      // MOTIVO continua sendo pedido pelo diálogo (useMarkLeadLost) — aqui só
      // garantimos que a data nunca falte, inclusive vindo de arrasto.
      if (isLostStage(newStage)) updates.lost_at = new Date().toISOString();

      const { data, error } = await db
        .from("crm_sales_leads").update(updates).eq("id", id).select().single();
      if (error) throw error;

      // A atividade de mudança de etapa NÃO é mais gravada aqui: virou trigger
      // no banco (20260731000000_crm_trilha_stage_change.sql). Escrever pelo
      // cliente, num segundo insert fora de transação, deixava o card movido e
      // a história inexistente quando o insert falhava — e só valia para os dois
      // hooks que lembrassem de fazê-lo.
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
      queryClient.invalidateQueries({ queryKey: ["crm-lead", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["crm-stats"] });
      // A linha "Etapa alterada" da timeline é gravada pelo TRIGGER, na mesma
      // transação do update — então ela já existe quando chegamos aqui. Sem
      // esta invalidação o card aberto só a mostrava depois de fechar e abrir.
      queryClient.invalidateQueries({ queryKey: ["crm-lead-activities", variables.id] });
      // Sucesso: som + toast disparam no gesto (ver Pipelines.notifyMove), para
      // o áudio não esbarrar na autoplay policy.
    },
    onError: (error: Error) => { playMoveError(); toast.error("Não foi possível mover: " + error.message); },
  });
}

// Board ao vivo: escuta mudanças em crm_sales_leads e atualiza o Kanban de todos
// (ex.: ver os vendedores movimentando os cards em tempo real). Coalesce p/ não
// invalidar em rajada quando vários cards se movem.
export function useCRMLeadsRealtime() {
  const qc = useQueryClient();
  useEffect(() => {
    let timer: number | null = null;
    const refresh = () => {
      if (timer != null) return;
      timer = window.setTimeout(() => {
        timer = null;
        qc.invalidateQueries({ queryKey: ["crm-leads"] });
        qc.invalidateQueries({ queryKey: ["crm-stats"] });
        qc.invalidateQueries({ queryKey: ["crm-all-stats"] });
        // Timeline do card aberto: quando OUTRA pessoa move o card, a linha de
        // etapa chega aqui também. Só refaz as consultas montadas (o card
        // aberto), então o custo é uma leitura.
        qc.invalidateQueries({ queryKey: ["crm-lead-activities"] });
      }, 300);
    };
    const ch = supabase
      .channel("crm-leads-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "crm_sales_leads" }, refresh)
      .subscribe();
    return () => { if (timer != null) window.clearTimeout(timer); supabase.removeChannel(ch); };
  }, [qc]);
}

export function useMarkLeadLost() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id, reason, funnelType,
    }: { id: string; reason: string; funnelType: FunnelType }) => {
      const lostStage = getLostStage(funnelType);
      const { data, error } = await db
        .from("crm_sales_leads")
        .update({ stage: lostStage, lost_reason: reason, lost_at: new Date().toISOString() })
        .eq("id", id).select().single();
      if (error) throw error;

      // Trilha gravada pelo trigger — inclusive o motivo, que ele lê do próprio
      // `lost_reason` da linha. Antes o `stage_from` vinha do parâmetro
      // `currentStage`, que a tela de Pipelines não passava: metade dos
      // registros de perda nascia com a etapa de origem nula.
      return data;
    },
    onSuccess: (_d, v) => {
      queryClient.invalidateQueries({ queryKey: ["crm-leads"] });
      queryClient.invalidateQueries({ queryKey: ["crm-stats"] });
      queryClient.invalidateQueries({ queryKey: ["crm-lead-activities", v.id] });
      playMoveSuccess();
      toast.success("Lead marcado como perdido");
    },
    onError: (error: Error) => { playMoveError(); toast.error("Erro: " + error.message); },
  });
}
