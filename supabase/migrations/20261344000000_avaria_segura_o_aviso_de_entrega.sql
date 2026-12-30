-- ═══════════════════════════════════════════════════════════════════════════
-- 20261344 — pedido com AVARIA registrada não recebe "seu pedido foi entregue"
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Queixa do dono do processo (30/12/2026): a transportadora registra avaria e,
-- no mesmo rastreio, marca como entregue. O cliente recebe o aviso automático
-- de entrega, abre o rastreio, lê "produto avariado" e depois "entregue".
--
-- O que muda:
--   • Antes de mandar "saiu para entrega" ou "entregue", o envio pergunta a
--     `carbo_aviso_entrega_conferir`. Se a transportadora registrou avaria,
--     extravio, devolução, entrega parcial, recusa ou apreensão NAQUELE código,
--     o aviso é SEGURADO (`ignorado`, motivo "transportadora: ...") e o pedido
--     fica para uma pessoa (ele já está em Pós-venda › Para tratar).
--   • Avaria e entrega costumam vir no MESMO dia, e o robô relê cada código de
--     3 em 3 horas. Por isso o "entregue" ESPERA a transportadora ser lida
--     depois da entrega (`pendente`, "esperando: transportadora"), no máximo
--     `aviso_espera_min` minutos; o código passa na frente na fila do robô.
--   • Uma pessoa pode liberar o aviso segurado (`carbo_aviso_segurado_liberar`).
--
-- ⚠️ Não manda nada novo: só segura ou atrasa aviso que já existia. Desliga em
--    `carbo_posvenda_config.aviso_segura_ativo`.
-- ⚠️ `carbo_msg_fila` NÃO foi tocada. Quem pergunta é o `whatsapp-meta`; se a
--    pergunta falhar, o aviso sai como antes.
-- ⚠️ `carbo_rastreio_transp_fila` mora INTEIRA aqui daqui em diante.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_posvenda_config
  add column if not exists aviso_segura_ativo boolean not null default true,
  add column if not exists aviso_segura_com   text[]  not null
    default '{avaria,extravio,devolucao,entrega_parcial,recusado,apreensao}',
  add column if not exists aviso_espera_min   int     not null default 20
    check (aviso_espera_min between 0 and 180);

create table if not exists public.carbo_aviso_liberado (
  bling_id bigint not null,
  etapa    text   not null,
  por      uuid,
  em       timestamptz not null default now(),
  primary key (bling_id, etapa)
);
alter table public.carbo_aviso_liberado enable row level security;
revoke all on public.carbo_aviso_liberado from anon, public, authenticated;
grant all on public.carbo_aviso_liberado to service_role;

-- ── A pergunta do envio ─────────────────────────────────────────────────────
-- p_itens: [{"bling_id": 1, "etapa": "entregue"}, …]
-- devolve só quem NÃO pode sair agora:
--   [{"bling_id", "etapa", "acao": "segurar" | "esperar", "motivo"}]
create or replace function public.carbo_aviso_entrega_conferir(p_itens jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg  public.carbo_posvenda_config%rowtype;
  v_out  jsonb := '[]'::jsonb;
  r      record;
  t      public.carbo_rastreio_transp%rowtype;
  v_cod  text;
  v_desde timestamptz;
  v_nome text;
begin
  select * into v_cfg from public.carbo_posvenda_config where id;
  if not found or not coalesce(v_cfg.aviso_segura_ativo, true) then return v_out; end if;

  for r in
    select distinct (x->>'bling_id')::bigint as bling_id, x->>'etapa' as etapa
      from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x
     where x->>'etapa' in ('saiu_entrega', 'entregue')
       and (x->>'bling_id') ~ '^-?[0-9]+$'
  loop
    -- Alguém já olhou e mandou enviar: passa.
    if exists (select 1 from public.carbo_aviso_liberado l
                where l.bling_id = r.bling_id and l.etapa = r.etapa) then
      continue;
    end if;

    -- O código ATUAL do card (o mesmo que o robô da transportadora lê).
    select coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), ''))
      into v_cod
      from public.carbo_esteira_cards c where c.bling_id = r.bling_id;
    if v_cod is null then continue; end if;

    select * into t from public.carbo_rastreio_transp x where x.codigo = v_cod;
    if not found then continue; end if;          -- o robô não lê este código: sai como antes

    if t.problema = any (v_cfg.aviso_segura_com) then
      v_nome := case t.problema
                  when 'avaria' then 'avaria' when 'extravio' then 'extravio'
                  when 'devolucao' then 'devolução' when 'entrega_parcial' then 'entrega parcial'
                  when 'recusado' then 'recusa' when 'apreensao' then 'apreensão'
                  else t.problema end;
      v_out := v_out || jsonb_build_object(
        'bling_id', r.bling_id, 'etapa', r.etapa, 'acao', 'segurar',
        'motivo', 'transportadora: ' || v_nome || ' registrada'
                  || coalesce(' em ' || to_char(t.problema_em at time zone 'America/Sao_Paulo', 'DD/MM'), ''));
      continue;
    end if;

    -- "Entregue": espera a transportadora ser lida DEPOIS da entrega (a avaria
    -- costuma ser registrada no mesmo dia). O robô que já leu a entrega leu
    -- tudo o que veio antes dela.
    if r.etapa = 'entregue' and coalesce(v_cfg.aviso_espera_min, 0) > 0
       and t.situacao is distinct from 'entregue'
       and coalesce(t.erro, '') not like 'tipo desconhecido%' then
      select min(m.detectado_em) into v_desde
        from public.carbo_msg_envios m
       where m.bling_id = r.bling_id and m.etapa = 'entregue' and m.status = 'pendente'
         and m.motivo like 'esperando: transportadora%';
      v_desde := coalesce(v_desde, now());
      if (t.consultado_em is null or t.consultado_em < v_desde)
         and v_desde > now() - make_interval(mins => v_cfg.aviso_espera_min) then
        v_out := v_out || jsonb_build_object(
          'bling_id', r.bling_id, 'etapa', r.etapa, 'acao', 'esperar',
          'motivo', 'esperando: transportadora');
      end if;
    end if;
  end loop;

  return v_out;
