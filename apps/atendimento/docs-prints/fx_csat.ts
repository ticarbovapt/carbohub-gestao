// Fixture do CSAT (Etapa 7b): dados FICTÍCIOS, gerados com o relógio de agora.
// O MESMO arquivo no Atendimento e no Admin.
const EQUIPE = [
  { id: "u-csat-1", nome: "Marina Alves" },
  { id: "u-csat-2", nome: "Rafael Costa" },
  { id: "u-csat-3", nome: "Júlia Mendes" },
];
const CLIENTES = ["Luana P.", "Carlos M.", "Fernanda S.", "Paulo R.", "Beatriz T.", "Diego A.", "Renata C.", "Igor F."];
const NOTAS = [5, 5, 4, 5, 3, 5, 4, 5, 2, 5, 4, 5, 5, 1, 4, 5];
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const k = (enviados: number, respondidos: number, satisfeitos: number, insatisfeitos: number, media: number) =>
  ({ enviados, falharam: 0, respondidos, satisfeitos, insatisfeitos, media });

export const csatResumo = (a: { p_pessoa?: string | null; p_de?: string; p_ate?: string }) => {
  const pessoa = a?.p_pessoa ?? null;
  const dias = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    const r = (i * 7) % 5 + 1;
    return { dia: d, respondidos: r, satisfeitos: Math.max(0, r - (i % 3 === 0 ? 1 : 0)) };
  });
  return {
    gerado_em: new Date().toISOString(), gestor: true, pessoa,
    config: { ativo: true, numeros: [{ id: "SAC", rotulo: "CarboZé SAC" }], intervalo_dias: 7, atraso_min: 2 },
    kpis: { atual: pessoa ? k(40, 26, 22, 2, 4.4) : k(118, 74, 61, 6, 4.3), anterior: pessoa ? k(35, 20, 16, 2, 4.2) : k(102, 61, 48, 7, 4.1) },
    distribuicao: pessoa ? [{ nota: 5, n: 16 }, { nota: 4, n: 6 }, { nota: 3, n: 2 }, { nota: 2, n: 1 }, { nota: 1, n: 1 }]
      : [{ nota: 5, n: 45 }, { nota: 4, n: 16 }, { nota: 3, n: 7 }, { nota: 2, n: 4 }, { nota: 1, n: 2 }],
    diario: dias,
    por_atendente: pessoa ? [] : [
      { id: EQUIPE[0].id, nome: EQUIPE[0].nome, ...k(48, 31, 28, 1, 4.6) },
      { id: EQUIPE[1].id, nome: EQUIPE[1].nome, ...k(40, 26, 22, 2, 4.4) },
      { id: EQUIPE[2].id, nome: EQUIPE[2].nome, ...k(30, 17, 11, 3, 3.8) },
    ],
    equipe: EQUIPE,
    ultimas: NOTAS.slice(0, 10).map((nota, i) => ({
      id: `c${i}`, numero_id: "SAC", wa_id: `55119900000${i}`, cliente: CLIENTES[i % CLIENTES.length], nota,
      respondido_em: ha(20 + i * 95), resolvido_em: ha(25 + i * 95),
      atendente: EQUIPE[i % 3].id, atendente_nome: pessoa ? (EQUIPE.find((e) => e.id === pessoa)?.nome ?? null) : EQUIPE[i % 3].nome,
      numero: "CarboZé SAC",
    })),
  };
};
