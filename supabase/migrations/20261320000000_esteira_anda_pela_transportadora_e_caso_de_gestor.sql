-- ═══════════════════════════════════════════════════════════════════════════
-- 20261320 — o card da Esteira anda pelo que a TRANSPORTADORA diz, e o caso
--            aberto por gestor fica sem responsável
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Duas decisões do dono do processo em 28/12/2026.
--
-- 1) ESTEIRA. Desde a 20261319 o robô `rastreio-transportadora` sabe quando o
--    pacote foi coletado e entregue, mas isso só corrigia o Pós-venda: o card
--    seguia em "Etiqueta" até o Melhor Envio avisar. Agora o carimbo da
--    transportadora PREENCHE o que o Melhor Envio não informou:
--
--      carbo_rastreio_transp.coletado_em  →  postado_em   (melhorenvio_envios, rastreio_envios)
--      carbo_rastreio_transp.entregue_em  →  entregue_em  (idem)
--
--    A regra da Esteira NÃO muda: ela já lê esses dois carimbos, e o robô dela
--    já enxerga a alteração (`atualizado_em` / `consultado_em`). Recompra,
--    Pós-venda e vigias leem os mesmos campos, então todos concordam.
--
--    ⚠️ Só PREENCHE o que está vazio; nunca troca o que o Melhor Envio disse.
--    ⚠️ A sincronização do Melhor Envio regrava a linha com o carimbo vazio a
--    cada rodada: o gatilho `carbo_carimbo_da_transportadora` segura o
--    carimbo que veio da transportadora (`postado_fonte`/`entregue_fonte`).
--    Erro nele nunca derruba a sincronização.
--    ⚠️ Card que anda avisa o cliente no WhatsApp. Coleta ou entrega
--    informada com mais de 48 h NÃO avisa (`ignorado` em `carbo_msg_envios`
--    ANTES de o card andar); a recente avisa, que é o certo.
--    ⚠️ Devolução depois de "entregue" não preenche entrega. Evento sem
--    tradução não conta como coleta (`_shared/rastreioTransportadora.ts`).
--    ⚠️ NASCE DESLIGADO (`carbo_posvenda_config.esteira_pela_transportadora`):
--    rode o ensaio, leia os números e ligue
--    (`supabase/consultas/esteira_pela_transportadora.sql`).
--
-- 2) CASO DE GESTOR. Gestor não vira dono ao abrir caso (20261222), e a
--    distribuição entregava o caso sem dono ao atendente — o caso aberto pelo
--    gestor caía no nome de outra pessoa. Agora o caso sem responsável só é
--    distribuído se quem abriu é atendente da equipe (ou foi aberto pelo
--    sistema). O do gestor fica com "Ninguém" até alguém pegar ou atribuir.
--    Troca no texto vivo de `carbo_atend_distribuir`; não bateu ⇒ só avisa.
-- ═══════════════════════════════════════════════════════════════════════════


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 1 — de onde veio o carimbo, e o gatilho que não deixa apagá-lo        ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
alter table public.melhorenvio_envios
  add column if not exists postado_fonte  text,
  add column if not exists entregue_fonte text;
alter table public.rastreio_envios
  add column if not exists postado_fonte  text,
  add column if not exists entregue_fonte text;
alter table public.carbo_rastreio_transp
  add column if not exists esteira_em timestamptz;
alter table public.carbo_posvenda_config
  add column if not exists esteira_pela_transportadora boolean not null default false;

create or replace function public.carbo_carimbo_da_transportadora()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Quem está gravando é a própria aplicação dos carimbos: passa.
  if coalesce(current_setting('carbo.transp_aplica', true), '') = 'on' then
    return new;
  end if;
  if old.postado_fonte = 'transportadora' then
    if new.postado_em is null then
      new.postado_em := old.postado_em; new.postado_fonte := old.postado_fonte;
    elsif new.postado_em is distinct from old.postado_em then
      new.postado_fonte := null;      -- a fonte de sempre passou a informar
    end if;
  end if;
  if old.entregue_fonte = 'transportadora' then
    if new.entregue_em is null then
      new.entregue_em := old.entregue_em; new.entregue_fonte := old.entregue_fonte;
    elsif new.entregue_em is distinct from old.entregue_em then
      new.entregue_fonte := null;
    end if;
  end if;
  return new;
exception when others then
  return new;
end $$;
revoke execute on function public.carbo_carimbo_da_transportadora() from anon, public, authenticated;

drop trigger if exists trg_carimbo_da_transportadora on public.melhorenvio_envios;
create trigger trg_carimbo_da_transportadora
  before update on public.melhorenvio_envios
  for each row execute function public.carbo_carimbo_da_transportadora();
drop trigger if exists trg_carimbo_da_transportadora on public.rastreio_envios;
create trigger trg_carimbo_da_transportadora
  before update on public.rastreio_envios
  for each row execute function public.carbo_carimbo_da_transportadora();

