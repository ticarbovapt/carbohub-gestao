// ─────────────────────────────────────────────────────────────────────────────
// Assistente do site — o que a tela sabe sobre as conversas do Roberto (o chat
// de carbovapt.com). As ETAPAS vêm do servidor (`_shared/vaptChat.ts`, CHECK da
// 20261311); as COLUNAS são daqui: cada uma junta as etapas em que o time faz a
// mesma coisa com a pessoa.
// ⚠️ Etapa nova no servidor entra numa coluna aqui, senão o cartão não aparece
// em coluna nenhuma (a função do banco só devolve as etapas pedidas).
// ─────────────────────────────────────────────────────────────────────────────

export interface ColunaAssistente { id: string; rotulo: string; etapas: string[]; ponto: string }

export const COLUNAS: ColunaAssistente[] = [
  { id: "contato", rotulo: "Deixou o contato", etapas: ["contato"], ponto: "bg-slate-400" },
  { id: "sem-centro", rotulo: "Sem Centro", etapas: ["sem_centro"], ponto: "bg-zinc-400" },
  { id: "preco", rotulo: "Viu o preço", etapas: ["orcamento"], ponto: "bg-sky-500" },
  { id: "duvida", rotulo: "Com dúvida", etapas: ["duvida"], ponto: "bg-violet-500" },
  { id: "agendar", rotulo: "Quis agendar", etapas: ["quer_agendar", "pagamento_escolhido"], ponto: "bg-amber-500" },
  { id: "pagamento", rotulo: "No pagamento", etapas: ["pagamento_aberto", "pagamento_falhou", "pagamento_informado", "pago", "nota_fiscal"], ponto: "bg-orange-500" },
  { id: "terminou", rotulo: "Terminou", etapas: ["resumo_pronto", "confirmacao"], ponto: "bg-emerald-500" },
  { id: "licenciamento", rotulo: "Licenciamento", etapas: ["ficha_iniciada", "ficha"], ponto: "bg-teal-500" },
];

export const ROTULO_ETAPA: Record<string, string> = {
  inicio: "Início",
  contato: "Deixou o contato",
  sem_centro: "Sem Centro Autorizado",
  orcamento: "Viu o preço",
  duvida: "Pediu o consultor",
  quer_agendar: "Quis agendar",
  pagamento_escolhido: "Escolheu a forma de pagamento",
  pagamento_aberto: "Abriu o pagamento",
  pagamento_falhou: "Link de pagamento falhou",
  pagamento_informado: "Chat informou pagamento",
  pago: "Pagou e não terminou a conversa",
  nota_fiscal: "Passou os dados da nota",
  resumo_pronto: "Terminou a conversa",
  confirmacao: "Terminou a conversa",
  ficha_iniciada: "Começou a ficha de licenciamento",
  ficha: "Ficha de licenciamento",
};

export const ROTULO_EVENTO: Record<string, string> = {
  contato_informado: "Informou nome e WhatsApp",
  sem_centro: "Sem Centro Autorizado na região",
  orcamento_apresentado: "Viu o Centro e o preço",
  quer_agendar: "Tocou em Quero agendar",
  pagamento_escolhido: "Escolheu a forma de pagamento",
  checkout_aberto: "Recebeu o link de pagamento",
  checkout_falhou: "Link de pagamento falhou",
  pagamento_aprovado: "Chat informou pagamento",
  nota_fiscal: "Passou os dados da nota fiscal",
  resumo_pronto: "Terminou a conversa",
  confirmacao_whatsapp: "Terminou a conversa",
  ficha_iniciada: "Começou a ficha de licenciamento",
  ficha_licenciamento: "Preencheu a ficha de licenciamento",
  whatsapp_botao: "Abriu o WhatsApp",
};

/** Quantos cartões cada coluna mostra de início, e de quanto em quanto cresce. */
export const PASSO = 30;
/** O teto do banco por coluna (`carbo_vapt_chat_quadro`). */
export const TETO = 300;

export const PERIODOS = [
  { dias: 7, rotulo: "7 dias" },
  { dias: 30, rotulo: "30 dias" },
  { dias: 90, rotulo: "90 dias" },
] as const;

export type Situacao = "abertas" | "atendidas" | "todas";
export const SITUACOES: { id: Situacao; rotulo: string }[] = [
  { id: "abertas", rotulo: "A atender" },
  { id: "atendidas", rotulo: "Atendidas" },
  { id: "todas", rotulo: "Todas" },
];

export function haQuanto(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

export const soDigitos = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

/** `(84) 99999-0000` a partir do que o chat guardou (com ou sem 55, com ou sem máscara). */
export function foneBr(telefone: string | null | undefined): string {
  const d = soDigitos(telefone);
  const local = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return telefone ?? "";
}

/**
 * A busca das Conversas com 10+ dígitos acha a pessoa pela chave do telefone em
 * todos os números. ⚠️ Não monta `?de=`: o wa_id nem sempre tem o 9.
 */
export function linkDasConversas(telefone: string | null | undefined): string | null {
  const d = soDigitos(telefone);
  const local = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  return local.length >= 10 ? `/conversas?busca=${local}` : null;
}

export function documentoBr(doc: string | null | undefined): string {
  const d = soDigitos(doc);
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  return doc ?? "";
}
