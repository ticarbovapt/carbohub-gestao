-- ═══════════════════════════════════════════════════════════════════════════
-- 20261346 — Problema no transporte: o CarboZé avisa, o SAC abre o atendimento
--
-- Decisão do dono do processo (30/12/2026): o número do CarboZé é só de avisos
-- (pagamento, nota, rastreio); atendimento é no SAC. Então o problema que a
-- transportadora registra gera DUAS mensagens:
--   problema_transporte      pelo CarboZé: avisa e diz que o SAC vai chamar
--   problema_transporte_sac  pelo SAC: "vamos te ajudar", oferece reenvio ou reembolso
-- A 20261345 tinha UMA, pelo SAC. Aqui ela muda de número, de texto e de modelo
-- (volta a DESLIGADA e sem aprovação) e nasce a segunda, também desligada.
--
-- Cada uma tem o seu modelo na Meta e o seu marco zero: ligar não manda para trás.
-- A `carbo_msg_fila` continua sem ser tocada.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_posvenda_config
  add column if not exists aviso_problema_sac_desde timestamptz;

-- ── A etapa nova entra no CHECK ─────────────────────────────────────────────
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
                        'problema_transporte','problema_transporte_sac'])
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

-- ── O aviso passa a sair pelo CarboZé, com outro texto e outro modelo ───────
update public.carbo_msg_templates
   set ativo = false,
       titulo = 'Problema no transporte · aviso',
       texto = $t$Olá, {{1}}! Aqui é do CarboZé.

A transportadora registrou um problema na entrega do seu pedido {{2}}.

Nosso atendimento já foi avisado e vai falar com você pelo WhatsApp do SAC CarboZé para resolver. Não é preciso responder por aqui.$t$,
       meta_template_nome = 'pedido_problema_transporte_aviso',
       meta_status = 'PENDING',
       numero_id = '1255756280958635'
 where etapa = 'problema_transporte';

-- ── A mensagem do SAC (DESLIGADA; `texto` é o espelho do que será aprovado) ──
insert into public.carbo_msg_templates
  (etapa, ativo, titulo, texto, atraso_min, canal_envio, meta_template_nome, meta_idioma,
   meta_variaveis, meta_status, meta_botao_url_de, numero_id)
values (
  'problema_transporte_sac', false, 'Problema no transporte · SAC',
  $t$Olá, {{1}}! Aqui é o atendimento do CarboZé.

Identificamos um problema no transporte do seu pedido {{2}} e vamos te ajudar a resolver.

Podemos reenviar o produto ou devolver o valor pago. Responda esta mensagem dizendo o que você prefere.$t$,
  0, 'meta', 'pedido_problema_transporte_sac', 'pt_BR',
  '[{"nome": "1", "de": "primeiro_nome", "fallback": "tudo bem"},
    {"nome": "2", "de": "pedido", "fallback": "CarboZé"}]'::jsonb,
  'PENDING', null,
  coalesce((select n.phone_number_id from public.carbo_wa_numeros n
             where n.funcao = 'sac' and n.ativo order by n.phone_number_id limit 1),
           '1255756280958635')
)
on conflict (etapa) do nothing;

-- ── Marco zero de cada uma ──────────────────────────────────────────────────
create or replace function public.carbo_problema_aviso_marco()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ativo and not coalesce(old.ativo, false) then
    if new.etapa = 'problema_transporte' then
      update public.carbo_posvenda_config set aviso_problema_desde = now() where id;
    elsif new.etapa = 'problema_transporte_sac' then
      update public.carbo_posvenda_config set aviso_problema_sac_desde = now() where id;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.carbo_problema_aviso_marco() from anon, public, authenticated;

-- ── Quem entra na lista ─────────────────────────────────────────────────────
drop function if exists public.carbo_avisos_transportadora_candidatos(boolean, boolean, timestamptz);

create or replace function public.carbo_avisos_transportadora_candidatos(
  p_saiu boolean, p_problema boolean, p_desde timestamptz,
  p_problema_sac boolean, p_desde_sac timestamptz)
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
    select distinct on (x.etapa, c.bling_id)
           x.etapa, c.bling_id, btrim(c.cliente_fone) as telefone, c.cliente::text as nome,
           jsonb_build_object('pedido', nullif(btrim(c.pedido_codigo), ''),
                              'pedido_codigo', nullif(btrim(c.pedido_codigo), ''),
                              'problema', t.problema, 'rastreio_transportadora', t.codigo) as dados
      from cfg
      cross join (values ('problema_transporte'::text, p_problema, p_desde),
                         ('problema_transporte_sac'::text, p_problema_sac, p_desde_sac)) x(etapa, faz, desde)
      join public.carbo_rastreio_transp t
        on t.problema = any (cfg.avisam) and t.bling_id is not null and t.problema_em >= x.desde
      join public.carbo_esteira_cards c on c.bling_id = t.bling_id
     where x.faz
       and c.etapa <> 'cancelado'
       and nullif(btrim(c.cliente_fone), '') is not null
       and t.codigo = coalesce(nullif(btrim(c.rastreio_transportadora), ''), nullif(btrim(c.rastreio), ''))
       -- Só o que ninguém começou a tratar.
       and not exists (select 1 from public.carbo_posvenda_casos k where k.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_reenvios r where r.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_entrega_trato tr where tr.bling_id = c.bling_id)
       and not exists (select 1 from public.carbo_msg_envios v
                        where v.bling_id = c.bling_id and v.etapa = x.etapa and v.status <> 'pendente')
       and not exists (select 1 from public.carbo_msg_disparo d
                        where d.etapa = x.etapa and d.bling_id = c.bling_id)
     order by x.etapa, c.bling_id, t.problema_em desc
  )
  select * from saiu
  union all
  select * from prob;
