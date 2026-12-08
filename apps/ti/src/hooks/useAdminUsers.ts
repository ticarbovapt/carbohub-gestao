import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerSemTeto } from "@carbo/shell";

/** O `functions.invoke` em não-2xx diz só "Edge Function returned a non-2xx
 *  status code": a mensagem de verdade está no CORPO da resposta. */
async function erroDaFuncao(err: unknown, padrao: string): Promise<Error> {
  const ctx = (err as { context?: unknown } | null)?.context;
  if (ctx && typeof (ctx as Response).clone === "function") {
    try {
      const corpo = await (ctx as Response).clone().json();
      if (corpo && typeof corpo.error === "string" && corpo.error) return new Error(corpo.error);
    } catch { /* corpo não é JSON */ }
    try {
      const texto = await (ctx as Response).clone().text();
      if (texto) return new Error(`${padrao}: ${texto.slice(0, 200)}`);
    } catch { /* sem corpo */ }
  }
  return new Error((err as Error | null)?.message || padrao);
}

export interface AdminProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  email: string | null;
  username: string | null;
  department: string | null;
  funcao: string | null;
  secondary_department: string | null;
  secondary_funcao: string | null;
  escopo: string | null;
  manager_user_id: string | null;
  status: string | null;
  allowed_interfaces: string[] | null;
  is_vendedor: boolean | null;
  created_at: string | null;
}

export interface UpdateUserParams {
  userId: string;
  fullName?: string;
  department?: string;
  funcao?: string;
  secondaryDepartment?: string;
  secondaryFuncao?: string;
  escopo?: string;
  managerUserId?: string;
  allowedInterfaces?: string[];
}

export interface DeptFunction {
  id?: string;
  department?: string;
  function_key: string;
  label: string;
  hierarchy_order: number;
  access_level: "gestor" | "colaborador";
}

export interface CreateUserParams {
  fullName: string;
  department: string;
  role: string;            // app_role: operator | manager | admin
  funcao?: string;
  secondaryDepartment?: string;
  secondaryFuncao?: string;
  escopo?: string;
  managerUserId?: string;
  allowedInterfaces: string[];
}

export interface CreateUserResult {
  userId: string;
  username: string;
  /** Senha temporária ALEATÓRIA desta criação — a função devolve uma vez só. */
  password?: string;
}

/** Lista de perfis (usuários já existentes). */
export function useProfiles() {
  return useQuery({
    queryKey: ["admin", "profiles"],
    queryFn: async (): Promise<AdminProfile[]> => {
      // ⚠️ Sem `.limit(200)`: a tela de Usuários CONTA e filtra esta lista
      // como se fosse completa, e o corte escondia os perfis mais antigos.
      return await lerSemTeto<AdminProfile>(() => supabase
        .from("profiles")
        .select("id, full_name, avatar_url, email, username, department, funcao, secondary_department, secondary_funcao, escopo, manager_user_id, status, allowed_interfaces, is_vendedor, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false }));
    },
  });
}

/** Funções de um departamento (department_functions). */
export function useDeptFunctions(department?: string) {
  return useQuery({
    queryKey: ["admin", "dept-functions", department],
    enabled: !!department,
    queryFn: async (): Promise<DeptFunction[]> => {
      const { data, error } = await supabase
        .from("carbo_functions")
        .select("id, department, function_key, label, hierarchy_order, access_level")
        .eq("is_active", true)
        .eq("department", department!)
        .order("hierarchy_order");
      if (error) throw error;
      return (data ?? []) as DeptFunction[];
    },
  });
}

/** TODAS as funções ativas — usado pra resolver o nível (gestor/colaborador). */
export function useAllDeptFunctions() {
  return useQuery({
    queryKey: ["admin", "dept-functions", "all"],
    queryFn: async (): Promise<DeptFunction[]> => {
      const { data, error } = await supabase
        .from("carbo_functions")
        .select("id, department, function_key, label, hierarchy_order, access_level")
        .eq("is_active", true)
        .order("hierarchy_order");
      if (error) throw error;
      return (data ?? []) as DeptFunction[];
    },
  });
}

/** Cria uma função num departamento (RLS aberta — escrita direta). */
export function useCreateFunction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { department: string; label: string; accessLevel: "gestor" | "colaborador" }) => {
      const function_key = slugifyFunctionKey(p.label);
      if (!function_key) throw new Error("Nome inválido");
      // hierarchy_order = fim da lista do departamento
      const { data: existing } = await supabase
        .from("carbo_functions")
        .select("hierarchy_order")
        .eq("department", p.department)
        .order("hierarchy_order", { ascending: false })
        .limit(1);
      const nextOrder = ((existing?.[0]?.hierarchy_order as number) ?? 0) + 1;
      const { error } = await supabase.from("carbo_functions").upsert({
        department: p.department,
        function_key,
        label: p.label.trim(),
        hierarchy_order: nextOrder,
        access_level: p.accessLevel,
        is_active: true,
      }, { onConflict: "department,function_key" });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "dept-functions"] }),
  });
}

/** Apaga (desativa) uma função — soft delete pra não orfanar usuários. */
export function useDeleteFunction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("carbo_functions")
        .update({ is_active: false })
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "dept-functions"] }),
  });
}

