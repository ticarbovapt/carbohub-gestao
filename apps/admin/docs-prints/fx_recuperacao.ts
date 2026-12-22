// Fixture de "Recuperação e recompra": séries FICTÍCIAS, geradas para o período pedido.
const dias = (de: string, ate: string) => {
  const v: string[] = [];
  for (const d = new Date(`${de}T12:00:00Z`); d.toISOString().slice(0, 10) <= ate; d.setUTCDate(d.getUTCDate() + 1)) v.push(d.toISOString().slice(0, 10));
  return v;
};
const onda = (i: number, base: number, amp: number) => Math.max(0, Math.round(base + amp * Math.sin(i / 2.3) + ((i * 7) % 5) - 2));
const carrinho = (de: string, ate: string, fator: number) => dias(de, ate).map((dia, i) => {
  const pessoas = onda(i, 46 * fator, 12);
  const com_telefone = Math.round(pessoas * 0.93);
  const abordados = Math.round(com_telefone * 0.88);
  const recuperados = Math.round(pessoas * (0.17 + 0.05 * Math.sin(i / 4)) * fator);
  const com_msg = Math.round(recuperados * 0.62);
  return {
    dia, pessoas, carrinhos: Math.round(pessoas * 1.12), valor: pessoas * 148, com_telefone, abordados,
    mensagens: Math.round(abordados * 1.9), responderam: Math.round(abordados * 0.21), recuperados, recuperados_com_msg: com_msg,
    valor_recuperado: recuperados * 146, valor_recuperado_com_msg: com_msg * 146,
  };
});
const recompra = (de: string, ate: string, fator: number) => dias(de, ate).map((dia, i) => {
  const ofertados = onda(i, 28 * fator, 8);
  const recompraram = Math.round(ofertados * (0.09 + 0.03 * Math.cos(i / 3)) * fator);
  return { dia, ofertados, mensagens: Math.round(ofertados * 3.4), responderam: Math.round(ofertados * 0.14), recompraram, valor: recompraram * 162, soma_dias: recompraram * 6, responderam_recompraram: Math.round(recompraram * 0.4) };
});
const menos = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

// Quadro de carrinho da Esteira: pessoas FICTÍCIAS, com tentativas repetidas.
const haMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const car = (id: number, cliente: string, fone: string | null, min: number, coluna: string, total = 149.5) => ({
  checkout_id: id, abandonado_em: haMin(min), completado_em: coluna === "recuperado" ? haMin(min - 30) : null, cliente, telefone: fone,
  email: `${cliente.split(" ")[0].toLowerCase()}@exemplo.com`, total, itens: 1, produtos: "CarboZé Kit 5 Frascos 100ml", link: "https://exemplo.com/carrinho",
  msg1_em: null, msg2_em: null, msg3_em: null, recuperado: coluna === "recuperado", tem_telefone: !!fone, tem_mais_novo: coluna === "duplicado",
  minutos_parado: min, proxima_em: coluna === "aberto" ? new Date(Date.now() + 9 * 60_000).toISOString() : null, coluna,
});
const CARRINHOS = [
  car(1, "Luana Pereira", "84981001200", 6, "aberto"),
  car(2, "Carlos Menezes", "84981011237", 200, "msg1"), car(3, "Carlos Menezes", "84981011237", 260, "duplicado"), car(4, "Carlos Menezes", "84981011237", 300, "duplicado"),
  car(5, "Fernanda Souza", "84981021274", 1500, "msg2", 119.6),
  car(6, "Paulo Ribeiro", "84981031311", 4000, "recuperado"), car(7, "Paulo Ribeiro", "84981031311", 4100, "recuperado"),
  car(8, "Beatriz Teixeira", "84981041348", 9000, "perdido"), car(9, "Beatriz Teixeira", "84981041348", 9100, "duplicado"),
  car(10, "Diego Antunes", "84981051385", 12000, "perdido", 59.9),
  car(11, "Renata Campos", null, 700, "sem_telefone"),
  car(12, "Igor Fonseca", "84981071459", 20000, "historico"),
];

export const RPC_FX: Record<string, unknown> = {
  carbo_carrinho_quadro: () => CARRINHOS,
  carbo_recuperacao_historico: () => ({ desde: "2026-06-30", carrinho: { pessoas: 8420, recuperados: 1263, valor_recuperado: 184398 }, recompra: { ofertados: 3120, recompraram: 293, valor: 47466, soma_dias: 1758 } }),
  carbo_recuperacao_painel: (a: { p_de: string; p_ate: string }) => {
    const n = dias(a.p_de, a.p_ate).length;
    const ad = menos(a.p_de, n), aa = menos(a.p_de, 1);
    return {
      de: a.p_de, ate: a.p_ate, anterior_de: ad, anterior_ate: aa, gerado_em: new Date().toISOString(),
      carrinho: carrinho(a.p_de, a.p_ate, 1), recompra: recompra(a.p_de, a.p_ate, 1),
      carrinho_anterior: carrinho(ad, aa, 0.85), recompra_anterior: recompra(ad, aa, 0.8),
      recompra_fluxo: [{ fluxo: "frasco", ofertados: 512, recompraram: 61, valor: 9882 }, { fluxo: "sache", ofertados: 294, recompraram: 22, valor: 3564 }],
    };
  },
};
