import { createClient } from "npm:@supabase/supabase-js@2.39.3";

// SECURITY FIX: Restrict CORS to known origins
const ALLOWED_ORIGINS = [
  "https://controle.carbohub.com.br",
  "https://carbohub.com.br",
  "https://www.carbohub.com.br",
  "https://admin.carbohub.com.br",
  "https://sales.carbohub.com.br",
  "https://ops.carbohub.com.br",
  // Domínios provisórios .vercel.app (até os subdomínios reais ficarem prontos)
  "https://carbohub-admin.vercel.app",
  "https://carbohub-crm.vercel.app",
  "http://localhost:8080",
  "http://localhost:8082",
  "http://localhost:5173",
  "http://localhost:3000",
];

// Lista fixa OU qualquer https://*.carbohub.com.br (a fronteira do SSO). A tela
// de Usuários mudou do Admin para o TI em 20/10/2026, e o TI não estava na
// lista: o navegador recusaria a resposta e a tela diria só "Failed to fetch".
// ⚠️ CORS não é a porta: quem decide é o JWT + as flags carbo_admin/carbo_ti.
function isAllowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === "https:" && hostname.endsWith(".carbohub.com.br");
  } catch {
    return false;
  }
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowedOrigin = isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS, PUT, DELETE",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

const DEPARTMENT_PREFIXES_DEFAULT: Record<string, string> = {
  b2b:        "B2B",
  command:    "COM",
  expansao:   "EXP",
  finance:    "FIN",
  growth:     "GRO",
  ops:        "OPS",
  ti_suporte: "TI",
  // Legados (mantidos para compatibilidade)
  venda:      "VEN",
  preparacao: "PRE",
  expedicao:  "EXP",
  operacao:   "OPS",
  pos_venda:  "POS",
};

async function resolveDeptPrefix(supabaseAdmin: ReturnType<typeof createClient>, department: string): Promise<string | null> {
  // Mundo novo: sigla vem de carbo_departments (inclui departamentos criados no Admin).
  const { data: cd } = await supabaseAdmin
    .from("carbo_departments")
    .select("sigla")
    .eq("key", department)
    .maybeSingle();
  if (cd?.sigla) return (cd.sigla as string).toUpperCase();

  // Fallback legado (Controle): department_labels
  const { data } = await supabaseAdmin
    .from("department_labels")
    .select("sigla")
    .eq("dept_key", department)
    .maybeSingle();
  if (data?.sigla) return (data.sigla as string).toUpperCase();
  return DEPARTMENT_PREFIXES_DEFAULT[department] ?? null;
}

interface CreateMemberRequest {
  fullName: string;
  department: string;
  role: string;
  funcao?: string;
  escopo?: string;
  hierarchyLevel?: number;
  managerUserId?: string;
  allowedInterfaces?: string[];
  platformUrl: string;
}

// ── Senha temporária: ALEATÓRIA, uma por chamada ──────────────────────────
// ⚠️ Era fixa (`Carbo@2026`) na criação e no reset. Com o username sequencial
// (OPS0001, OPS0002…), toda conta nova ou resetada ficava aberta a qualquer
// um até o 1º login. Hoje cada criação/reset gera a sua, devolvida UMA vez a
// quem chamou (a tela mostra e copia); o `password_must_change` continua
// obrigando a troca no 1º acesso. Nunca vai para log.
// Sem caracteres ambíguos (0/O/o, 1/l/I) — a pessoa digita o que leu.
const SENHA_MAIUSCULAS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const SENHA_MINUSCULAS = "abcdefghijkmnpqrstuvwxyz";
const SENHA_DIGITOS = "23456789";
const SENHA_SIMBOLOS = "@#$%&*!?";
const SENHA_TAMANHO = 12;
// E-mail provisório que a criação dá (o real é definido no 1º acesso).
const EMAIL_PROVISORIO = "@carbo.internal";

function sortear(max: number): number {
  // Rejeição para não enviesar o módulo.
  const limite = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limite) return buf[0] % max;
  }
}