$$;

revoke execute on function public.carbo_avisos_transportadora_candidatos(boolean, boolean, timestamptz, boolean, timestamptz)
  from anon, public, authenticated;
grant execute on function public.carbo_avisos_transportadora_candidatos(boolean, boolean, timestamptz, boolean, timestamptz)
  to service_role;

create or replace function public.carbo_avisos_transportadora_enfileirar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg         public.carbo_posvenda_config%rowtype;
  v_saiu_modelo boolean;
  v_prob_modelo boolean;
  v_sac_modelo  boolean;
  v_faz_saiu    boolean;
  v_faz_prob    boolean;
  v_faz_sac     boolean;
  v_saiu        int := 0;
  v_prob        int := 0;
  v_sac         int := 0;
  v_desde       timestamptz;
  v_desde_sac   timestamptz;
begin
  select * into v_cfg from public.carbo_posvenda_config where id;
  if not found then
    return jsonb_build_object('ensaio', p_ensaio, 'motivo', 'sem configuração do pós-venda');
  end if;

  select coalesce(bool_or(t.etapa = 'saiu_entrega'), false),
         coalesce(bool_or(t.etapa = 'problema_transporte'), false),
         coalesce(bool_or(t.etapa = 'problema_transporte_sac'), false)
    into v_saiu_modelo, v_prob_modelo, v_sac_modelo
    from public.carbo_msg_templates t
   where t.etapa in ('saiu_entrega', 'problema_transporte', 'problema_transporte_sac')
     and t.ativo and t.canal_envio = 'meta'
     and t.meta_status = 'APPROVED' and t.meta_template_nome is not null;

  v_faz_saiu := p_ensaio or (v_cfg.saiu_entrega_pela_transportadora and v_saiu_modelo);
  v_faz_prob := p_ensaio or (v_prob_modelo and v_cfg.aviso_problema_desde is not null);
  v_faz_sac  := p_ensaio or (v_sac_modelo and v_cfg.aviso_problema_sac_desde is not null);
  -- No ensaio com o modelo ainda desligado, conta os problemas das últimas 24 horas.
  v_desde := case when v_prob_modelo and v_cfg.aviso_problema_desde is not null
                    then greatest(v_cfg.aviso_problema_desde, now() - interval '7 days')
                  else now() - interval '24 hours' end;
  v_desde_sac := case when v_sac_modelo and v_cfg.aviso_problema_sac_desde is not null
                        then greatest(v_cfg.aviso_problema_sac_desde, now() - interval '7 days')
                      else now() - interval '24 hours' end;

  if not (v_faz_saiu or v_faz_prob or v_faz_sac) then
    return jsonb_build_object('ensaio', false, 'novos', 0);
  end if;

  if p_ensaio then
    select count(*) filter (where k.etapa = 'saiu_entrega'),
           count(*) filter (where k.etapa = 'problema_transporte'),
           count(*) filter (where k.etapa = 'problema_transporte_sac')
      into v_saiu, v_prob, v_sac
      from public.carbo_avisos_transportadora_candidatos(true, true, v_desde, true, v_desde_sac) k;
  else
    with ins as (
      -- A do SAC entra na lista dois segundos depois: sai logo após o aviso do CarboZé.
      insert into public.carbo_msg_disparo (etapa, bling_id, telefone, nome, dados, observacao, incluido_em)
      select k.etapa, k.bling_id, k.telefone, k.nome, k.dados, 'transportadora',
             now() + case when k.etapa = 'problema_transporte_sac' then interval '2 seconds' else interval '0' end
        from public.carbo_avisos_transportadora_candidatos(v_faz_saiu, v_faz_prob, v_desde, v_faz_sac, v_desde_sac) k
      on conflict (etapa, bling_id) do nothing
      returning etapa
    )
    select count(*) filter (where etapa = 'saiu_entrega'),
           count(*) filter (where etapa = 'problema_transporte'),
           count(*) filter (where etapa = 'problema_transporte_sac')
      into v_saiu, v_prob, v_sac from ins;
  end if;

  return jsonb_build_object(
    'ensaio', p_ensaio,
    'saiu_entrega', jsonb_build_object(
      'ligado', v_cfg.saiu_entrega_pela_transportadora, 'modelo_pronto', v_saiu_modelo,
      'max_horas', v_cfg.saiu_entrega_max_horas,
      case when p_ensaio then 'entrariam' else 'novos' end, v_saiu),
    'problema', jsonb_build_object(
      'modelo_pronto', v_prob_modelo, 'desde', v_desde, 'problemas', to_jsonb(v_cfg.aviso_problema_com),
      case when p_ensaio then 'entrariam' else 'novos' end, v_prob),
    'problema_sac', jsonb_build_object(
      'modelo_pronto', v_sac_modelo, 'desde', v_desde_sac,
      case when p_ensaio then 'entrariam' else 'novos' end, v_sac));
end $$;

revoke execute on function public.carbo_avisos_transportadora_enfileirar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_avisos_transportadora_enfileirar(boolean) to service_role;

comment on function public.carbo_avisos_transportadora_enfileirar(boolean) is
  'Cron 1 min. Põe em carbo_msg_disparo o "saiu para entrega" lido pelo robô da transportadora e as duas mensagens de problema no transporte: problema_transporte (aviso, pelo CarboZé) e problema_transporte_sac (abre o atendimento, pelo SAC). Cada uma só depois de o modelo ser ligado. p_ensaio (padrão true) só conta. Ver 20261345 e 20261346.';
