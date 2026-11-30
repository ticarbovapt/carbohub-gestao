import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { exigirTimeInterno } from "../_shared/portaria.ts";

// ⚠️ Auditoria de 30/11/2026: esta função não conferia NADA e era um proxy de
// LLM público com a `LOVABLE_API_KEY` (custo sem teto), aceitando inclusive
// mensagens `system` vindas do corpo — quem chamasse reescrevia as instruções.
// Hoje: só pessoa do time interno logada (a anon key não passa) e só os papéis
// `user`/`assistant` do corpo; o `system` é sempre o NOSSO.
const PAPEIS_DO_CORPO = new Set(["user", "assistant"]);
const MAX_MENSAGENS = 60;
const MAX_CARACTERES = 20_000;

const ALLOWED_ORIGINS = [
  "https://controle.carbohub.com.br",
  "https://carbohub.com.br",
  "https://www.carbohub.com.br",
  "https://admin.carbohub.com.br",
  "https://sales.carbohub.com.br",
  "https://ops.carbohub.com.br",
  "https://mkt.carbohub.com.br",
  "http://localhost:8080",
  "http://localhost:8082",
  "http://localhost:5173",
  "http://localhost:3000",
];

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Vary": "Origin",
  };
}

const SYSTEM_PROMPT = `Você é o Assistente IA da plataforma CARBO CORE — Plataforma Corporativa Inteligente.

Seu papel é ajudar os usuários com:
- Dúvidas sobre Ordens de Produção (OP), fluxo operacional e checklists
- Análise de dados de licenciados, máquinas e pedidos
- Sugestões de melhoria operacional e estratégica
- Explicação de métricas, KPIs e alertas do sistema
- Orientação sobre funcionalidades da plataforma
- Redação e padronização de textos corporativos

Diretrizes:
- Responda sempre em português brasileiro
- Seja conciso e objetivo
- Use linguagem profissional mas acessível
- Quando relevante, sugira ações específicas na plataforma
- Se não souber algo, diga honestamente`;

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const erro = (mensagem: string, status: number) =>
    new Response(JSON.stringify({ error: mensagem }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") return erro("Use POST", 405);

  const porta = await exigirTimeInterno(req);
  if (!porta.ok) return erro(porta.mensagem, porta.status);

  try {
    const corpo = await req.json().catch(() => null) as { messages?: unknown } | null;
    const bruto = corpo?.messages;
    if (!Array.isArray(bruto) || bruto.length === 0) return erro("Envie `messages`.", 400);
    if (bruto.length > MAX_MENSAGENS) return erro(`No máximo ${MAX_MENSAGENS} mensagens por conversa.`, 400);
    const messages: { role: string; content: string }[] = [];
    for (const m of bruto as { role?: unknown; content?: unknown }[]) {
      const role = String(m?.role ?? "");
      if (!PAPEIS_DO_CORPO.has(role)) return erro("Papel de mensagem não aceito (só user e assistant).", 400);
      if (typeof m?.content !== "string") return erro("Conteúdo de mensagem inválido.", 400);
      if (m.content.length > MAX_CARACTERES) return erro("Mensagem longa demais.", 400);
      messages.push({ role, content: m.content });
    }
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    const response = await fetch(
      "https://ai.gateway.lovable.dev/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-3-flash-preview",
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            ...messages,
          ],
          stream: true,
        }),
      }
    );

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Limite de requisições excedido. Tente novamente em breve." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "Créditos de IA insuficientes." }),
          { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const t = await response.text();
      console.error("AI gateway error:", response.status, t);
      return new Response(
        JSON.stringify({ error: "Erro no gateway de IA" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("ai-chat error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
