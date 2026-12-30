-- ═══════════════════════════════════════════════════════════════════════════
-- 20261345 — "Saiu para entrega" pela transportadora e aviso de problema ao cliente
--
-- Medido em 30/12/2026 (supabase/consultas/avisos_confirmado_e_saiu_para_entrega.sql):
--
--   "Saiu para entrega": modelo ligado e aprovado, ZERO avisos em 7 dias. A fila lê
--   `rastreio_card`, que hoje só tem postado / em_transito / problema / cancelado;
--   quem sabe do "saiu para entrega" é o robô da transportadora
--   (`carbo_rastreio_transp`, 44 pedidos naquele instante), que a fila não lê.
--
--   Avaria: a transportadora registra o problema e o cliente só fica sabendo quando
--   abre o rastreio. Decisão do dono do processo: avisar o cliente para o atendimento
--   começar por nós.
--
-- O que muda:
--   1. `carbo_avisos_transportadora_enfileirar` (cron 1 min, SQL puro) põe na lista de
--      disparos (`carbo_msg_disparo`, a mesma do aviso de pagamento) o que a
--      transportadora disse. A `carbo_msg_fila` NÃO é tocada.
--   2. "Saiu para entrega": só evento de HOJE (Brasília) e das últimas
--      `saiu_entrega_max_horas` horas. NASCE DESLIGADO
--      (`carbo_posvenda_config.saiu_entrega_pela_transportadora`).
--   3. Etapa nova `problema_transporte` (modelo `pedido_problema_transporte`, sai pelo
--      número do SAC, para a resposta cair na caixa da célula). NASCE DESLIGADA e sem
--      aprovação: ligar o modelo põe o marco zero em AGORA (não manda para trás).
--      Só problema ainda sem caso, sem reenvio e sem tratativa.
--
-- Voltar: `saiu_entrega_pela_transportadora = false` e `ativo = false` na etapa
-- `problema_transporte`; ou `select cron.unschedule('carbo-avisos-transportadora-1min')`.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_posvenda_config
  add column if not exists saiu_entrega_pela_transportadora boolean not null default false,
  add column if not exists saiu_entrega_max_horas int not null default 6,
  add column if not exists aviso_problema_com text[] not null
    default '{avaria,extravio,devolucao,entrega_parcial}'::text[],
  add column if not exists aviso_problema_desde timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.carbo_posvenda_config'::regclass
                    and conname = 'carbo_posvenda_config_saiu_horas_ck') then
    alter table public.carbo_posvenda_config
      add constraint carbo_posvenda_config_saiu_horas_ck check (saiu_entrega_max_horas between 1 and 24);
  end if;
end $$;

create index if not exists carbo_rastreio_transp_saiu_idx
  on public.carbo_rastreio_transp (ultimo_em)
  where situacao = 'saiu_entrega' and bling_id is not null;


-- ── A etapa nova entra no CHECK (mesma forma da 20261341) ───────────────────
do $$
declare
  v_lista text;
  r record;
begin
  select string_agg(quote_literal(e), ', ' order by e) into v_lista from (
    select etapa as e from public.carbo_msg_templates
    union
    select unnest(array['confirmado','nf_emitida','etiqueta','em_transito','saiu_entrega','entregue',
                        'recompra','carrinho_1','carrinho_2','carrinho_3','aviso_atraso','pagamento',
                        'problema_transporte'])
    union
    select 'recompra_' || f || '_d' || d from unnest(array['sache','frasco']) f, generate_series(1, 7) d
  ) s;

  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_msg_templates'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ 'etapa'
       and pg_get_constraintdef(con.oid) ~ 'carrinho_1'
  loop
    execute format('alter table public.carbo_msg_templates drop constraint %I', r.conname);
  end loop;
  execute 'alter table public.carbo_msg_templates add constraint carbo_msg_templates_etapa_check check (etapa in ('
          || v_lista || '))';
end $$;


-- ── O modelo (DESLIGADO; `texto` é o espelho do que será aprovado na Meta) ──
-- Sai pelo número do SAC: quem responde cai na caixa em que a célula atende.
-- Sem número de SAC ativo no cadastro, sai pelo número dos avisos do pedido.
insert into public.carbo_msg_templates
  (etapa, ativo, titulo, texto, atraso_min, canal_envio, meta_template_nome, meta_idioma,
   meta_variaveis, meta_status, meta_botao_url_de, numero_id)
