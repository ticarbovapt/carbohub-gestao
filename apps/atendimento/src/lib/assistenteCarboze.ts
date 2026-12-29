// ─────────────────────────────────────────────────────────────────────────────
// Assistente CarboZé — o que a tela sabe sobre os pedidos de atendimento que
// chegam pelo Zé (20261329). A SITUAÇÃO é calculada no banco, da conversa do
// WhatsApp (`carbo_assistente_sac_situacoes`); as COLUNAS são daqui.
// ⚠️ Situação nova no banco entra numa coluna aqui, senão o cartão some da tela.
// ⚠️ Os assuntos são os de `ASSUNTOS` em `supabase/functions/_shared/zeChat.ts`.
// ─────────────────────────────────────────────────────────────────────────────
import { soDigitos } from "@/lib/assistenteSite";

export type Situacao = "chamar" | "enviada" | "respondeu" | "atendimento" | "sem_resposta" | "resolvido";

export const COLUNAS: { id: Situacao; rotulo: string; ponto: string }[] = [
  { id: "chamar", rotulo: "Falta chamar", ponto: "bg-rose-500" },
  { id: "enviada", rotulo: "Mensagem enviada", ponto: "bg-sky-500" },
  { id: "respondeu", rotulo: "Respondeu", ponto: "bg-amber-500" },
  { id: "atendimento", rotulo: "Em atendimento", ponto: "bg-violet-500" },
  { id: "sem_resposta", rotulo: "Não respondeu", ponto: "bg-zinc-400" },
  { id: "resolvido", rotulo: "Resolvido", ponto: "bg-emerald-500" },
];
export const rotuloDaSituacao = (s: string) => COLUNAS.find((c) => c.id === s)?.rotulo ?? s;

const ASSUNTO: Record<string, string> = {
  duvida: "Dúvida",
  fds: "FDS",
  pedido: "Onde está o pedido",
  produto: "Problema com o produto",
  troca: "Troca ou devolução",
  outro: "Outro assunto",
  carga_onde: "Onde está a carga",
  carga_quando: "Quando a carga chega",
  parceiro_produto: "Problema com o produto",
};
export const rotuloDoAssunto = (a: string) => ASSUNTO[a] ?? a;
/** Quem veio por "Já sou parceiro". */
export const ehParceiro = (a: string) => a === "carga_onde" || a === "carga_quando" || a === "parceiro_produto";

const MOTIVO: Record<string, string> = {
  desligado: "O envio automático está desligado",
  modelo_nao_aprovado: "O modelo ainda não foi aprovado na Meta",
  engano: "Esta pessoa já disse que não pediu atendimento",
  teto_do_dia: "Limite de mensagens do dia",
  teto_da_origem: "Muitos pedidos do mesmo lugar em uma hora",
};
/** Por que a mensagem não saiu, para quem vai chamar à mão. */
export function porQueNaoSaiu(c: { msg_status: string | null; msg_motivo: string | null; msg_erro: string | null; falhou: boolean }): string | null {
  if (c.falhou) return c.msg_erro ? `A Meta não entregou: ${c.msg_erro}` : "A Meta não entregou";
  if (c.msg_status === "nao_enviada") return MOTIVO[c.msg_motivo ?? ""] ?? "Não enviada";
  return c.msg_status ? null : "Não enviada";
}

/**
 * A conversa certa quando sabemos o número da pessoa no WhatsApp; senão, a busca
 * pelo telefone (o `wa_id` nem sempre tem o 9, então não dá para montar daqui).
 */
export function linkDaConversa(c: { wa_id: string | null; numero_id: string | null; telefone: string }): string {
  if (c.wa_id && c.numero_id) return `/conversas?numero=${c.numero_id}&de=${c.wa_id}`;
  return `/conversas?busca=${soDigitos(c.telefone)}`;
}
