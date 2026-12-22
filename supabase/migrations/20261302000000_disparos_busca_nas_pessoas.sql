-- ═══════════════════════════════════════════════════════════════════════════
-- Disparos: busca nas pessoas de um disparo (22/12/2026)
-- A lista do disparo aberto deixa de ficar aberta com 50 linhas: abre pela
-- situação clicada ou pela busca (nome, ou telefone com 4+ dígitos).
-- ⚠️ Parâmetro novo = assinatura nova: a de 4 argumentos é APAGADA, senão o
-- PostgREST fica com duas e responde "function is not unique".
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.carbo_campanha_pessoas(uuid, text, int, int);

create or replace function public.carbo_campanha_pessoas(
  p_id uuid, p_filtro text default 'todos', p_pagina int default 1, p_por_pagina int default 50,
  p_busca text default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_num text;
  v_pp  int := least(200, greatest(1, coalesce(p_por_pagina, 50)));
  v_pg  int := greatest(1, coalesce(p_pagina, 1));
  v     jsonb;
  v_b   text := nullif(btrim(coalesce(p_busca, '')), '');
  v_dig text := regexp_replace(coalesce(p_busca, ''), '\D', '', 'g');
begin
  perform public.carbo_exige_app(array['carbo_admin']);
  select numero_id into v_num from public.carbo_campanhas where id = p_id;
  if not found then return jsonb_build_object('total', 0, 'linhas', '[]'::jsonb); end if;

  with l as materialized (
    select d.chave, d.nome, d.telefone, d.origem, d.ordem, d.enviado_em, d.wa_id,
           public.carbo_campanha_situacao(d.status, m.status) as situacao,
           coalesce(d.erro_codigo, m.erro_codigo) as codigo,
           coalesce(nullif(d.motivo, ''), nullif(m.erro_detalhe, '')) as motivo,
           m.entregue_em, m.lido_em,
           (d.status = 'enviado' and exists (
              select 1 from public.carbo_wa_mensagens e
               where e.wa_id = d.wa_id and e.numero_id = v_num
                 and e.direcao = 'entrada' and e.ocorrido_em > d.enviado_em)) as respondeu
      from public.carbo_campanha_destinatarios d
      left join public.carbo_wa_mensagens m on m.wamid = d.wamid
     where d.disparo_id = p_id
       -- Busca: pelo nome ou, com 4+ dígitos, pelo telefone.
       and (v_b is null
            or d.nome ilike '%' || v_b || '%'
            or (length(v_dig) >= 4 and regexp_replace(d.telefone, '\D', '', 'g') like '%' || v_dig || '%'))
  ),
  f as (
    select * from l
     where coalesce(p_filtro, 'todos') = 'todos'
        or (p_filtro = 'respondeu' and l.respondeu)
        or (p_filtro = 'entregue' and l.situacao in ('entregue', 'lido'))
        or (p_filtro not in ('respondeu', 'entregue') and l.situacao = p_filtro)
  )
  select jsonb_build_object(
           'total', (select count(*) from f),
           'linhas', coalesce((
             select jsonb_agg(to_jsonb(x) - 'ordem' order by x.ordem)
               from (select * from f order by f.ordem limit v_pp offset (v_pg - 1) * v_pp) x), '[]'::jsonb))
    into v;
  return v;
end $$;

revoke all on function public.carbo_campanha_pessoas(uuid, text, int, int, text) from public, anon;
grant execute on function public.carbo_campanha_pessoas(uuid, text, int, int, text) to authenticated, service_role;