values (
  'problema_transporte', false, 'Problema no transporte',
  $t$Olá, {{1}}! Aqui é do CarboZé.

A transportadora registrou um problema na entrega do seu pedido {{2}}, e já estamos cuidando disso.

Para resolvermos o quanto antes, responda esta mensagem e nosso time continua o atendimento por aqui.$t$,
  0, 'meta', 'pedido_problema_transporte', 'pt_BR',
  '[{"nome": "1", "de": "primeiro_nome", "fallback": "tudo bem"},
    {"nome": "2", "de": "pedido", "fallback": "CarboZé"}]'::jsonb,
  'PENDING', null,
  coalesce((select n.phone_number_id from public.carbo_wa_numeros n
             where n.funcao = 'sac' and n.ativo order by n.phone_number_id limit 1),
           '1255756280958635')
)
on conflict (etapa) do nothing;


-- ── Marco zero: ligar o modelo não manda para trás ──────────────────────────
create or replace function public.carbo_problema_aviso_marco()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.etapa = 'problema_transporte' and new.ativo and not coalesce(old.ativo, false) then
    update public.carbo_posvenda_config set aviso_problema_desde = now() where id;
  end if;
  return new;
end $$;
revoke execute on function public.carbo_problema_aviso_marco() from anon, public, authenticated;

drop trigger if exists trg_problema_aviso_marco on public.carbo_msg_templates;
create trigger trg_problema_aviso_marco
  after update of ativo on public.carbo_msg_templates
  for each row execute function public.carbo_problema_aviso_marco();


-- ── Quem entra na lista ─────────────────────────────────────────────────────
-- Os candidatos, num lugar só (o ensaio conta, o cron grava). Interna.
create or replace function public.carbo_avisos_transportadora_candidatos(
  p_saiu boolean, p_problema boolean, p_desde timestamptz)
returns table (etapa text, bling_id bigint, telefone text, nome text, dados jsonb)
language sql stable security definer set search_path = public as $$
  with cfg as materialized (
    select c.saiu_entrega_max_horas as horas, c.aviso_segura_com as seguram, c.aviso_problema_com as avisam,
           (now() at time zone 'America/Sao_Paulo')::date as hoje
      from public.carbo_posvenda_config c where c.id
  ), saiu as (
    select distinct on (c.bling_id)
           'saiu_entrega'::text as etapa, c.bling_id, btrim(c.cliente_fone) as telefone, c.cliente::text as nome,
           jsonb_build_object('pedido_codigo', c.pedido_codigo, 'pedido', c.pedido_codigo,
                              'rastreio_transportadora', t.codigo, 'rastreio', t.codigo) as dados
      from cfg
      join public.carbo_rastreio_transp t
        on t.situacao = 'saiu_entrega' and t.bling_id is not null and t.entregue_em is null
       and t.ultimo_em >= now() - make_interval(hours => cfg.horas)
       and (t.ultimo_em at time zone 'America/Sao_Paulo')::date = cfg.hoje
       and (t.problema is null or not (t.problema = any (cfg.seguram)))
      join public.carbo_esteira_cards c on c.bling_id = t.bling_id
     where p_saiu
       and c.etapa not in ('cancelado', 'entregue')
       and nullif(btrim(c.cliente_fone), '') is not null
       and nullif(btrim(c.pedido_codigo), '') is not null
       and t.codigo = coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), ''))
       and not exists (select 1 from public.carbo_msg_envios v
                        where v.bling_id = c.bling_id and v.etapa in ('saiu_entrega', 'entregue')
                          and v.status <> 'pendente')
       and not exists (select 1 from public.carbo_msg_disparo d
                        where d.etapa = 'saiu_entrega' and d.bling_id = c.bling_id)
     order by c.bling_id, t.ultimo_em desc
  ), prob as (
    select distinct on (c.bling_id)
           'problema_transporte'::text as etapa, c.bling_id, btrim(c.cliente_fone) as telefone, c.cliente::text as nome,
           jsonb_build_object('pedido', nullif(btrim(c.pedido_codigo), ''),
                              'pedido_codigo', nullif(btrim(c.pedido_codigo), ''),
                              'problema', t.problema, 'rastreio_transportadora', t.codigo) as dados
      from cfg
      join public.carbo_rastreio_transp t
        on t.problema = any (cfg.avisam) and t.bling_id is not null and t.problema_em >= p_desde
      join public.carbo_esteira_cards c on c.bling_id = t.bling_id
     where p_problema
       and c.etapa <> 'cancelado'
       and nullif(btrim(c.cliente_fone), '') is not null
       and t.codigo = coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), ''))
       -- Só o que ninguém começou a tratar.
       and not exists (select 1 from public.carbo_posvenda_casos k where k.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_reenvios r where r.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_entrega_trato tr where tr.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_msg_envios v
                        where v.bling_id = c.bling_id and v.etapa = 'problema_transporte'
                          and v.status <> 'pendente')
       and not exists (select 1 from public.carbo_msg_disparo d
                        where d.etapa = 'problema_transporte' and d.bling_id = c.bling_id)
     order by c.bling_id, t.problema_em desc
  )
  select * from saiu
  union all
  select * from prob;
