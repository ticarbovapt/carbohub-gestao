// ─────────────────────────────────────────────────────────────────────────────
// ze-chat-lead — recebe os contatos do Zé, o assistente do CarboZé
//
// "Quero ser parceiro" → card no Carbo Sales (/assistente/parceiros), pela
// `carbo_assistente_parceiro` (20261322). As regras estão em `_shared/zeChat.ts`.
//
// verify_jwt = false — quem chama é o navegador de um visitante, sem login, e
// por isso não há segredo aqui. A guarda: só as origens do Zé, corpo com teto,
// campos conhecidos e o freio de volume no banco.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { atender, type EnvioParceiro } from "../_shared/zeChat.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** O freio só precisa saber que é o mesmo: guarda um resumo do IP, nunca o IP. */
async function resumirOrigem(ip: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${ip}|${SERVICE_ROLE_KEY}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

async function registrar(e: EnvioParceiro, origem: string): Promise<{ ok: boolean; motivo?: string }> {
  const { data, error } = await supabase.rpc("carbo_assistente_parceiro", {
    p_conversa: e.conversa,
    p_nome: e.nome,
    p_cidade: e.cidade,
    p_uf: e.uf,
    p_telefone: e.telefone,
    p_perfil: e.perfil,
    p_segmento: e.segmento,
    p_dados: e.dados,
    p_pagina: e.pagina,
    p_origem: origem,
  });
  if (error) throw new Error(error.message);
  const r = (data ?? {}) as { ok?: boolean; motivo?: string };
  return { ok: r.ok === true, motivo: r.motivo };
}

Deno.serve((req) => atender(req, { registrar, resumirOrigem }));