end $$;
revoke execute on function public.carbo_aviso_entrega_conferir(jsonb) from anon, public, authenticated;
grant execute on function public.carbo_aviso_entrega_conferir(jsonb) to service_role;

-- ── Liberar o aviso segurado (a tela) ───────────────────────────────────────
create or replace function public.carbo_aviso_segurado_liberar(p_bling_id bigint, p_etapa text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not coalesce(public.carbo_e_time_interno(), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if p_etapa not in ('saiu_entrega', 'entregue') then
    raise exception 'Etapa inválida' using errcode = '22023';
  end if;
  delete from public.carbo_msg_envios m
   where m.bling_id = p_bling_id and m.etapa = p_etapa
     and m.status = 'ignorado' and m.motivo like 'transportadora:%';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'nao_estava_segurado');
  end if;
  insert into public.carbo_aviso_liberado (bling_id, etapa, por)
  values (p_bling_id, p_etapa, auth.uid())
  on conflict (bling_id, etapa) do update set por = excluded.por, em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.carbo_aviso_segurado_liberar(bigint, text) from anon, public;
grant execute on function public.carbo_aviso_segurado_liberar(bigint, text) to authenticated, service_role;

-- ── A fila do robô da transportadora, com quem espera na frente ─────────────
create or replace function public.carbo_rastreio_transp_fila(
  p_limite  int     default 25,
  p_excluir text[]  default '{}',
  p_stats   boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_fila  jsonb;
  v_stats jsonb := null;
begin
  p_limite  := least(greatest(coalesce(p_limite, 25), 1), 200);
  p_excluir := coalesce(p_excluir, '{}');

  with cards as materialized (
    select distinct on (c.cod) c.cod as codigo, e.bling_id, e.transportadora, e.etapa, e.data_pedido
      from public.bling2_esteira e
      cross join lateral (select coalesce(nullif(btrim(e.rastreio_transportadora), ''),
                                          nullif(btrim(e.rastreio), '')) as cod) c
     where c.cod is not null
       and e.etapa in ('nf_emitida', 'etiqueta', 'em_transito', 'entregue')
       and e.data_pedido >= current_date - 400
       and (e.etapa <> 'entregue' or e.data_pedido >= current_date - 45)
       and coalesce(e.canal, '') !~* 'mercado\s*livre|mercadolivre|meli|amazon|shopee'
       and coalesce(e.transportadora, '') !~* 'mandae|mandaê'
       and not exists (select 1 from public.bling_lojas l
                        where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null)
     order by c.cod, e.bling_id desc
  ),
  -- Os REENVIOS do pós-venda (20261327): a etiqueta casada, ou o código digitado.
  -- Sem `bling_id`: o que a transportadora diz do reenvio não pode ser lido
  -- como problema do envio ORIGINAL do pedido.
  reenv as materialized (
    select distinct on (x.codigo) x.codigo, null::bigint as bling_id, x.transportadora,
           'em_transito'::text as etapa, x.dia as data_pedido
      from public.carbo_reenvios_codigos x
     where not exists (select 1 from cards c where c.codigo = x.codigo)
     order by x.codigo, x.dia desc
  ),
  -- Avisos de "entregue" que ESPERAM a leitura da transportadora (20261344):
  -- o código deles passa na frente, senão o aviso esperaria a volta inteira.
  esperam as materialized (
    select m.bling_id, min(m.detectado_em) as desde
      from public.carbo_msg_envios m
     where m.etapa = 'entregue' and m.status = 'pendente'
       and m.motivo like 'esperando: transportadora%'
     group by m.bling_id
  ),
  cand as materialized (
    select c.*, t.consultado_em, t.codigo is null as novo,
           (w.bling_id is not null and (t.consultado_em is null or t.consultado_em < w.desde)) as urgente
      from (select * from cards union all select * from reenv) c
      left join public.carbo_rastreio_transp t on t.codigo = c.codigo
      left join esperam w on w.bling_id = c.bling_id
     where case
             when t.codigo is null then true
             when w.bling_id is not null and t.consultado_em < w.desde then true
             when t.erro like 'tipo desconhecido%' then t.consultado_em < now() - interval '7 days'
             when t.situacao = 'entregue' then false
             when c.etapa = 'entregue' then
                  coalesce(t.situacao, '') not in ('devolucao', 'problema')
                  and t.consultas < 6 and t.consultado_em < now() - interval '8 hours'
             when t.situacao = 'devolucao' or c.data_pedido < current_date - 60
                  then t.consultado_em < now() - interval '24 hours'
             else t.consultado_em < now() - interval '3 hours'
           end
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'codigo', x.codigo, 'bling_id', x.bling_id, 'transportadora', x.transportadora)), '[]'::jsonb),
         case when p_stats then (select jsonb_build_object(
                'na_fila', count(*), 'nunca_consultados', count(*) filter (where novo),
                'mais_antigo', min(consultado_em)) from cand) end
    into v_fila, v_stats
    from (select * from cand
           where codigo <> all (p_excluir)
           order by urgente desc, novo desc, (etapa <> 'entregue') desc, consultado_em asc nulls first, codigo
           limit p_limite) x;

  return jsonb_build_object('fila', v_fila, 'stats', v_stats);
end $$;
revoke execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) from anon, public, authenticated;
grant execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) to service_role;

notify pgrst, 'reload schema';
