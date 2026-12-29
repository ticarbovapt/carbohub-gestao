// Lista dos prints da Documentação do Carbo Atendimento. Cada área tem o seu
// shots_<área>.mjs; este arquivo junta as listas. O número de cada marcador é
// o MESMO `n` do item em src/docs/secoes/*.ts.
import { SHOTS as BASE } from "./shots_base.mjs";
import { SHOTS as CONVERSAS } from "./shots_conversas.mjs";
import { SHOTS as ESTEIRA } from "./shots_esteira.mjs";
import { SHOTS as COMERCIAL } from "./shots_comercial.mjs";
import { SHOTS as PAINEL } from "./shots_painel.mjs";
import { SHOTS as MINHAFILA } from "./shots_minhafila.mjs";
import { SHOTS as MERCADOLIVRE } from "./shots_mercadolivre.mjs";
import { SHOTS as SHOPEE } from "./shots_shopee.mjs";
import { SHOTS as ESCALADOS } from "./shots_escalados.mjs";
import { SHOTS as PDVS } from "./shots_pdvs.mjs";
import { SHOTS as ASSISTENTE } from "./shots_assistente.mjs";
import { SHOTS as POSVENDA } from "./shots_posvenda.mjs";
export const SHOTS = [...BASE, ...CONVERSAS, ...ESTEIRA, ...COMERCIAL, ...PAINEL, ...MINHAFILA, ...MERCADOLIVRE, ...SHOPEE, ...ESCALADOS, ...PDVS, ...ASSISTENTE, ...POSVENDA];
