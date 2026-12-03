-- ═══════════════════════════════════════════════════════════════════════════
-- Etiquetas das Conversas em TRÊS grupos: problema · em andamento · resolução
-- (03/12/2026, dono do processo: "tem coisas que deveriam ter nas etiquetas
-- também, como reembolso feito etc, pq meio que etiqueta problema e não
-- etiqueta resolução").
--
-- As 15 da 20261253 eram quase todas o PROBLEMA ("Extravio", "Avaria"…), e as
-- de ação liam dos dois jeitos: "Reembolso" na conversa é "falta reembolsar" ou
-- "já reembolsei"? Agora:
--   problema    o que aconteceu                      vermelho
--   andamento   o que falta fazer / esperando quem    âmbar
--   resolucao   como terminou                         verde
-- e as de ação viram PARES: "Reembolso pendente" → "Reembolso feito".
-- `encerra` diz qual pendente a resolução fecha: marcar "Reembolso feito" tira
-- "Reembolso pendente" da conversa (na tela).
--
-- ⚠️ Renomear não troca o id: conversa que já tinha "Reembolso" passa a mostrar
--    "Reembolso pendente". Se já existir uma etiqueta do time com o nome novo,
--    as conversas da antiga passam para ela e a antiga é desativada (nunca
--    apagada).
-- ⚠️ Etiqueta criada pelo time fica sem grupo ("Do time") e com a cor que tem.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

alter table public.carbo_wa_tags
  add column if not exists padrao boolean not null default false;
alter table public.carbo_wa_tags
  add column if not exists grupo text;
alter table public.carbo_wa_tags
  add column if not exists encerra uuid references public.carbo_wa_tags(id) on delete set null;

do $do$
begin
  alter table public.carbo_wa_tags
    add constraint carbo_wa_tags_grupo_valido
    check (grupo is null or grupo in ('problema','andamento','resolucao'));
exception when duplicate_object then null;
end $do$;

comment on column public.carbo_wa_tags.grupo is
  'problema (o que aconteceu) · andamento (o que falta / esperando quem) · resolucao (como terminou). Nulo = criada pelo time.';
comment on column public.carbo_wa_tags.encerra is
  'Na etiqueta de resolução: a pendente que ela fecha ("Reembolso feito" fecha "Reembolso pendente"). A tela tira a pendente ao marcar esta.';

-- ── 1. As de ação viram "pendente" ───────────────────────────────────────
do $do$
declare
  r       record;
  v_velha uuid;
  v_nova  uuid;
begin
  for r in
    select * from (values
      ('Novo envio', 'Reenvio pendente'),
      ('Troca',      'Troca pendente'),
      ('Estorno',    'Estorno pendente'),
      ('Reembolso',  'Reembolso pendente')
    ) as t(antigo, novo)
  loop
    begin
      select id into v_velha from public.carbo_wa_tags
       where lower(btrim(nome)) = lower(r.antigo) and padrao;
      select id into v_nova from public.carbo_wa_tags
       where lower(btrim(nome)) = lower(r.novo);

      if v_velha is null then
        -- a antiga não existe (ou é do time): a pendente nasce no passo 2
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261255000000', r.antigo, true, 'nada a renomear');
        continue;
      elsif v_nova is null then
        update public.carbo_wa_tags set nome = r.novo where id = v_velha;
      else
        -- Já existe uma com o nome novo: as conversas passam para ela.
        insert into public.carbo_wa_conversa_tag (numero_id, wa_id, tag_id, criado_em, por)
        select ct.numero_id, ct.wa_id, v_nova, ct.criado_em, ct.por
          from public.carbo_wa_conversa_tag ct
         where ct.tag_id = v_velha
        on conflict do nothing;
        delete from public.carbo_wa_conversa_tag where tag_id = v_velha;
        update public.carbo_wa_tags set ativo = false, padrao = false where id = v_velha;
      end if;
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261255000000', r.antigo, true, 'virou ' || r.novo);
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261255000000', r.antigo, false, 'não renomeou: ' || sqlerrm);
    end;
  end loop;
end $do$;

-- ── 2. O catálogo do sistema, com grupo e cor do grupo ────────────────────
insert into public.carbo_wa_tags (nome, cor, padrao, grupo)
values
  -- o que aconteceu
  ('Extravio',                  'vermelho', true, 'problema'),
  ('Avaria',                    'vermelho', true, 'problema'),
  ('Defeito',                   'vermelho', true, 'problema'),
  ('Produto faltando',          'vermelho', true, 'problema'),
  ('Produto errado',            'vermelho', true, 'problema'),
  ('Atraso na entrega',         'vermelho', true, 'problema'),
  ('Devolvido ao remetente',    'vermelho', true, 'problema'),
  ('Arrependimento',            'vermelho', true, 'problema'),
  ('Reclamação',                'vermelho', true, 'problema'),
  -- o que falta fazer
  ('Aguardando transportadora', 'ambar',    true, 'andamento'),
  ('Aguardando financeiro',     'ambar',    true, 'andamento'),
  ('Reenvio pendente',          'ambar',    true, 'andamento'),
  ('Troca pendente',            'ambar',    true, 'andamento'),
  ('Estorno pendente',          'ambar',    true, 'andamento'),
  ('Reembolso pendente',        'ambar',    true, 'andamento'),
  -- como terminou
  ('Reenvio feito',             'verde',    true, 'resolucao'),
  ('Troca feita',               'verde',    true, 'resolucao'),
  ('Estorno feito',             'verde',    true, 'resolucao'),
  ('Reembolso feito',           'verde',    true, 'resolucao'),
  ('Recusa justificada',        'verde',    true, 'resolucao'),
  ('Problema resolvido',        'verde',    true, 'resolucao')
on conflict ((lower(btrim(nome)))) do update
  set padrao = true, ativo = true,
      grupo  = excluded.grupo,
      cor    = excluded.cor;

-- ── 3. Os pares: a resolução fecha a pendente ────────────────────────────
update public.carbo_wa_tags f
   set encerra = p.id
  from (values
    ('Reenvio feito',   'Reenvio pendente'),
    ('Troca feita',     'Troca pendente'),
    ('Estorno feito',   'Estorno pendente'),
    ('Reembolso feito', 'Reembolso pendente')
  ) as par(feito, pendente)
  join public.carbo_wa_tags p on lower(btrim(p.nome)) = lower(par.pendente)
 where lower(btrim(f.nome)) = lower(par.feito);

insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
select '20261255000000', '(total)', true,
       format('padrão: %s problema · %s andamento · %s resolução',
              count(*) filter (where grupo = 'problema'),
              count(*) filter (where grupo = 'andamento'),
              count(*) filter (where grupo = 'resolucao'))
  from public.carbo_wa_tags where padrao and ativo;

-- Conferência (SQL Editor):
--   select alvo, ok, detalhe from public.carbo_migracao_log
--    where migracao = '20261255000000' order by feito_em;
--   esperado: ok = true; "(total)" = 9 problema · 6 andamento · 6 resolução.