function gerarSenhaTemporaria(): string {
  const todos = SENHA_MAIUSCULAS + SENHA_MINUSCULAS + SENHA_DIGITOS + SENHA_SIMBOLOS;
  // Uma de cada classe garante qualquer regra de força configurada no Auth.
  const chars = [
    SENHA_MAIUSCULAS[sortear(SENHA_MAIUSCULAS.length)],
    SENHA_MINUSCULAS[sortear(SENHA_MINUSCULAS.length)],
    SENHA_DIGITOS[sortear(SENHA_DIGITOS.length)],
    SENHA_SIMBOLOS[sortear(SENHA_SIMBOLOS.length)],
  ];
  while (chars.length < SENHA_TAMANHO) chars.push(todos[sortear(todos.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = sortear(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

// ── Papéis e acessos que esta função pode conceder ────────────────────────
// `role` vai para `user_roles` (enum app_role). Lista BRANCA: valor fora dela
// é recusado. `admin` só por quem é administrador de verdade (abaixo).
const PAPEIS_PERMITIDOS = ["admin", "manager", "operator", "viewer"];
const PAPEIS_SO_ADMIN = ["admin"];
// Interfaces que dão poder de GESTÃO de usuário: só quem tem o Carbo Admin as
// concede ou tira de alguém.
const INTERFACES_SO_ADMIN = ["carbo_admin", "carbo_ti"];
// Campos de perfil que decidem ACESSO. Ninguém muda os PRÓPRIOS por aqui (esta
// função roda com service role e passaria por cima da trava de `profiles`).
const CAMPOS_DE_ACESSO = [
  "allowed_interfaces", "department", "secondary_department",
  "funcao", "secondary_funcao", "escopo",
] as const;
// Liderança: é o que `has_role(admin)`/`is_ceo` leem (funcao ceo|head ou
// department command). Dar isso a alguém é dar admin — só quem já é admin.
const FUNCOES_DE_LIDERANCA = ["ceo", "head"];
const DEPARTAMENTOS_DE_LIDERANCA = ["command"];

type PerfilDeAcesso = {
  allowed_interfaces?: string[] | null;
  department?: string | null;
  secondary_department?: string | null;
  funcao?: string | null;
  secondary_funcao?: string | null;
};

function ehLideranca(p: PerfilDeAcesso): boolean {
  return FUNCOES_DE_LIDERANCA.includes(String(p.funcao ?? ""))
    || FUNCOES_DE_LIDERANCA.includes(String(p.secondary_funcao ?? ""))
    || DEPARTAMENTOS_DE_LIDERANCA.includes(String(p.department ?? ""))
    || DEPARTAMENTOS_DE_LIDERANCA.includes(String(p.secondary_department ?? ""));
}

function normFlags(v: unknown): string[] {
  return Array.isArray(v) ? v.map((f) => String(f).toLowerCase()) : [];
}

// Igualdade de campo de perfil: nulo e "" são a mesma coisa; listas por conjunto.
function mesmoValor(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const sa = new Set(normFlags(a));
    const sb = new Set(normFlags(b));
    return sa.size === sb.size && [...sa].every((x) => sb.has(x));
  }
  const na = a === undefined || a === null || a === "" ? null : String(a);
  const nb = b === undefined || b === null || b === "" ? null : String(b);
  return na === nb;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing Supabase configuration" }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing authorization header" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const token = authHeader.replace("Bearer ", "");

    const { data: { user: callingUser }, error: userError } = await supabaseAdmin.auth.getUser(token);
    if (userError || !callingUser) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized: Invalid user session" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const body = await req.json();

    // ── Set initial email (first login) ──────────────────────────────────────
    // Não exige admin: o usuário só atualiza o PRÓPRIO email (callingUser.id).
    // ⚠️ Antes valia para QUALQUER logado (inclusive conta de portal) e gravava
    // um e-mail arbitrário JÁ CONFIRMADO — dava para trocar o e-mail de login
    // a qualquer momento sem provar que ele é seu. Hoje só no PRIMEIRO acesso:
    // a conta ainda tem `password_must_change` e o e-mail provisório
    // `@carbo.internal` que a criação deu.
    if (body.action === "set_initial_email") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!email) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing email" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(EMAIL_PROVISORIO)) {
        return new Response(
          JSON.stringify({ success: false, error: "E-mail inválido." }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      const { data: meuPerfil } = await supabaseAdmin
        .from("profiles")
        .select("password_must_change")
        .eq("id", callingUser.id)
        .maybeSingle();
      const emailAtual = String(callingUser.email ?? "").toLowerCase();
      if (meuPerfil?.password_must_change !== true || !emailAtual.endsWith(EMAIL_PROVISORIO)) {
        return new Response(
          JSON.stringify({ success: false, error: "O e-mail inicial só pode ser definido no primeiro acesso." }),
          { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      const { error: emailError } = await supabaseAdmin.auth.admin.updateUserById(callingUser.id, {
        email,
        email_confirm: true,
      });
      if (emailError) {
        return new Response(
          JSON.stringify({ success: false, error: emailError.message }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    // ── Autorização: a FLAG do app, e só ela ─────────────────────────────────
    // Gestão de usuário (criar, editar interfaces, bloquear, apagar, resetar
    // senha) é tela do Admin (e a cópia do TI). Quem não entra nesses apps não
    // gere usuário — a regra universal do ecossistema.
    // ⚠️ Antes valia "department command|ti_suporte OU funcao head|ceo": o head
    // de QUALQUER departamento, ou qualquer staff do TI, resetava a senha de
    // qualquer conta (inclusive do CEO) e reescrevia as interfaces de qualquer
    // um — inclusive as próprias, por cima da trava de `profiles` (aqui é
    // service role). Auditoria de 10/10/2026.
    const FLAGS_DE_GESTAO = ["carbo_admin", "carbo_ti"];

    const { data: callerProfile } = await supabaseAdmin
      .from("profiles")
      .select("allowed_interfaces, status")
      .eq("id", callingUser.id)
      .maybeSingle();

    const flags = ((callerProfile?.allowed_interfaces as string[] | null) ?? []).map((f) => String(f).toLowerCase());
    const podeGerir = !!callerProfile
      && !["deleted", "rejected"].includes(String(callerProfile.status ?? ""))
      && flags.some((f) => FLAGS_DE_GESTAO.includes(f));

    if (!podeGerir) {
      return new Response(
        JSON.stringify({ success: false, error: "Sem permissão: gestão de usuários é do app Admin (ou TI)." }),
        { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // ── Quem é ADMINISTRADOR de verdade ──────────────────────────────────────
    // A flag `carbo_admin` OU `has_role(admin)` (a mesma regra de
    // `carbo_tem_app`). O TI (`carbo_ti`) gere usuários, mas NÃO concede
    // admin, NÃO dá/tira `carbo_admin`/`carbo_ti` e NÃO mexe na conta de quem
    // é administrador — senão o TI se promovia sozinho, ou resetava a senha do
    // CEO e entrava na conta dele.
    let ehSuperAdmin = flags.includes("carbo_admin");
    if (!ehSuperAdmin) {
      const { data: hr, error: hrErr } = await supabaseAdmin.rpc("has_role", {
        _user_id: callingUser.id,
        _role: "admin",
      });
      // Leitura que falha FECHA: sem resposta, não é admin.
      ehSuperAdmin = !hrErr && hr === true;
    }

    const recusar = (msg: string, status = 403) =>
      new Response(
        JSON.stringify({ success: false, error: msg }),
        { status, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );

    // A conta-alvo é de administrador? (flag carbo_admin, liderança ou
    // has_role admin). Leitura que falha conta como SIM — o lado seguro.
    async function alvoEhAdmin(userId: string): Promise<boolean> {
      const { data: alvo, error: alvoErr } = await supabaseAdmin
        .from("profiles")
        .select("allowed_interfaces, department, secondary_department, funcao, secondary_funcao")
        .eq("id", userId)
        .maybeSingle();
      if (alvoErr) return true;
      if (alvo && (normFlags(alvo.allowed_interfaces).includes("carbo_admin") || ehLideranca(alvo))) return true;
      const { data: hr, error: hrErr } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
      return !!hrErr || hr === true;
    }

    const acoesSobreUsuario = ["reset_password", "update_user", "block_user", "unblock_user", "delete_user"];
    if (acoesSobreUsuario.includes(body.action) && body.userId && body.userId !== callingUser.id && !ehSuperAdmin) {
      if (await alvoEhAdmin(String(body.userId))) {
        return recusar("Só quem tem o Carbo Admin altera a conta de um administrador.");
      }
    }

    // ── Reset-password action ─────────────────────────────────────────────────
    if (body.action === "reset_password") {
      const { userId } = body;
      if (!userId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing userId" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      const senhaTemporaria = gerarSenhaTemporaria();
      const { error: resetError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: senhaTemporaria,
      });
      if (resetError) {
        return new Response(
          JSON.stringify({ success: false, error: resetError.message }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      // Força o usuário a refazer o primeiro login (trocar a senha no próximo acesso).
      // Mesma flag usada na criação — temp_password_expires_at=null pra não "expirar".
      await supabaseAdmin
        .from("profiles")
        .update({ password_must_change: true, temp_password_expires_at: null })
        .eq("id", userId);
      // A senha vai SÓ nesta resposta (campo `password` e na mensagem, que a
      // tela já mostrava). Não fica gravada em lugar nenhum além do Auth.
      return new Response(
        JSON.stringify({
          success: true,
          password: senhaTemporaria,
          message: `Senha redefinida para ${senhaTemporaria}`,
        }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    // ── Update user action — editar perfil existente (gestão) ─────────────────
    // Reusa o gate acima (command/head/TI). Atualiza só os campos enviados.
    if (body.action === "update_user") {
      const { userId } = body;
      if (!userId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing userId" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      const updates: Record<string, unknown> = {};
      if (body.fullName !== undefined) updates.full_name = body.fullName;
      if (body.department !== undefined) updates.department = body.department;
      if (body.funcao !== undefined) updates.funcao = body.funcao || null;
      if (body.secondaryDepartment !== undefined) updates.secondary_department = body.secondaryDepartment || null;
      if (body.secondaryFuncao !== undefined) updates.secondary_funcao = body.secondaryFuncao || null;
      if (body.escopo !== undefined) updates.escopo = body.escopo || null;
      if (body.managerUserId !== undefined) updates.manager_user_id = body.managerUserId || null;
      if (body.allowedInterfaces !== undefined) {
        if (!Array.isArray(body.allowedInterfaces) || body.allowedInterfaces.some((i: unknown) => typeof i !== "string")) {
          return recusar("allowedInterfaces inválido.", 400);
        }
        updates.allowed_interfaces = body.allowedInterfaces;
      }

      if (Object.keys(updates).length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Nada para atualizar" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // Compara com o que está gravado: só conta o que MUDA (a tela manda o
      // formulário inteiro, inclusive o que ninguém tocou).
      const { data: atual, error: atualErr } = await supabaseAdmin
        .from("profiles")
        .select("allowed_interfaces, department, secondary_department, funcao, secondary_funcao, escopo")
        .eq("id", userId)
        .maybeSingle();
      if (atualErr || !atual) {
        return recusar("Usuário não encontrado.", 404);
      }
      const muda = (campo: (typeof CAMPOS_DE_ACESSO)[number]) =>
        campo in updates && !mesmoValor(updates[campo], (atual as Record<string, unknown>)[campo]);

      if (userId === callingUser.id && CAMPOS_DE_ACESSO.some(muda)) {
        return recusar("Você não pode alterar o seu próprio acesso (interfaces, departamento, função ou escopo). Peça a outro administrador.");
      }

      if (!ehSuperAdmin) {
        if (muda("allowed_interfaces")) {
          const antes = new Set(normFlags(atual.allowed_interfaces));
          const depois = new Set(normFlags(updates.allowed_interfaces));
          const mexeEmAdmin = INTERFACES_SO_ADMIN.some((f) => antes.has(f) !== depois.has(f));
          if (mexeEmAdmin) {
            return recusar("Só quem tem o Carbo Admin dá ou tira o acesso ao Carbo Admin e ao Carbo TI.");
          }
        }
        const depoisPerfil = { ...atual, ...updates } as PerfilDeAcesso;
        const mexeEmLideranca = (["department", "secondary_department", "funcao", "secondary_funcao"] as const).some(muda);
        if (mexeEmLideranca && ehLideranca(depoisPerfil)) {
          return recusar("Só quem tem o Carbo Admin define função de liderança (CEO/head) ou o departamento Command.");
        }
      }

      const { error: updErr } = await supabaseAdmin
        .from("profiles")
        .update(updates)
        .eq("id", userId);

      if (updErr) {
        return new Response(
          JSON.stringify({ success: false, error: updErr.message }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    // ── Block / unblock — tira o acesso SEM apagar nada (gestão) ─────────────
    //
    // ⚠️ A trava é `auth.users.banned_until` (Admin API, `ban_duration`), não
    // uma coluna nossa em `profiles`. Uma coluna de perfil exigiria que os SETE
    // apps, o Hub e os dois portais lembrassem de checá-la — e o que esquecer
    // deixa entrar, calado. Banido no GoTrue é recusado ANTES de existir
    // sessão, em todo o ecossistema, sem nenhum app saber da regra.
    //
    // ⚠️ NADA é apagado e a SENHA não é tocada: `profiles`, `user_roles`,
    // `org_chart_nodes`, vendas, leads e OS ficam onde estão, e desbloquear
    // devolve o acesso com a mesma senha de sempre. É a diferença inteira para
    // o `delete_user` logo abaixo, que é irreversível.
    //
    // ⚠️ SESSÃO JÁ ABERTA morre em até 1 h, não na hora — o GoTrue confere o
    // banimento no login e na RENOVAÇÃO do token, então o access token que a
    // pessoa já tem vale até expirar. Para o caso urgente, some um
    // `reset_password` ao bloqueio.
    if (body.action === "block_user" || body.action === "unblock_user") {
      const bloquear = body.action === "block_user";
      const { userId, motivo } = body as { userId?: string; motivo?: string };
      if (!userId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing userId" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      // Bloquear a si mesmo tranca quem tem a chave para fora da própria casa:
      // só outro gestor conseguiria desfazer. Mesma guarda do delete_user.
      if (bloquear && userId === callingUser.id) {
        return new Response(
          JSON.stringify({ success: false, error: "Você não pode bloquear o seu próprio usuário." }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // 100 anos ≈ "para sempre". O GoTrue não tem banimento sem prazo, e uma
      // data curta faria o acesso VOLTAR sozinho, sem ninguém decidir isso —
      // que é o oposto do pedido.
      const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ban_duration: bloquear ? "876000h" : "none",
      });
      if (banErr) {
        return new Response(
          JSON.stringify({ success: false, error: banErr.message }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // O log é HISTÓRICO, não estado — quem responde "está bloqueado?" é o
      // `banned_until`. Falhar aqui não desfaz o bloqueio: o acesso já está
      // fechado, e perder a linha de auditoria é menos grave que deixar a
      // pessoa entrar porque o insert caiu.
      const { error: logErr } = await supabaseAdmin.from("carbo_usuario_bloqueio_log").insert({
        user_id: userId,
        acao: bloquear ? "bloqueado" : "desbloqueado",
        motivo: (motivo ?? "").trim() || null,
        por: callingUser.id,
      });
      if (logErr) console.error("[bloqueio] falhou ao gravar o log:", logErr.message);

      return new Response(
        JSON.stringify({ success: true, bloqueado: bloquear }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    // ── Delete user action — apaga o usuário e libera a vaga (gestão) ─────────
    // Reusa o gate acima (command/head/TI). Remove auth + profile + vínculos,
    // soltando as referências (subordinados / org chart) pra não orfanar FKs.
    if (body.action === "delete_user") {
      const { userId } = body;
      if (!userId) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing userId" }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }
      // Não deixa o gestor se auto-apagar.
      if (userId === callingUser.id) {
        return new Response(
          JSON.stringify({ success: false, error: "Você não pode apagar o seu próprio usuário." }),
          { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // 1) Solta referências que apontam pra este usuário (evita FK órfã).
      await supabaseAdmin.from("profiles").update({ manager_user_id: null }).eq("manager_user_id", userId);
      await supabaseAdmin.from("org_chart_nodes").update({ reports_to: null }).eq("reports_to", userId);

      // 2) Remove vínculos do próprio usuário.
      await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
      await supabaseAdmin.from("org_chart_nodes").delete().eq("user_id", userId);

      // 3) Remove o profile (libera username/seat). Se houver FK restritiva
      //    (ex.: pedidos/leads), o erro é devolvido pra gestão tratar os dados.
      const { error: profDelErr } = await supabaseAdmin.from("profiles").delete().eq("id", userId);
      if (profDelErr) {
        return new Response(
          JSON.stringify({ success: false, error: `Não foi possível apagar: ${profDelErr.message}. Esse usuário ainda tem dados vinculados (pedidos/leads). Remova-os antes.` }),
          { status: 409, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      // 4) Remove o usuário de auth (libera o e-mail/login de vez).
      const { error: authDelErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (authDelErr) {
        return new Response(
          JSON.stringify({ success: false, error: authDelErr.message }),
          { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
        );
      }

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    const {
      fullName,
      department,
      role,
      funcao,
      escopo,
      hierarchyLevel,
      managerUserId,
      allowedInterfaces,
    } = body as CreateMemberRequest;

    if (!fullName || !department || !role) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing required fields: fullName, department, role" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!PAPEIS_PERMITIDOS.includes(String(role))) {
      return recusar(`Papel inválido: ${String(role)}`, 400);
    }
    if (PAPEIS_SO_ADMIN.includes(String(role)) && !ehSuperAdmin) {
      return recusar("Só quem tem o Carbo Admin cria usuário com papel de administrador.");
    }
    if (allowedInterfaces !== undefined
        && (!Array.isArray(allowedInterfaces) || allowedInterfaces.some((i) => typeof i !== "string"))) {
      return recusar("allowedInterfaces inválido.", 400);
    }
    if (!ehSuperAdmin) {
      const pedidas = normFlags(allowedInterfaces);
      if (INTERFACES_SO_ADMIN.some((f) => pedidas.includes(f))) {
        return recusar("Só quem tem o Carbo Admin dá o acesso ao Carbo Admin e ao Carbo TI.");
      }
      if (ehLideranca({
        department,
        secondary_department: body.secondaryDepartment,
        funcao,
        secondary_funcao: body.secondaryFuncao,
      })) {
        return recusar("Só quem tem o Carbo Admin define função de liderança (CEO/head) ou o departamento Command.");
      }
    }

    const deptPrefix = await resolveDeptPrefix(supabaseAdmin, department);
    if (!deptPrefix) {
      return new Response(
        JSON.stringify({ success: false, error: `Invalid department: ${department}` }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Generate username (e.g. OPS0001 or CGC0001 with custom sigla)
    const { data: username, error: usernameError } = await supabaseAdmin.rpc("generate_username", {
      dept_prefix: deptPrefix,
    });

    if (usernameError || !username) {
      console.error("Username generation error:", usernameError);
      return new Response(
        JSON.stringify({
          success: false,
          error: `Falha ao gerar o login (${deptPrefix}): ${usernameError?.message ?? "sem resposta"}`,
        }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Use internal placeholder email — user sets real email on first login
    const placeholderEmail = `${(username as string).toLowerCase()}${EMAIL_PROVISORIO}`;

    const senhaTemporaria = gerarSenhaTemporaria();
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: placeholderEmail,
      password: senhaTemporaria,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (authError) {
      console.error("createUser error:", username, authError.message);
      // Login cujo e-mail provisório já existe no Auth (conta sem perfil, ou
      // perfil que perdeu o username): o gerador o considerou livre. Dizer
      // QUAL é o que deixa o TI resolver; "non-2xx" sozinho não diz nada.
      const jaExiste = /already (been )?registered|already exists/i.test(authError.message);
      return new Response(
        JSON.stringify({
          success: false,
          error: jaExiste
            ? `O login ${username} já existe no Auth sem perfil correspondente (${placeholderEmail}). Avise o TI para liberar esse número.`
            : `Falha ao criar o usuário no Auth: ${authError.message}`,
        }),
        { status: jaExiste ? 409 : 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const newUserId = authData.user.id;

    // Use upsert to handle race condition: Supabase trigger may create the profile
    // row before or after this call — upsert covers both cases.
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .upsert({
        id:                   newUserId,
        full_name:            fullName,
        email:                placeholderEmail,
        username:             username,
        department:           department,
        password_must_change: true,
        temp_password_expires_at: null,
        created_by_manager:   callingUser.id,
        status:               "approved",
        manager_user_id:      managerUserId || callingUser.id,
        funcao:               funcao || null,
        secondary_department: body.secondaryDepartment || null,
        secondary_funcao:     body.secondaryFuncao || null,
        escopo:               escopo || null,
        allowed_interfaces:   allowedInterfaces || ["carbo_ops"],
      }, { onConflict: "id" });

    if (profileError) {
      console.error("Profile update error:", profileError);
    }

    // Link org_chart_node to this auth user by exact name match (if pre-existing node)
    const { data: updatedNodes } = await supabaseAdmin
      .from("org_chart_nodes")
      .update({ user_id: newUserId, email: placeholderEmail })
      .eq("full_name", fullName)
      .is("user_id", null)
      .select("id");

    // If no pre-existing node was found, create one so the Team edit modal works
    if (!updatedNodes || updatedNodes.length === 0) {
      await supabaseAdmin
        .from("org_chart_nodes")
        .insert({
          user_id:         newUserId,
          full_name:       fullName,
          email:           placeholderEmail,
          department:      department,
          hierarchy_level: hierarchyLevel || 6,
          reports_to:      managerUserId || null,
        });
    }

    // Set user role (insert — new user has no role row yet)
    const { error: roleError } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: newUserId, role });

    if (roleError) {
      console.error("Role insert error:", roleError);
    }

    return new Response(
      // A senha temporária vai SÓ nesta resposta — a tela "Conta criada!" a
      // mostra uma vez. Não fica gravada em lugar nenhum além do Auth.
      JSON.stringify({ success: true, data: { userId: newUserId, username, password: senhaTemporaria } }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: unknown) {
    console.error("Error in create-team-member function:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { "Content-Type": "application/json", ...getCorsHeaders(req) } }
    );
  }
});
