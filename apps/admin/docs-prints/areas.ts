// Registro das fixtures por ÁREA da documentação. Cada área mora no seu
// fx_<área>.ts e exporta FX (tabelas) e RPC_FX (funções) — assim duas áreas
// podem ser escritas ao mesmo tempo sem mexer no mesmo arquivo.
// ⚠️ Tabela lida por mais de uma área responde por ROTA (ver `porRota` no
// fx_logistica do Ops): a área que vem por último aqui atropela as outras.
import * as comercial from "./fx_comercial";
import * as ecommerce from "./fx_ecommerce";
import * as esteira from "./fx_esteira";
import * as reenvios from "./fx_reenvios";
import * as painelcom from "./fx_painelcom";
import * as paineis from "./fx_paineis";
import * as atendimento from "./fx_atendimento";
import * as projecao from "./fx_projecao";
import * as disparos from "./fx_disparos";
import * as recuperacao from "./fx_recuperacao";

const AREAS = [comercial, ecommerce, esteira, painelcom, paineis, atendimento, projecao, disparos, recuperacao, reenvios] as { FX?: Record<string, unknown>; RPC_FX?: Record<string, unknown> }[];
export const FX_AREAS: Record<string, unknown> = Object.assign({}, ...AREAS.map((a) => a.FX ?? {}));
export const RPC_AREAS: Record<string, unknown> = Object.assign({}, ...AREAS.map((a) => a.RPC_FX ?? {}));
