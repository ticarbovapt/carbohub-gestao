-- ═══════════════════════════════════════════════════════════════════════════
-- 20261349 — Previsão de entrega: dias úteis, e a data da transportadora vale
--
-- Queixa do dono do processo (30/12/2026): o rastreio mostra "previsão 31/12" e o
-- sistema "29/12", marca o pedido como atrasado e avisa o cliente com a data errada.
-- Causa: o prazo do Melhor Envio (`delivery_max`) é em dias ÚTEIS e era somado em
-- dias corridos (postado em 21/12 + 8 = 29/12; em dias úteis, 31/12).
--
--   1. `carbo_somar_dias_uteis(dia, n)`: pula sábado e domingo (espelho de
--      `_shared/diasUteis.ts`, que o `rastreio-sync` passa a usar).
--   2. A previsão que a TRANSPORTADORA informa (`carbo_rastreio_transp.previsao`)
--      vale sobre a conta: gatilho em `rastreio_envios` (quem grava não importa) e
--      gatilho em `carbo_rastreio_transp` (quando o robô lê uma data nova).
--   3. Acerto do que está em aberto: a data da transportadora onde existe; nos
--      demais, a conta refeita em dias úteis (só anda para a frente).
-- A `rastreio_card` e a fila de mensagens NÃO são tocadas: elas leem a coluna.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_somar_dias_uteis(p_dia date, p_n int)
returns date
language sql immutable set search_path = public as $$
  select case
    when p_dia is null or p_n is null or p_n < 0 then null
    when p_n = 0 then p_dia
    else (select d::date
            from generate_series(p_dia + 1, p_dia + (p_n * 2 + 7), interval '1 day') d
           where extract(isodow from d) < 6
           order by d
          offset p_n - 1 limit 1)
  end;
$$;

comment on function public.carbo_somar_dias_uteis(date, int) is
  'Soma N dias úteis (pula sábado e domingo). É a conta da previsão de entrega; espelho de supabase/functions/_shared/diasUteis.ts. Ver 20261349.';

-- ── A data da transportadora vale, quem quer que grave o rastreio ───────────
create or replace function public.carbo_previsao_da_transportadora()
returns trigger language plpgsql security definer set search_path = public as $$
declare v date;
begin
  begin
    select t.previsao into v from public.carbo_rastreio_transp t where t.codigo = new.codigo;
    if v is not null then new.previsao_entrega := v; end if;
  exception when others then null;   -- nunca derruba a gravação do rastreio
  end;
  return new;
end $$;
revoke execute on function public.carbo_previsao_da_transportadora() from anon, public, authenticated;

drop trigger if exists trg_previsao_da_transportadora on public.rastreio_envios;
create trigger trg_previsao_da_transportadora
  before insert or update on public.rastreio_envios
  for each row execute function public.carbo_previsao_da_transportadora();

-- ── Quando o robô lê uma data nova, ela vai para o rastreio na hora ─────────
create or replace function public.carbo_previsao_da_transportadora_propagar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.previsao is not null then
      update public.rastreio_envios r
         set previsao_entrega = new.previsao
       where r.codigo = new.codigo and r.previsao_entrega is distinct from new.previsao;
    end if;
  exception when others then null;   -- nunca derruba a leitura do robô
  end;
  return new;
end $$;
revoke execute on function public.carbo_previsao_da_transportadora_propagar() from anon, public, authenticated;

drop trigger if exists trg_previsao_da_transportadora_propagar on public.carbo_rastreio_transp;
create trigger trg_previsao_da_transportadora_propagar
  after insert or update of previsao on public.carbo_rastreio_transp
  for each row execute function public.carbo_previsao_da_transportadora_propagar();

-- ── Acerto do que está em aberto ────────────────────────────────────────────
do $acerto$
declare
  v_transp int := 0;
  v_uteis  int := 0;
begin
  -- (a) onde a transportadora informa a data, vale a dela
  update public.rastreio_envios r
     set previsao_entrega = t.previsao
    from public.carbo_rastreio_transp t
   where t.codigo = r.codigo and t.previsao is not null
     and r.entregue_em is null
     and r.previsao_entrega is distinct from t.previsao;
  get diagnostics v_transp = row_count;

  -- (b) nos demais do Melhor Envio, a conta refeita em dias úteis (só para a frente)
  with base as (
    select distinct on (r.codigo) r.codigo,
           public.carbo_somar_dias_uteis(
             (coalesce(me.postado_em, me.gerado_em) at time zone 'America/Sao_Paulo')::date,
             me.prazo_dias) as nova
      from public.rastreio_envios r
      join public.melhorenvio_envios me
        on r.codigo in (me.tracking, me.melhorenvio_tracking, me.self_tracking)
     where r.fonte = 'melhorenvio' and r.entregue_em is null
       and r.previsao_entrega is not null
       and me.prazo_dias between 1 and 60
       and coalesce(me.postado_em, me.gerado_em) is not null
       and not exists (select 1 from public.carbo_rastreio_transp t
                        where t.codigo = r.codigo and t.previsao is not null)
     order by r.codigo, me.criado_em_me desc nulls last
  )
  update public.rastreio_envios r
     set previsao_entrega = b.nova
    from base b
   where b.codigo = r.codigo and b.nova is not null and b.nova > r.previsao_entrega;
  get diagnostics v_uteis = row_count;

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261349', 'previsão de entrega em aberto', true,
          format('pela transportadora: %s · refeitas em dias úteis: %s', v_transp, v_uteis));
exception when others then
  -- O acerto não pode travar as migrações seguintes: avisa e segue.
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261349', 'previsão de entrega em aberto', false, left(sqlerrm, 300));
end $acerto$;

-- ── O quadro de reenvios usava a mesma soma em dias corridos (texto vivo) ───
do $troca$
declare
  v_def  text;
  v_novo text;
  v_n    int;
  c_velho constant text := '\(l\.postado\s+at\s+time\s+zone\s+''America/Sao_Paulo''\)::date\s*\+\s*l\.prazo_dias';
  c_novo  constant text := 'public.carbo_somar_dias_uteis((l.postado at time zone ''America/Sao_Paulo'')::date, l.prazo_dias)';
begin
  if to_regprocedure('public.carbo_reenvios_quadro()') is null then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261349', 'carbo_reenvios_quadro', false, 'função não existe');
    return;
  end if;
  v_def := pg_get_functiondef('public.carbo_reenvios_quadro()'::regprocedure);
  select count(*) into v_n from regexp_matches(v_def, c_velho, 'g');
  if v_n = 0 then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261349', 'carbo_reenvios_quadro', v_def like '%carbo_somar_dias_uteis%',
            'nenhum trecho a trocar (já trocado ou texto diferente)');
    return;
  end if;
  v_novo := regexp_replace(v_def, c_velho, c_novo, 'g');
  execute v_novo;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261349', 'carbo_reenvios_quadro', true, format('%s trecho(s) trocado(s)', v_n));
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261349', 'carbo_reenvios_quadro', false, left(sqlerrm, 300));
end $troca$;