-- A contagem de consultas só anda quando houve consulta (a aplicação abaixo
-- também grava na linha).
create or replace function public.carbo_rastreio_transp_conta()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.consultado_em is not distinct from old.consultado_em then
    return new;
  end if;
  new.consultas := coalesce(case when tg_op = 'UPDATE' then old.consultas end, 0) + 1;
  return new;
end $$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 2 — a aplicação dos carimbos                                          ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- p_ensaio = true (o padrão): só conta. false: grava, e só com o interruptor
-- ligado.
create or replace function public.carbo_rastreio_transp_aplicar(p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ligado boolean;
  v_res    jsonb;
  v_freio  int := 0;
  v_me     int := 0;
  v_r      int := 0;
begin
  select esteira_pela_transportadora into v_ligado from public.carbo_posvenda_config where id;
  v_ligado := coalesce(v_ligado, false);
  if not p_ensaio and not v_ligado then
    return jsonb_build_object('desligado', true);
  end if;

  create temp table if not exists _transp_alvo (
    destino text, chave text, bling_id bigint, codigo text,
    novo_postado timestamptz, novo_entregue timestamptz
  ) on commit drop;
  truncate _transp_alvo;

  insert into _transp_alvo
  with fatos as materialized (
    select t.codigo, t.coletado_em,
           case when t.situacao = 'entregue' then t.entregue_em end as entregue_em
      from public.carbo_rastreio_transp t
     where t.n_eventos > 0
       and (t.coletado_em is not null or (t.situacao = 'entregue' and t.entregue_em is not null))
       and (p_ensaio or t.esteira_em is null or t.esteira_em < t.consultado_em)
  )
  select 'me', e.me_id, e.bling_id, f.codigo,
         case when e.postado_em is null then f.coletado_em end,
         case when e.entregue_em is null then f.entregue_em end
    from fatos f
    join public.melhorenvio_envios e
      on f.codigo in (e.tracking, e.self_tracking, e.melhorenvio_tracking)
   where e.cancelado_em is null
     and ((e.postado_em is null and f.coletado_em is not null)
          or (e.entregue_em is null and f.entregue_em is not null))
  union all
  select 'r', r.codigo, r.bling_id, f.codigo,
         case when r.postado_em is null then f.coletado_em end,
         case when r.entregue_em is null then f.entregue_em end
    from fatos f
    join public.rastreio_envios r on r.codigo = f.codigo
   where coalesce(r.status, '') <> 'cancelado'
     and ((r.postado_em is null and f.coletado_em is not null)
          or (r.entregue_em is null and f.entregue_em is not null));

  select jsonb_build_object(
           'ligado',            v_ligado,
           'ensaio',            p_ensaio,
           'pedidos',           count(distinct a.bling_id),
           'passam_a_postado',  count(distinct a.bling_id) filter (where a.novo_postado is not null and a.novo_entregue is null),
           'passam_a_entregue', count(distinct a.bling_id) filter (where a.novo_entregue is not null),
           'avisos_em_transito', count(distinct a.bling_id) filter (where a.novo_postado >= now() - interval '48 hours' and a.novo_entregue is null),
           'avisos_entregue',   count(distinct a.bling_id) filter (where a.novo_entregue >= now() - interval '48 hours'),
           'entregues_ha_mais_de_30_dias', count(distinct a.bling_id) filter (where a.novo_entregue < now() - interval '30 days'),
           'sem_pedido',        count(*) filter (where a.bling_id is null))
    into v_res
    from _transp_alvo a;

  if p_ensaio then
    return v_res;
  end if;

  -- O FREIO vem antes: carimbo de mais de 48 h não avisa o cliente.
  with ins as (
    insert into public.carbo_msg_envios (bling_id, etapa, status, motivo, telefone, enviado_em)
    select distinct a.bling_id, x.etapa, 'ignorado',
           'freio 20261320: a transportadora informou coleta ou entrega de mais de 48 h atrás',
           c.cliente_fone, now()
      from _transp_alvo a
      left join public.carbo_esteira_cards c on c.bling_id = a.bling_id
     cross join (values ('em_transito'), ('saiu_entrega'), ('entregue')) as x(etapa)
     where a.bling_id is not null
       and case x.etapa
             when 'entregue' then a.novo_entregue < now() - interval '48 hours'
             else a.novo_entregue is not null or a.novo_postado < now() - interval '48 hours'
           end
    on conflict do nothing
    returning 1)
  select count(*) into v_freio from ins;

  perform set_config('carbo.transp_aplica', 'on', true);

  update public.melhorenvio_envios e
     set postado_em     = coalesce(e.postado_em, a.novo_postado),
         postado_fonte  = case when e.postado_em is null and a.novo_postado is not null then 'transportadora' else e.postado_fonte end,
         entregue_em    = coalesce(e.entregue_em, a.novo_entregue),
         entregue_fonte = case when e.entregue_em is null and a.novo_entregue is not null then 'transportadora' else e.entregue_fonte end,
         atualizado_em  = now()
    from (select chave, max(novo_postado) as novo_postado, max(novo_entregue) as novo_entregue
            from _transp_alvo where destino = 'me' group by chave) a
   where e.me_id = a.chave;
  get diagnostics v_me = row_count;

  update public.rastreio_envios r
     set postado_em     = coalesce(r.postado_em, a.novo_postado),
         postado_fonte  = case when r.postado_em is null and a.novo_postado is not null then 'transportadora' else r.postado_fonte end,
         entregue_em    = coalesce(r.entregue_em, a.novo_entregue),
         entregue_fonte = case when r.entregue_em is null and a.novo_entregue is not null then 'transportadora' else r.entregue_fonte end,
         consultado_em  = now()
    from (select chave, max(novo_postado) as novo_postado, max(novo_entregue) as novo_entregue
            from _transp_alvo where destino = 'r' group by chave) a
   where r.codigo = a.chave;
  get diagnostics v_r = row_count;

  perform set_config('carbo.transp_aplica', '', true);

  -- O card é recalculado na próxima rodada do robô da Esteira (1 min).
  insert into public.carbo_esteira_pendentes (bling_id)
  select distinct a.bling_id from _transp_alvo a where a.bling_id is not null
  on conflict do nothing;

  update public.carbo_rastreio_transp t
     set esteira_em = now()
   where t.n_eventos > 0
     and (t.coletado_em is not null or (t.situacao = 'entregue' and t.entregue_em is not null))
     and (t.esteira_em is null or t.esteira_em < t.consultado_em);

  return v_res || jsonb_build_object('etiquetas', v_me, 'rastreios', v_r, 'avisos_freados', v_freio);
end $$;
revoke execute on function public.carbo_rastreio_transp_aplicar(boolean) from anon, public, authenticated;
grant execute on function public.carbo_rastreio_transp_aplicar(boolean) to service_role;

-- SQL puro, de 5 em 5 minutos; desligado, a função volta na primeira linha.
do $cron$
declare j bigint;
begin
  for j in select jobid from cron.job where jobname = 'carbo-rastreio-transp-aplicar-5min' loop
    perform cron.unschedule(j);
  end loop;
  perform cron.schedule('carbo-rastreio-transp-aplicar-5min', '1-59/5 * * * *',
                        $c$select public.carbo_rastreio_transp_aplicar(false)$c$);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261320000000', 'cron carbo-rastreio-transp-aplicar-5min', true, 'agendado (a função nasce desligada)');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261320000000', 'cron carbo-rastreio-transp-aplicar-5min', false, sqlerrm);
