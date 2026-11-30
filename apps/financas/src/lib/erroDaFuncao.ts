// A mensagem de erro de uma edge function chamada por `functions.invoke`.
//
// ⚠️ Em resposta não-2xx o supabase-js só diz "Edge Function returned a non-2xx
// status code": o motivo de verdade (sem permissão, link de autorização vencido)
// está no CORPO. Sem isto, o 403 do bling-auth chegaria à tela como erro genérico.
export async function erroDaFuncao(error: unknown, reserva = "Erro ao chamar a função"): Promise<string> {
  let msg = (error as { message?: string } | null)?.message || reserva;
  try {
    const corpo = await (error as { context?: { json?: () => Promise<any> } } | null)?.context?.json?.();
    const texto = corpo?.error ?? corpo?.erro ?? corpo?.mensagem;
    if (typeof texto === "string" && texto) msg = texto;
  } catch { /* mantém a genérica */ }
  return msg;
}
