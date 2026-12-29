// Registro das fixtures por ÁREA da documentação. Cada área mora no seu
// fx_<área>.ts e exporta FX (tabelas) e RPC_FX (funções) — assim duas áreas
// podem ser escritas ao mesmo tempo sem mexer no mesmo arquivo.
// ⚠️ Tabela lida por mais de uma área responde por ROTA (ver `porRota` no
// fx_logistica do Ops): a área que vem por último aqui atropela as outras.
import * as comercial from "./fx_comercial";
import * as esteira from "./fx_esteira";
import * as reenvios from "./fx_reenvios";
import * as conversas from "./fx_conversas";
import * as painel from "./fx_painel";
import * as assuntos from "./fx_assuntos";
import * as pendencias from "./fx_pendencias";
import * as minhafila from "./fx_minhafila";
import * as mercadolivre from "./fx_mercadolivre";
import * as shopee from "./fx_shopee";
import * as escalados from "./fx_escalados";
import * as fotos from "./fx_fotos";
import * as pdvs from "./fx_pdvs";
import * as assistente from "./fx_assistente";

const AREAS = [comercial, esteira, conversas, painel, assuntos, pendencias, minhafila, mercadolivre, shopee, escalados, fotos, pdvs, assistente, reenvios] as { FX?: Record<string, unknown>; RPC_FX?: Record<string, unknown> }[];
export const FX_AREAS: Record<string, unknown> = Object.assign({}, ...AREAS.map((a) => a.FX ?? {}));
export const RPC_AREAS: Record<string, unknown> = Object.assign({}, ...AREAS.map((a) => a.RPC_FX ?? {}));
