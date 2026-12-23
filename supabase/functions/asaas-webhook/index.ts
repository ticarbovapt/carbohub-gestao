// ─────────────────────────────────────────────────────────────────────────────
// asaas-webhook — o aviso do Asaas: pago, recusado, cancelado, expirado
//
// verify_jwt = false — quem chama é o Asaas. Ele manda, no cabeçalho
// `asaas-access-token`, o token que NÓS cadastramos no painel dele
// (`ASAAS_WEBHOOK_TOKEN`). Sem o segredo no servidor: 500. Token errado: 401.
//
// ⚠️ O Asaas só aceita **200** como "recebi". Qualquer outro código conta como
//    falha, e 15 falhas seguidas PAUSAM a fila dele (os avisos ficam guardados
//    lá por 14 dias e somem). Por isso aviso que não interessa volta 200.
// ⚠️ Ele entrega "pelo menos uma vez": a repetição morre no id do evento
//    (`carbo_vapt_chat_asaas_evento`).
// Hoje só o assistente do site (20261315) usa. Outro uso do Asaas entra aqui,
// olhando o que o aviso referencia.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from "npm:@supabase/supabase-js@2.39.3";
import { atenderAviso } from "../_shared/vaptPagamento.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve((req) => atenderAviso(req, {
  token: (Deno.env.get("ASAAS_WEBHOOK_TOKEN") ?? "").trim(),
  registrar: async (a, bruto) => {
    const { data, error } = await supabase.rpc("carbo_vapt_chat_asaas_evento", { p_id: a.id, p_evento: a.evento, p_payload: bruto });
    if (error) throw new Error(error.message);
    return data === true;
  },
  marcar: async (checkoutId, conversa, estado, pagamentoId) => {
    const { error } = await supabase.rpc("carbo_vapt_chat_pagamento_marcar", {
      p_checkout_id: checkoutId, p_conversa: conversa, p_estado: estado, p_pagamento_id: pagamentoId,
    });
    if (error) throw new Error(error.message);
  },
}));
