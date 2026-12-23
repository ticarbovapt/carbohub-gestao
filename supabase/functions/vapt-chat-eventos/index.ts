// ─────────────────────────────────────────────────────────────────────────────
// vapt-chat-eventos — recebe os eventos do assistente do site (carbovapt.com)
//
// O Roberto, o chat da landing page do CarboVapt, manda um POST por etapa da
// conversa. Esta função confere, limpa e grava em `carbo_vapt_chat_conversas`
// e `carbo_vapt_chat_eventos` (20261311), pela `carbo_vapt_chat_registrar`.
//
// verify_jwt = false — quem chama é o navegador de um visitante, sem login.
// Por isso NÃO há segredo aqui (segredo em página pública não é segredo), e a
// proteção é outra, toda em `_shared/vaptChat.ts`:
//   · só aceita as origens do site (filtro de navegador, não autenticação);
//   · corpo com teto de 16 KB, só campos conhecidos, cada um com tamanho máximo;
//   · a etapa é decidida pelo tipo do evento; "pago" nunca vem daqui;
//   · freio de volume no banco, por conversa e por origem.
//
// O que esta função NÃO faz: cobrança. O pagamento e a confirmação dele são de
// outra função, com segredo, quando o provedor estiver ligado.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { atender, type EventoLimpo } from "../_shared/vaptChat.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/**
 * O freio por origem não precisa do IP, só de saber que é o mesmo: guarda o
 * resumo SHA-256 do IP com a chave do servidor por tempero (que nunca sai
 * daqui), cortado em 32 caracteres. Não dá para voltar dele ao endereço.
 */
async function resumirOrigem(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${ip}|${SERVICE_ROLE_KEY}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

async function registrar(e: EventoLimpo, origem: string): Promise<{ ok: boolean; motivo?: string }> {
  const { data, error } = await supabase.rpc("carbo_vapt_chat_registrar", {
    p_conversa: e.conversa,
    p_tipo: e.tipo,
    p_dados: e.dados,
    p_retrato: e.retrato,
    p_teste: e.teste,
    p_quando: e.quando,
    p_pagina: e.pagina,
    p_origem: origem,
  });
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as { ok?: boolean; motivo?: string };
  return { ok: r.ok === true, motivo: r.motivo };
}

/** O envio está ligado e o modelo de cada tipo está aprovado na conta do número? (20261316) */
async function confirmacao(): Promise<{ agenda: boolean; consultor: boolean }> {
  const { data: cfg, error } = await supabase.from("carbo_vapt_chat_confirmacao_config")
    .select("ativo, numero_id, modelo_agenda, modelo_consultor, idioma").maybeSingle();
  if (error) throw new Error(error.message);
  if (!cfg?.ativo) return { agenda: false, consultor: false };
  const aprovado = async (nome: string) => {
    const { data, error: e } = await supabase.rpc("carbo_vapt_chat_modelo_aprovado", { p_numero_id: cfg.numero_id, p_nome: nome, p_idioma: cfg.idioma });
    if (e) throw new Error(e.message);
    return data === true;
  };
  const [agenda, consultor] = await Promise.all([aprovado(cfg.modelo_agenda), aprovado(cfg.modelo_consultor)]);
  return { agenda, consultor };
}

Deno.serve((req) => atender(req, { registrar, resumirOrigem, confirmacao }));
