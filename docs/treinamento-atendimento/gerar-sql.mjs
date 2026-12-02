// ─────────────────────────────────────────────────────────────────────────────
// Gera o SQL que CRIA a trilha no Carbo Academy (schema `produtos`, repositório
// carbohub-produtos), a partir de curso.mjs + leituras.mjs + questoes.mjs.
//
//   node docs/treinamento-atendimento/gerar-sql.mjs > <arquivo>.sql
//
// O SQL roda no SQL Editor (como dono): insere direto nas tabelas, com ids
// FIXOS derivados das chaves — rodar de novo não duplica nada (`on conflict do
// nothing`). O curso nasce em RASCUNHO: as aulas de vídeo nascem sem arquivo, e
// o Academy só publica depois que cada MP4 for enviado pelo editor.
//
// ⚠️ Precisa da migração 20261118120000 (aulas de exercício e de leitura) no
// banco antes — o bloco aborta dizendo isso se ela faltar.
// ⚠️ As alternativas saem EMBARALHADAS por questão (sorteio fixo pela própria
// questão): sem isso, a certa cairia quase sempre na mesma letra.
// ─────────────────────────────────────────────────────────────────────────────
import { createHash } from "node:crypto";
// TRILHA=gestor gera o curso do gestor da célula (./gestor/).
const TRILHA = process.env.TRILHA ? `./${process.env.TRILHA}/` : "./";
const { CURSO } = await import(`${TRILHA}curso.mjs`);
const { LEITURAS } = await import(`${TRILHA}leituras.mjs`);
const { EXERCICIOS } = await import(`${TRILHA}questoes.mjs`);

const ACADEMY = "https://academy.carbohub.com.br";