/** label → function_key estável (sem acento, minúsculo, _). */
function slugifyFunctionKey(label: string): string {
  return label
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // remove acentos
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Cria usuário reusando a edge function compartilhada create-team-member. */
export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: CreateUserParams): Promise<CreateUserResult> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");

      const res = await supabase.functions.invoke("create-team-member", {
        body: { ...params, platformUrl: window.location.origin },
      });
      if (res.error) throw await erroDaFuncao(res.error, "Erro ao criar usuário");
      if (!res.data?.success) throw new Error(res.data?.error || "Erro ao criar usuário");
      return res.data.data as CreateUserResult;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
  });
}

/** Reseta a senha do usuário para uma temporária ALEATÓRIA via edge function
 *  (devolvida uma vez só, para mostrar a quem resetou). */
export function useResetPassword() {
  return useMutation({
    mutationFn: async (userId: string): Promise<{ message: string; password: string | null }> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");
      const res = await supabase.functions.invoke("create-team-member", {
        body: { action: "reset_password", userId, platformUrl: window.location.origin },
      });
      if (res.error) throw await erroDaFuncao(res.error, "Erro ao resetar senha");
      if (!res.data?.success) throw new Error(res.data?.error || "Erro ao resetar senha");
      return {
        message: "Senha redefinida.",
        password: typeof res.data.password === "string" ? res.data.password : null,
      };
    },
  });
}

/** Edita um usuário existente (action update_user na mesma edge function). */
/** Marca/desmarca o usuário como vendedor (RPC dedicada; só gestor). */
export function useSetIsVendedor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, value }: { userId: string; value: boolean }): Promise<void> => {
      const { error } = await (supabase as unknown as { rpc: (fn: string, args: unknown) => Promise<{ error: unknown }> })
        .rpc("set_is_vendedor", { p_user_id: userId, p_value: value });
      if (error) throw error as Error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
  });
}

/**
 * Quem está com o acesso BLOQUEADO agora — conjunto de ids.
 *
 * ⚠️ Vem de `carbo_usuarios_bloqueados`, view sobre `auth.users.banned_until`,
 * e NÃO de uma coluna em `profiles`. O estado do bloqueio mora no Auth porque
 * é lá que ele morde — guardar uma cópia aqui criaria o par que diverge: a
 * tela dizendo bloqueado e o login deixando entrar, sem erro nenhum.
 *
 * ⚠️ `auth.users` não é exposta pelo PostgREST: a leitura é a função
 * `carbo_usuarios_bloqueados_lista` (dono, guardada por `carbo_e_time_interno`).
 */
export async function lerIdsBloqueados(): Promise<Set<string>> {
  // ⚠️ Desde 08/12/2026 (`20261264`) a view não é mais alcançável pelo
  // PostgREST (o Security Advisor do Supabase acusa toda view sobre
  // `auth.users`): a leitura é a função, com a MESMA guarda. A view fica de
  // reserva só para o front no ar antes do SQL (PGRST202).
  const sb = supabase as unknown as {
    rpc: (f: string) => Promise<{ data: unknown; error: { code?: string } | null }>;
    from: (t: string) => any;
  };
  const { data, error } = await sb.rpc("carbo_usuarios_bloqueados_lista");
  if (!error) return new Set<string>(((data ?? []) as { user_id: string }[]).map((r) => r.user_id));
  if (error.code !== "PGRST202") throw error;
  const v = await sb.from("carbo_usuarios_bloqueados").select("user_id");
  if (v.error) throw v.error;
  return new Set<string>(((v.data ?? []) as { user_id: string }[]).map((r) => r.user_id));
}

export function useUsuariosBloqueados() {
  return useQuery({
    queryKey: ["admin", "bloqueados"],
    queryFn: lerIdsBloqueados,
  });
}

/**
 * Bloqueia ou desbloqueia o acesso — sem apagar nada.
 *
 * ⚠️ NÃO confunda com `useDeleteUser`: aquele é irreversível e leva junto
 * `profiles`, `user_roles` e `org_chart_nodes`. Este só fecha a porta; a senha
 * nem é tocada, então desbloquear devolve o acesso com a senha de sempre.
 */
export function useBloquearUsuario() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, bloquear, motivo }: { userId: string; bloquear: boolean; motivo?: string }): Promise<void> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");

      const res = await supabase.functions.invoke("create-team-member", {
        body: {
          action: bloquear ? "block_user" : "unblock_user",
          userId, motivo, platformUrl: window.location.origin,
        },
      });
      if (res.error) throw await erroDaFuncao(res.error, "Erro ao alterar o bloqueio");
      if (!res.data?.success) throw new Error(res.data?.error || "Erro ao alterar o bloqueio");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "bloqueados"] });
      qc.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
  });
}

/** Apaga um usuário e libera a vaga (action delete_user na edge function). */
export function useDeleteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string): Promise<void> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");

      const res = await supabase.functions.invoke("create-team-member", {
        body: { action: "delete_user", userId, platformUrl: window.location.origin },
      });
      if (res.error) throw await erroDaFuncao(res.error, "Erro ao apagar usuário");
      if (!res.data?.success) throw new Error(res.data?.error || "Erro ao apagar usuário");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: UpdateUserParams): Promise<void> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sessão expirada. Faça login novamente.");

      const res = await supabase.functions.invoke("create-team-member", {
        body: { action: "update_user", ...params, platformUrl: window.location.origin },
      });
      if (res.error) throw await erroDaFuncao(res.error, "Erro ao salvar");
      if (!res.data?.success) throw new Error(res.data?.error || "Erro ao salvar");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "profiles"] });
    },
  });
}
