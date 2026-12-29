// Fixtures do quadro de Reenvios (dados FICTÍCIOS). IDÊNTICO nos três apps da Esteira.
const dia = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
const data = (n: number) => dia(n).slice(0, 10);

const R = (i: number, coluna: string, cliente: string, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-0000000009${String(i).padStart(2, "0")}`, bling_id: 9900 + i, coluna, alerta: null, alerta_titulo: null,
  origem: "caso", motivo: "nao_recebeu", observacao: null, criado_em: dia(i % 9 + 1),
  pedido: `CZ2026120${300 + i}`, canal: i % 3 ? "PayT" : "Nuvemshop", cliente, cliente_fone: `5584991${String(230000 + i * 37)}`,
  cidade: ["Natal", "Recife", "Fortaleza", "João Pessoa"][i % 4], uf: ["RN", "PE", "CE", "PB"][i % 4], data_pedido: data(20 + i),
  me_id: null, vinculo: null, rastreio_digitado: null, codigo: null, transportadora: null, url_rastreio: null, etiqueta_em: null,
  postado_em: null, entregue_em: null, previsao: null, ultimo_titulo: null, ultimo_em: null, ultimo_local: null, consultado_em: null,
  nao_enviar_em: null, nao_enviar_motivo: null,
  caso: { id: `c-${i}`, tipo: "nao_recebeu", status: "aberto", passo: "reenvio", desfecho: null }, reembolso: null, ...extra,
});
const etiqueta = (i: number, transportadora = "Jadlog") => ({
  me_id: `me-${i}`, vinculo: "mesmo_pedido", codigo: `ME26${String(1000000 + i * 7919)}BR`, transportadora,
  url_rastreio: "https://rastreio.exemplo.com.br/x", etiqueta_em: dia(1),
  etiqueta_situacao: "gerado", protocolo: `ORD-202612${String(100 + i)}`, gerado_em: dia(1), conferido_me_em: dia(0),
});

export const REENVIOS = [
  R(1, "aguardando", "Luana Pereira"),
  R(2, "aguardando", "Carlos Menezes", { motivo: "avaria", caso: { id: "c-2", tipo: "avaria", status: "aberto", passo: "troca", desfecho: null }, reembolso: "reembolso_integral" }),
  R(3, "aguardando", "Fernanda Souza", { origem: "tratativa", motivo: null, caso: null, observacao: "Reenviar kit 5 frascos" }),
  R(4, "etiqueta", "Paulo Ribeiro", { ...etiqueta(4) }),
  R(5, "etiqueta", "Beatriz Teixeira", { ...etiqueta(5, "J&T Express"), vinculo: "documento", motivo: "faltante" }),
  R(6, "em_transito", "Diego Antunes", { ...etiqueta(6), etiqueta_situacao: "postado", postado_em: dia(2), ultimo_titulo: "Objeto em trânsito", ultimo_em: dia(1), ultimo_local: "Recife/PE", previsao: data(-3) }),
  R(7, "em_transito", "Renata Campos", { ...etiqueta(7, "Correios"), vinculo: "codigo", etiqueta_situacao: "postado", postado_em: dia(3), ultimo_titulo: "Saiu para entrega", ultimo_em: dia(0), previsao: data(0) }),
  R(8, "em_transito", "Igor Fonseca", { ...etiqueta(8), origem: "melhor_envio", motivo: null, caso: null, etiqueta_situacao: "postado", postado_em: dia(1), ultimo_titulo: "Objeto coletado", ultimo_em: dia(1), previsao: data(-5) }),
  R(9, "problema", "Marina Lopes", { ...etiqueta(9, "J&T Express"), etiqueta_situacao: "postado", postado_em: dia(6), alerta: "avaria", alerta_titulo: "Objeto avariado", ultimo_titulo: "Objeto avariado", ultimo_em: dia(1), observacao: "Cliente avisado. Novo envio sai amanhã." }),
  R(10, "problema", "Thiago Barros", { ...etiqueta(10), etiqueta_situacao: "postado", postado_em: dia(12), alerta: "atrasado", ultimo_titulo: "Objeto em trânsito", ultimo_em: dia(5), previsao: data(4) }),
  R(14, "problema", "Helena Duarte", { ...etiqueta(14, "Correios"), etiqueta_situacao: "postado", postado_em: dia(20), alerta: "parado", ultimo_titulo: "Seu pacote está em movimentação", ultimo_em: dia(11), ultimo_local: "Aracaju/SE", previsao: null, motivo: "devolvido" }),
  R(15, "problema", "Otávio Reis", { ...etiqueta(15), etiqueta_situacao: "postado", postado_em: dia(9), alerta: "atrasado", ultimo_titulo: "Objeto em trânsito", ultimo_em: dia(2), previsao: data(1), motivo: "atraso" }),
  R(11, "entregue", "Aline Costa", { ...etiqueta(11), etiqueta_situacao: "entregue", postado_em: dia(8), entregue_em: dia(2), ultimo_titulo: "Entregue", ultimo_em: dia(2), caso: { id: "c-11", tipo: "nao_recebeu", status: "encerrado", passo: "reenvio", desfecho: "reenvio" } }),
  R(12, "entregue", "Bruno Dias", { ...etiqueta(12, "Correios"), etiqueta_situacao: "entregue", postado_em: dia(9), entregue_em: dia(4), ultimo_titulo: "Entregue", ultimo_em: dia(4) }),
  R(13, "nao_enviar", "Sílvia Prado", { nao_enviar_em: dia(1), nao_enviar_motivo: "Cliente preferiu o reembolso" }),
  R(16, "nao_enviar", "Fábio Moreira", { ...etiqueta(16, "Correios"), etiqueta_situacao: "postado", postado_em: dia(7), nao_enviar_em: dia(0), nao_enviar_motivo: "Devolução pedida por nós: cliente preferiu o reembolso", motivo: "atraso" }),
];

const CANDIDATAS = [
  { me_id: "me-x1", codigo: "ME261234567BR", protocolo: "ORD-202612-1", transportadora: "Jadlog", destinatario: "Luana Pereira", cep: "59000100", criado_em: dia(0), situacao: "gerado", porque: "mesmo documento" },
  { me_id: "me-x2", codigo: null, protocolo: "ORD-202612-2", transportadora: "Correios", destinatario: "Luana P.", cep: "59000100", criado_em: dia(1), situacao: "pago", porque: "mesmo CEP" },
];

export const RPC_FX: Record<string, unknown> = {
  carbo_reenvios_quadro: () => ({ itens: REENVIOS, parado_dias: 7, lido_em: new Date().toISOString() }),
  carbo_reenvio_candidatas: () => CANDIDATAS,
  carbo_reenvio_vincular: () => ({ ok: true, etiqueta: true }),
  carbo_reenvio_desvincular: () => ({ ok: true }),
  carbo_reenvio_nao_enviar: () => ({ ok: true }),
  carbo_reenvio_anotar: () => ({ ok: true }),
  carbo_reenvio_criar: () => ({ ok: true, id: "novo" }),
};