/** uuid fixo a partir de uma chave (formato v5, sem depender de extensão). */
function uuid(chave) {
  const h = createHash("sha1").update(`carbo-academy:${chave}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const q = (v) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const qj = (v) => `${q(JSON.stringify(v))}::jsonb`;

/**
 * Mistura fixa das alternativas: a CERTA vai para a letra do rodízio (questão
 * k de um exercício → posição k mod n, com um deslocamento por exercício), e as
 * erradas ficam numa ordem tirada do próprio texto. Assim as letras certas se
 * espalham por igual e rodar de novo dá o mesmo resultado.
 */
const hashNum = (t) => parseInt(createHash("sha1").update(t).digest("hex").slice(0, 8), 16);
function misturar(x, k, deslocamento) {
  const certa = x.opcoes.find((o) => o.id === x.correta);
  const erradas = x.opcoes.filter((o) => o.id !== x.correta)
    .map((o) => ({ o, h: hashNum(o.texto + x.enunciado) })).sort((a, b) => a.h - b.h).map((y) => y.o);
  const alvo = (k + deslocamento) % x.opcoes.length;
  return [...erradas.slice(0, alvo), certa, ...erradas.slice(alvo)];
}

const cursoId = uuid(CURSO.chave);
const aulaIds = {};
CURSO.modulos.forEach((m, i) => m.aulas.forEach((a, j) => {
  const id = uuid(`${CURSO.chave}/m${i}/a${j}/${a.tipo}/${a.video ?? a.leitura ?? a.exercicio}`);
  aulaIds[`${a.tipo}:${a.video ?? a.leitura ?? a.exercicio}`] = id;
}));
/** A MESMA regra de âncora do Academy (`ancora()` em Markdown.tsx). */
const ancora = (t) => t.replace(/[*`]/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const urlLeitura = (chave, alvo) => {
  const id = aulaIds[`leitura:${chave}`];
  if (!id) throw new Error(`apoio aponta leitura inexistente: ${chave}`);
  const ancoras = [...LEITURAS[chave].texto.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => ancora(m[1]));
  if (alvo && !ancoras.includes(alvo)) throw new Error(`a leitura "${chave}" não tem a seção #${alvo} (tem: ${ancoras.join(", ")})`);
  const ancoraUsada = alvo;
  return `${ACADEMY}/academy/curso/${cursoId}/aula/${id}${ancoraUsada ? `#${ancoraUsada}` : ""}`;
};

const linhas = [];
const p = (s) => linhas.push(s);
p(`-- ════════════════════════════════════════════════════════════════════
-- Carbo Academy — a trilha "${CURSO.titulo}"
-- GERADO por carbohub-gestao/docs/treinamento-atendimento/gerar-sql.mjs.
-- Não edite à mão: mude o conteúdo lá e gere de novo (ou edite pela tela do
-- Academy, depois de criado).
--
-- Cria o curso OFICIAL em RASCUNHO, com ${CURSO.modulos.length} módulos, as aulas de vídeo SEM arquivo
-- (o MP4 de cada uma sobe pelo editor), as leituras com o texto e os
-- exercícios com as questões. Ids fixos: rodar de novo não duplica.
-- Retorno esperado: as contagens do fim.
-- ════════════════════════════════════════════════════════════════════

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'produtos' and table_name = 'academy_aulas' and column_name = 'conteudo')
     or to_regclass('produtos.academy_questoes') is null then
    raise exception 'Falta a migração 20261118120000 (aulas de exercício e leitura). Rode-a antes deste bloco.';
  end if;
end $$;

insert into produtos.academy_cursos (id, posto_id, titulo, descricao, publico, obrigatorio, status)
values ('${cursoId}', null, ${q(CURSO.titulo)}, ${q(CURSO.descricao)}, ${q(CURSO.publico)}, false, 'rascunho')
on conflict (id) do nothing;
`);

let nQuest = 0;
CURSO.modulos.forEach((m, i) => {
  const modId = uuid(`${CURSO.chave}/m${i}`);
  p(`-- ── Módulo ${i + 1} · ${m.titulo}`);
  p(`insert into produtos.academy_modulos (id, curso_id, posicao, titulo)
values ('${modId}', '${cursoId}', ${i}, ${q(m.titulo)})
on conflict (id) do nothing;`);
  m.aulas.forEach((a, j) => {
    const chave = a.video ?? a.leitura ?? a.exercicio;
    const id = aulaIds[`${a.tipo}:${chave}`];
    let conteudo = null;
    let nota = 70;
    let descricao = a.descricao ?? null;
    if (a.tipo === "leitura") {
      const l = LEITURAS[a.leitura];
      if (!l) throw new Error(`leitura inexistente: ${a.leitura}`);
      conteudo = l.texto;
    }
    if (a.tipo === "exercicio") {
      const e = EXERCICIOS[a.exercicio];
      if (!e) throw new Error(`exercício inexistente: ${a.exercicio}`);
      nota = e.nota_minima;
      descricao = descricao ?? e.descricao;
    }
    p(`insert into produtos.academy_aulas (id, modulo_id, posicao, tipo, titulo, objetivos, exige_ate_o_fim, nota_minima, conteudo)
values ('${id}', '${modId}', ${j}, '${a.tipo}', ${q(a.titulo)}, ${descricao ? `array[${q(descricao)}]` : "'{}'"}, ${a.tipo === "video"}, ${nota}, ${q(conteudo)})
on conflict (id) do nothing;`);
    if (a.tipo === "exercicio") {
      EXERCICIOS[a.exercicio].questoes.forEach((x, k) => {
        const mistura = misturar(x, k, hashNum(a.exercicio) % 4);
        const letras = "abcdef";
        const opcoes = mistura.map((o, n) => ({ id: letras[n], texto: o.texto }));
        const correta = letras[mistura.findIndex((o) => o.id === x.correta)];
        const apoioUrl = x.apoio ? urlLeitura(x.apoio.aula, x.apoio.ancora) : x.apoio_url ?? null;
        p(`insert into produtos.academy_questoes (id, aula_id, posicao, tipo, enunciado, contexto, opcoes, correta, explicacao, apoio_url, apoio_rotulo)
values ('${uuid(`${id}/q${k}`)}', '${id}', ${k}, '${x.tipo}', ${q(x.enunciado)}, ${qj(x.contexto ?? {})}, ${qj(opcoes)}, '${correta}', ${q(x.explicacao)}, ${q(apoioUrl)}, ${q(x.apoio_rotulo)})
on conflict (id) do nothing;`);
        nQuest++;
      });
    }
  });
  p("");
});

p(`-- ── Conferência ─────────────────────────────────────────────────────
-- Esperado: ${CURSO.modulos.length} módulos · ${Object.keys(aulaIds).length} aulas · ${nQuest} questões ·
-- ${CURSO.modulos.flatMap((m) => m.aulas).filter((a) => a.tipo === "video").length} vídeos sem arquivo (sobem pelo editor).
select c.titulo, c.status,
       (select count(*) from produtos.academy_modulos m where m.curso_id = c.id) as modulos,
       (select count(*) from produtos.academy_modulos m join produtos.academy_aulas a on a.modulo_id = m.id where m.curso_id = c.id) as aulas,
       (select count(*) from produtos.academy_modulos m join produtos.academy_aulas a on a.modulo_id = m.id
          join produtos.academy_questoes q on q.aula_id = a.id where m.curso_id = c.id) as questoes,
       (select count(*) from produtos.academy_modulos m join produtos.academy_aulas a on a.modulo_id = m.id
         where m.curso_id = c.id and a.tipo = 'video' and a.arquivo_path is null) as videos_sem_arquivo
  from produtos.academy_cursos c
 where c.id = '${cursoId}';`);

console.log(linhas.join("\n"));
console.error(`curso ${cursoId} · ${Object.keys(aulaIds).length} aulas · ${nQuest} questões`);
