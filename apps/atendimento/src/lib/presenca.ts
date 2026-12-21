// A regra da PRESENÇA (migração 20261290): quando o app avisa o banco de que
// a pessoa está online. Regras PURAS — quem fala com o banco é o
// `usePresenca`; o teste está em `src/test/atendimento/presenca.test.ts`.
//
// "Online" = o app Atendimento aberto numa aba À VISTA, ou em que a pessoa
// MEXEU nos últimos 5 minutos. Aba escondida e parada não conta: senão o app
// esquecido numa aba passaria o dia inteiro como "online".

/** De quanto em quanto tempo a aba confere se deve avisar. */
export const INTERVALO_MS = 60_000;
/** Aba escondida ainda conta por este tempo depois da última mexida. */
export const JANELA_DE_USO_MS = 5 * 60_000;
/** Menos que isto desde a última batida (desta ou de outra aba): não repete. */
export const MINIMO_ENTRE_BATIDAS_MS = 45_000;
/** Quem não é da equipe: confere de novo só depois deste tempo. */
export const RECONFERIR_NAO_MEMBRO_MS = 15 * 60_000;
/** Depois de um erro (função ainda não existe, rede): espera antes de tentar. */
export const ESPERA_DEPOIS_DE_ERRO_MS = 5 * 60_000;

export interface EstadoDaPresenca {
  agora: number;
  /** `document.visibilityState === "visible"`. */
  visivel: boolean;
  /** Última vez que a pessoa mexeu nesta aba (tecla, clique, rolagem). */
  ultimaMexida: number;
  /** Última batida conhecida, desta aba ou de outra (pelo `localStorage`). */
  ultimaBatida: number;
  /** Até quando NÃO bater (não é da equipe, ou deu erro). */
  esperarAte: number;
}

/** A aba deve avisar o banco agora? */
export function devoBater(e: EstadoDaPresenca): boolean {
  if (e.agora < e.esperarAte) return false;
  // Batida "no futuro" (relógio do aparelho mexido) não segura ninguém.
  const desdeABatida = e.agora - e.ultimaBatida;
  if (desdeABatida >= 0 && desdeABatida < MINIMO_ENTRE_BATIDAS_MS) return false;
  if (e.visivel) return true;
  return e.agora - e.ultimaMexida <= JANELA_DE_USO_MS;
}

/** A chave do `localStorage` que as abas da mesma pessoa dividem. */
export const chaveDaBatida = (userId: string) => `carbo:atendimento:presenca:${userId}`;
