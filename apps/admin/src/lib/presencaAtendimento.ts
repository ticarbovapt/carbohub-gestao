// Presença da equipe de atendimento (migração 20261290): regras PURAS da
// leitura — o que a tela diz de cada pessoa. Teste em
// `src/test/atendimento/presenca.test.ts`.
//
// "Online" = o app Atendimento aberto e em uso (quem decide é o app do
// atendente; aqui só se lê). ⚠️ O registro começou no dia em que o app novo
// foi ao ar (`desde`): dia anterior NÃO tem medida, e a tela não mostra zero.

export interface PresencaPessoa {
  user_id: string;
  online: boolean;
  /** Última vez que o app avisou, em qualquer dia. Nulo = nunca. */
  visto_em: string | null;
  /** Minutos online no período pedido. */
  online_min: number;
  primeira: string | null;
  ultima: string | null;
  periodos: number;
}
export interface PresencaEquipe {
  agora: string; de: string; ate: string;
  /** Quando o registro começou. Nulo = ainda não há nenhuma presença gravada. */
  desde: string | null;
  pessoas: PresencaPessoa[];
}

const DIA_BR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
/** O dia de Brasília (AAAA-MM-DD) de um instante. */
export const diaDeBrasilia = (iso: string) => DIA_BR.format(new Date(iso));

/** O período pedido tem medida? (o registro começou até o último dia dele) */
export function temMedida(p: PresencaEquipe | null | undefined): boolean {
  return !!p?.desde && diaDeBrasilia(p.desde) <= p.ate;
}

export function presencaPorPessoa(p: PresencaEquipe | null | undefined): Map<string, PresencaPessoa> {
  return new Map((p?.pessoas ?? []).map((x) => [x.user_id, x]));
}

function ha(iso: string, agora: number): string {
  const min = Math.max(1, Math.round((agora - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h${min % 60 ? ` ${min % 60}` : ""}`;
  return `${Math.floor(h / 24)} d`;
}

export interface RotuloPresenca { texto: string; online: boolean }

/**
 * O que o cartão do Ao vivo diz da pessoa AGORA. Nulo = não há o que dizer
 * (o registro ainda não começou, ou a leitura não veio).
 */
export function rotuloPresenca(
  p: PresencaEquipe | null | undefined, userId: string, agora: number,
): RotuloPresenca | null {
  if (!p?.desde) return null;
  const x = presencaPorPessoa(p).get(userId);
  if (x?.online) return { texto: "app aberto", online: true };
  if (x?.visto_em) return { texto: `fora do app há ${ha(x.visto_em, agora)}`, online: false };
  return { texto: "app não aberto", online: false };
}

/** Minutos online da pessoa no período, ou nulo quando não há medida. */
export function onlineMin(p: PresencaEquipe | null | undefined, userId: string): number | null {
  if (!temMedida(p)) return null;
  return presencaPorPessoa(p).get(userId)?.online_min ?? 0;
}