$$;

revoke execute on function public.carbo_avisos_transportadora_candidatos(boolean, boolean, timestamptz)
  from anon, public, authenticated;
grant execute on function public.carbo_avisos_transportadora_candidatos(boolean, boolean, timestamptz)
  to service_role;

-- p_ensaio (padrão TRUE) só conta. Chamada pelo cron com FALSE.
create or replace function public.carbo_avisos_transportadora_enfileirar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg         public.carbo_posvenda_config%rowtype;
  v_saiu_modelo boolean;
  v_prob_modelo boolean;
  v_faz_saiu    boolean;
  v_faz_prob    boolean;
  v_saiu        int := 0;
  v_prob        int := 0;
  v_desde       timestamptz;
begin
  select * into v_cfg from public.carbo_posvenda_config where id;
  if not found then
    return jsonb_build_object('ensaio', p_ensaio, 'motivo', 'sem configuração do pós-venda');
  end if;

  select exists (select 1 from public.carbo_msg_templates t
                  where t.etapa = 'saiu_entrega' and t.ativo and t.canal_envio = 'meta'
                    and t.meta_status = 'APPROVED' and t.meta_template_nome is not null)
    into v_saiu_modelo;
  select exists (select 1 from public.carbo_msg_templates t
                  where t.etapa = 'problema_transporte' and t.ativo and t.canal_envio = 'meta'
                    and t.meta_status = 'APPROVED' and t.meta_template_nome is not null)
    into v_prob_modelo;

  v_faz_saiu := p_ensaio or (v_cfg.saiu_entrega_pela_transportadora and v_saiu_modelo);
  v_faz_prob := p_ensaio or (v_prob_modelo and v_cfg.aviso_problema_desde is not null);
  -- No ensaio com o modelo ainda desligado, conta os problemas das últimas 24 horas.
  v_desde := case when v_prob_modelo and v_cfg.aviso_problema_desde is not null
                    then greatest(v_cfg.aviso_problema_desde, now() - interval '7 days')
                  else now() - interval '24 hours' end;

  if not (v_faz_saiu or v_faz_prob) then
    return jsonb_build_object('ensaio', false, 'novos', 0);
  end if;

  if p_ensaio then
    select count(*) filter (where k.etapa = 'saiu_entrega'),
           count(*) filter (where k.etapa = 'problema_transporte')
      into v_saiu, v_prob
      from public.carbo_avisos_transportadora_candidatos(true, true, v_desde) k;
  else
    with ins as (
      insert into public.carbo_msg_disparo (etapa, bling_id, telefone, nome, dados, observacao)
      select k.etapa, k.bling_id, k.telefone, k.nome, k.dados, 'transportadora'
        from public.carbo_avisos_transportadora_candidatos(v_faz_saiu, v_faz_prob, v_desde) k
      on conflict (etapa, bling_id) do nothing
      returning etapa
    )
    select count(*) filter (where etapa = 'saiu_entrega'),
           count(*) filter (where etapa = 'problema_transporte')
      into v_saiu, v_prob from ins;
  end if;

  return jsonb_build_object(
    'ensaio', p_ensaio,
    'saiu_entrega', jsonb_build_object(
      'ligado', v_cfg.saiu_entrega_pela_transportadora, 'modelo_pronto', v_saiu_modelo,
      'max_horas', v_cfg.saiu_entrega_max_horas,
      case when p_ensaio then 'entrariam' else 'novos' end, v_saiu),
    'problema', jsonb_build_object(
      'modelo_pronto', v_prob_modelo, 'desde', v_desde, 'problemas', to_jsonb(v_cfg.aviso_problema_com),
      case when p_ensaio then 'entrariam' else 'novos' end, v_prob));
end $$;

revoke execute on function public.carbo_avisos_transportadora_enfileirar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_avisos_transportadora_enfileirar(boolean) to service_role;

comment on function public.carbo_avisos_transportadora_enfileirar(boolean) is
  'Cron 1 min. Põe em carbo_msg_disparo o "saiu para entrega" lido pelo robô da transportadora (só evento de hoje; liga em carbo_posvenda_config.saiu_entrega_pela_transportadora) e o aviso de problema no transporte (etapa problema_transporte; só depois de o modelo ser ligado). p_ensaio (padrão true) só conta. Ver 20261345.';

do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'carbo-avisos-transportadora-1min';
    perform cron.schedule('carbo-avisos-transportadora-1min', '* * * * *',
                          $j$select public.carbo_avisos_transportadora_enfileirar(false)$j$);
  end if;
end $c$;
