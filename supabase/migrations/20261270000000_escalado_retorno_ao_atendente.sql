-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento — o RETORNO do escalado chega a quem escalou
-- (chamado do TI "Tela para visualizar retorno do atendimento escalado",
-- Lorran, 09/12/2026: "verificar também se seria interessante o retorno do
-- escalado ficar na conversa com o cliente, nos recados internos").
--
--   1. `carbo_atend_escalados_meus(status, pagina, por_pagina, id)` — a tela
--      `atendimento…/escalados`: SÓ o que a pessoa escalou (gestor inclusive;
--      a gestão de todos continua no Admin). Abertos | Com retorno. `p_id`
--      traz aquele escalado em destaque (o aviso "resolvido" abre nele).
--   2. Gatilho `trg_escalado_recado`: escalado de CONVERSA DO WHATSAPP vira
--      RECADO INTERNO na própria conversa (`carbo_wa_notas`) — ao escalar (o
--      motivo), ao resolver (o retorno do gestor) e ao desfazer. Quem abre a
--      conversa vê a história sem precisar ir a outra tela.
--
-- ⚠️ Recado nunca vai ao cliente: nenhum caminho de envio lê `carbo_wa_notas`.
-- ⚠️ O gatilho NUNCA derruba o escalar/resolver: erro vira WARNING.
-- ⚠️ ML e Shopee não têm recado interno: o retorno deles mora só na tela.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Meus escalados ──────────────────────────────────────────────────────
create or replace function public.carbo_atend_escalados_meus(
  p_status text default 'aberto', p_pagina int default 1, p_por_pagina int default 50, p_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_eu  uuid := auth.uid();
  v_st  text := coalesce(nullif(p_status, ''), 'aberto');
  v_por int := greatest(1, least(coalesce(p_por_pagina, 50), 100));
  v_pag int := greatest(1, coalesce(p_pagina, 1));
  v_off int := (greatest(1, coalesce(p_pagina, 1)) - 1) * v_por;
  v_res jsonb;
begin
  perform public.carbo_atend_exige_app();
  if v_eu is null then
    raise exception 'Sem usuário.' using errcode = '42501';
  end if;
  if v_st not in ('aberto', 'fechado') then
    raise exception 'Status desconhecido: %', v_st using errcode = '22023';
  end if;

  with minhas as (
    select e.* from public.carbo_atend_escalados e where e.escalado_por = v_eu
  ), base as (
    select * from minhas
     where case when v_st = 'aberto' then status = 'aberto' else status <> 'aberto' end
  ), pag as (
    select * from base
     order by case when v_st = 'aberto' then escalado_em end asc,
              case when v_st <> 'aberto' then fechado_em end desc nulls last, id
     limit v_por offset v_off
  ), item as (
    select * from minhas where id = p_id
  )
  select jsonb_build_object(
    'status', v_st,
    'total', (select count(*) from base),
    'abertos', (select count(*) from minhas where status = 'aberto'),
    'fechados', (select count(*) from minhas where status <> 'aberto'),
    'pagina', v_pag, 'por_pagina', v_por,
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
                'id', p.id, 'origem', p.origem, 'ref', p.ref, 'titulo', p.titulo, 'detalhe', p.detalhe,
                'motivo', p.motivo, 'status', p.status, 'escalado_em', p.escalado_em,
                'fechado_em', p.fechado_em,
                'fechado_por_nome', (select pr.full_name from public.profiles pr where pr.id = p.fechado_por),
                'nota', p.nota)
              order by case when v_st = 'aberto' then p.escalado_em end asc,
                       case when v_st <> 'aberto' then p.fechado_em end desc nulls last, p.id)
              from pag p), '[]'::jsonb),
    'item', (select jsonb_build_object(
                'id', i.id, 'origem', i.origem, 'ref', i.ref, 'titulo', i.titulo, 'detalhe', i.detalhe,
                'motivo', i.motivo, 'status', i.status, 'escalado_em', i.escalado_em,
                'fechado_em', i.fechado_em,
                'fechado_por_nome', (select pr.full_name from public.profiles pr where pr.id = i.fechado_por),
                'nota', i.nota)
               from item i)
  ) into v_res;
  return v_res;
end $$;
revoke execute on function public.carbo_atend_escalados_meus(text, int, int, uuid) from anon, public;
grant execute on function public.carbo_atend_escalados_meus(text, int, int, uuid) to authenticated, service_role;

-- ── 2. O escalado vira recado interno na conversa ─────────────────────────
create or replace function public.carbo_atend_escalado_recado()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_num   text;
  v_wa    text;
  v_autor uuid;
  v_nome  text;
  v_texto text;
begin
  if new.origem <> 'whatsapp' then return new; end if;
  v_num := split_part(new.ref, ':', 1);
  v_wa  := split_part(new.ref, ':', 2);
  if v_num = '' or v_wa = '' then return new; end if;

  if tg_op = 'INSERT' then
    v_autor := new.escalado_por;
    v_texto := '🆙 Escalado para o gestor' || E'\n' || 'Motivo: ' || new.motivo;
  elsif old.status = 'aberto' and new.status = 'resolvido' then
    v_autor := new.fechado_por;
    v_texto := '✅ Retorno do gestor (escalado resolvido)' || E'\n'
            || coalesce(nullif(btrim(new.nota), ''), 'Resolvido, sem comentário.');
  elsif old.status = 'aberto' and new.status = 'cancelado' then
    v_autor := new.fechado_por;
    v_texto := '↩️ Escalado desfeito';
  else
    return new;
  end if;

  select full_name into v_nome from public.profiles where id = v_autor;
  insert into public.carbo_wa_notas (numero_id, wa_id, texto, autor, autor_nome)
  values (v_num, v_wa, left(v_texto, 4000), v_autor, v_nome);
  return new;
exception when others then
  raise warning 'carbo_atend_escalado_recado: %', sqlerrm;
  return new;
end $$;
revoke execute on function public.carbo_atend_escalado_recado() from anon, public, authenticated;

drop trigger if exists trg_escalado_recado on public.carbo_atend_escalados;
create trigger trg_escalado_recado
  after insert or update of status on public.carbo_atend_escalados
  for each row execute function public.carbo_atend_escalado_recado();

-- ── 3. O mapa de uso (segurança) sabe que o Atendimento usa a função nova ──
insert into public.carbo_seg_uso(app, nome)
values ('atendimento', 'carbo_atend_escalados_meus')
on conflict do nothing;

do $$
begin
  perform public.carbo_seg_calcular();
exception when others then
  raise warning 'segurança: recalcular o plano falhou: % (%)', sqlerrm, sqlstate;
end $$;

notify pgrst, 'reload schema';