end $cron$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 3 — caso aberto por gestor não entra na distribuição                  ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $d$
declare
  v_oid oid; v_src text; v_n int;
  v_pat constant text := $p$\(c\.responsavel\s+is\s+null\s+and\s+greatest\(c\.aberto_em,\s*c\.atualizado_em\)\s*>=\s*coalesce\(f\.distribuir_desde,\s*'infinity'\)\)$p$;
begin
  select p.oid, p.prosrc into v_oid, v_src
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'carbo_atend_distribuir' and p.pronargs = 1;
  if v_oid is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261320000000', 'carbo_atend_distribuir', false, 'função não encontrada');
    return;
  end if;
  if v_src ~ 'carbo_atend_e_atendente\(c\.aberto_por\)' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261320000000', 'carbo_atend_distribuir', true, 'já estava com a regra');
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_src, v_pat, 'g');
  if v_n <> 1 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261320000000', 'carbo_atend_distribuir', false,
            format('trecho dos casos sem dono achado %s vezes (esperado 1): nada trocado', v_n));
    return;
  end if;
  insert into public.carbo_backup_funcoes (funcao, definicao)
  values ('carbo_atend_distribuir (antes de 20261320)', pg_get_functiondef(v_oid));
  v_src := regexp_replace(v_src, v_pat,
    $r$(c.responsavel is null
              and greatest(c.aberto_em, c.atualizado_em) >= coalesce(f.distribuir_desde, 'infinity')
              -- Aberto por gestor (que não vira dono): fica com "Ninguém".
              and (c.aberto_por is null or public.carbo_atend_e_atendente(c.aberto_por)))$r$);
  execute format($f$
    create or replace function public.carbo_atend_distribuir(p_ensaio boolean default false)
    returns jsonb
    language plpgsql volatile security definer set search_path = public as %L
  $f$, v_src);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261320000000', 'carbo_atend_distribuir', true, 'caso aberto por gestor fica fora da distribuição');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261320000000', 'carbo_atend_distribuir', false, sqlerrm);
end $d$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ Conferência que ABORTA (só estrutura)                                 ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $$
begin
  if has_function_privilege('authenticated', 'public.carbo_rastreio_transp_aplicar(boolean)', 'execute')
     or has_function_privilege('anon', 'public.carbo_rastreio_transp_aplicar(boolean)', 'execute') then
    raise exception 'ABORTADO: a API executa carbo_rastreio_transp_aplicar';
  end if;
  if (select count(*) from pg_trigger where tgname = 'trg_carimbo_da_transportadora' and not tgisinternal) <> 2 then
    raise exception 'ABORTADO: o gatilho do carimbo não está nas duas tabelas';
  end if;
end $$;
