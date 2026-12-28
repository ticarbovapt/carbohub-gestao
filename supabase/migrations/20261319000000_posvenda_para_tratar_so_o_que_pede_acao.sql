-- ═══════════════════════════════════════════════════════════════════════════
-- 20261319 — Pós-venda: "Para tratar" só com o que pede uma ação AGORA
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Documento do dono do processo de 28/12/2026 (etapa 1): a aba mostrava 595
-- pedidos e ~100 a 150 pediam ação. O resto era canal que não é nosso, pedido
-- dentro do prazo do CD, rastreio desatualizado e caso já resolvido.
--
--   carbo_feriados / carbo_dias_uteis(de, ate)    dias ÚTEIS (sem sábado, domingo e feriado)
--   carbo_posvenda_config                         prazo do CD (5 dias úteis), parado (7 dias), folga da previsão (2)
--   carbo_posvenda_canais_fora                    canais que o pós-venda não atende (CADASTRO)
--   carbo_rastreio_transp (+ _fila)               o que a TRANSPORTADORA diz (robô `rastreio-transportadora`)
--   carbo_entrega_trato                           ganha a situação `aguardando_transportadora`
--   carbo_rastreio_fila                           deixa de esquecer pedido com mais de 60 dias
--   carbo_posvenda                                a régua nova e a fila calculada no banco
--
-- A régua (cabeçalho da função):
--   · canal do cadastro `carbo_posvenda_canais_fora` não entra na fila;
--   · ainda com a gente (sem NF, sem etiqueta, nunca postado) só é problema
--     depois de 5 dias ÚTEIS desde a COMPRA;
--   · a transportadora diz "coletado" ⇒ não é "nunca postado"; diz "entregue"
--     ⇒ não é problema (nem com etiqueta vencida); diz avaria, extravio,
--     devolução ⇒ é problema MESMO com o aviso de entregue;
--   · com a transportadora: parado há 7 dias (só quando ela informa eventos)
--     ou 2 dias além da previsão;
--   · tratativa "Aguardando transportadora" e "Reenviado" saem do contador e
--     vão para "Aguardando"; tratativa encerrada depois da reclamação encerra
--     a reclamação;
--   · cada pedido leva `atencao` (responder | agir) e `aguardando`: a tela não
--     repete a conta.
--
-- ⚠️ `carbo_posvenda` é reescrita por inteiro, e SÓ se o texto vivo for
-- exatamente o que as migrações 20261174 → 81 → 82 produziram (impressão
-- digital conferida). Diferente ⇒ nada muda, fica em `carbo_migracao_log`, e a
-- tela segue com a regra antiga.
-- ⚠️ A tabela da transportadora NÃO move card da Esteira nem dispara mensagem.
-- ⚠️ Alargar a fila do `rastreio-sync` faz pedido antigo andar na Esteira:
-- antes disso os avisos de trânsito/entrega desses pedidos são FREADOS
-- (`ignorado` em `carbo_msg_envios`). Sem o freio, a janela não muda.
-- ═══════════════════════════════════════════════════════════════════════════


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 1 — dias úteis                                                        ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
create table if not exists public.carbo_feriados (
  dia  date primary key,
  nome text not null
);
alter table public.carbo_feriados enable row level security;
drop policy if exists carbo_feriados_leitura on public.carbo_feriados;
create policy carbo_feriados_leitura on public.carbo_feriados
  for select to authenticated using ((select public.carbo_e_time_interno()));
revoke all on public.carbo_feriados from anon, public;
grant select on public.carbo_feriados to authenticated;

-- Feriados NACIONAIS (lei). Carnaval e Corpus Christi são ponto facultativo e
-- ficam de fora; quem quiser contá-los acrescenta a linha.
insert into public.carbo_feriados (dia, nome) values
  ('2026-01-01', 'Confraternização Universal'), ('2026-04-03', 'Sexta-feira Santa'),
  ('2026-04-21', 'Tiradentes'), ('2026-05-01', 'Dia do Trabalho'),
  ('2026-09-07', 'Independência'), ('2026-10-12', 'Nossa Senhora Aparecida'),
  ('2026-11-02', 'Finados'), ('2026-11-15', 'Proclamação da República'),
  ('2026-11-20', 'Consciência Negra'), ('2026-12-25', 'Natal'),
  ('2027-01-01', 'Confraternização Universal'), ('2027-03-26', 'Sexta-feira Santa'),
  ('2027-04-21', 'Tiradentes'), ('2027-05-01', 'Dia do Trabalho'),
  ('2027-09-07', 'Independência'), ('2027-10-12', 'Nossa Senhora Aparecida'),
  ('2027-11-02', 'Finados'), ('2027-11-15', 'Proclamação da República'),
  ('2027-11-20', 'Consciência Negra'), ('2027-12-25', 'Natal'),
  ('2028-01-01', 'Confraternização Universal'), ('2028-04-14', 'Sexta-feira Santa'),
  ('2028-04-21', 'Tiradentes'), ('2028-05-01', 'Dia do Trabalho'),
  ('2028-09-07', 'Independência'), ('2028-10-12', 'Nossa Senhora Aparecida'),
  ('2028-11-02', 'Finados'), ('2028-11-15', 'Proclamação da República'),
  ('2028-11-20', 'Consciência Negra'), ('2028-12-25', 'Natal')
on conflict (dia) do nothing;

-- Dias úteis DEPOIS de `p_de` até `p_ate` (o dia da compra não conta). Acima
-- de 120 dias corridos a conta para: já passou de qualquer prazo.
create or replace function public.carbo_dias_uteis(p_de date, p_ate date)
returns int
language sql stable set search_path = public as $$
  select case when p_de is null or p_ate is null or p_ate <= p_de then 0 else (
    select count(*)::int
      from generate_series(p_de + 1, least(p_ate, p_de + 120), interval '1 day') d
     where extract(isodow from d) < 6
       and not exists (select 1 from public.carbo_feriados f where f.dia = d::date)) end;
$$;
revoke execute on function public.carbo_dias_uteis(date, date) from anon, public;
grant execute on function public.carbo_dias_uteis(date, date) to authenticated, service_role;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 2 — os números da régua e os canais que não são do pós-venda          ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
create table if not exists public.carbo_posvenda_config (
  id                   boolean primary key default true check (id),
  prazo_cd_dias_uteis  int not null default 5 check (prazo_cd_dias_uteis between 0 and 30),
  parado_dias          int not null default 7 check (parado_dias between 1 and 60),
  previsao_folga_dias  int not null default 2 check (previsao_folga_dias between 0 and 30),
  atualizado_em        timestamptz not null default now()
);
alter table public.carbo_posvenda_config enable row level security;
revoke all on public.carbo_posvenda_config from anon, public, authenticated;
insert into public.carbo_posvenda_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.carbo_posvenda_canais_fora (
  id         bigint generated always as identity primary key,
  padrao     text not null unique,        -- expressão sobre o `canal` do pedido (sem diferenciar maiúsculas)
  motivo     text not null check (motivo in ('inativo', 'terceiro')),
  rotulo     text not null,
  orientacao text,
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
alter table public.carbo_posvenda_canais_fora enable row level security;
revoke all on public.carbo_posvenda_canais_fora from anon, public, authenticated;

insert into public.carbo_posvenda_canais_fora (padrao, motivo, rotulo, orientacao) values
  ('amazon', 'inativo', 'Amazon: canal inativo',
   'Canal inativo: não há atendimento por aqui.'),
  ('mercado\s*livre|mercadolivre|\mmeli\M', 'terceiro', 'Mercado Livre: atender pelo ML',
   'A compra é do Mercado Livre: o atendimento é feito pelo próprio Mercado Livre.')
on conflict (padrao) do nothing;

-- Expressão inválida no cadastro derrubaria a lista inteira: recusa na gravação.
create or replace function public.carbo_posvenda_canais_fora_confere()
returns trigger language plpgsql set search_path = public as $$
begin
  perform '' ~* new.padrao;
  return new;
exception when others then
  raise exception 'Expressão inválida em carbo_posvenda_canais_fora: %', new.padrao using errcode = '22023';
end $$;
drop trigger if exists trg_posvenda_canais_fora_confere on public.carbo_posvenda_canais_fora;
create trigger trg_posvenda_canais_fora_confere
  before insert or update on public.carbo_posvenda_canais_fora
  for each row execute function public.carbo_posvenda_canais_fora_confere();
revoke execute on function public.carbo_posvenda_canais_fora_confere() from anon, public, authenticated;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 3 — o que a transportadora diz                                        ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
create table if not exists public.carbo_rastreio_transp (
  codigo          text primary key,
  tipo            text,
  bling_id        bigint,
  situacao        text check (situacao is null or situacao in
                    ('sem_eventos', 'aguardando_coleta', 'em_transito', 'saiu_entrega',
                     'tentativa_falhou', 'aguardando_retirada', 'entregue', 'devolucao', 'problema')),
  problema        text check (problema is null or problema in
                    ('avaria', 'extravio', 'apreensao', 'recusado', 'devolucao', 'coleta',
                     'etiqueta_expirada', 'entrega_falhou', 'entrega_parcial', 'outro')),
  problema_titulo text,
  problema_em     timestamptz,
  coletado_em     timestamptz,
  entregue_em     timestamptz,
  ultimo_em       timestamptz,
  ultimo_titulo   text,
  ultimo_local    text,
  previsao        date,
  tentativas      int not null default 0,
  n_eventos       int not null default 0,
  eventos         jsonb not null default '[]'::jsonb,
  status_mr       text,
  erro            text,
  consultas       int not null default 0,
  consultado_em   timestamptz,
  criado_em       timestamptz not null default now()
);
create index if not exists carbo_rastreio_transp_bling_idx on public.carbo_rastreio_transp (bling_id)
  where bling_id is not null;
create index if not exists carbo_rastreio_transp_problema_idx on public.carbo_rastreio_transp (bling_id)
  where problema is not null and bling_id is not null;
alter table public.carbo_rastreio_transp enable row level security;
revoke all on public.carbo_rastreio_transp from anon, public, authenticated;
grant all on public.carbo_rastreio_transp to service_role;

create or replace function public.carbo_rastreio_transp_conta()
returns trigger language plpgsql set search_path = public as $$
begin
  new.consultas := coalesce(case when tg_op = 'UPDATE' then old.consultas end, 0) + 1;
  return new;
end $$;
drop trigger if exists trg_rastreio_transp_conta on public.carbo_rastreio_transp;
create trigger trg_rastreio_transp_conta
  before insert or update on public.carbo_rastreio_transp
  for each row execute function public.carbo_rastreio_transp_conta();
revoke execute on function public.carbo_rastreio_transp_conta() from anon, public, authenticated;

-- A fila do robô: quem ainda não foi consultado primeiro, depois o mais antigo.
-- Pedido aberto é relido a cada 3 h (1 vez por dia depois de 60 dias); entregue
-- há até 45 dias entra até a transportadora confirmar (no máximo 6 consultas).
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
  cand as materialized (
    select c.*, t.consultado_em, t.codigo is null as novo
      from cards c
      left join public.carbo_rastreio_transp t on t.codigo = c.codigo
     where case
             when t.codigo is null then true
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
           order by novo desc, (etapa <> 'entregue') desc, consultado_em asc nulls first, codigo
           limit p_limite) x;

  return jsonb_build_object('fila', v_fila, 'stats', v_stats);
end $$;
revoke execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) from anon, public, authenticated;
grant execute on function public.carbo_rastreio_transp_fila(int, text[], boolean) to service_role;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 4 — a tratativa "Aguardando transportadora"                           ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $t$
declare r record;
begin
  for r in
    select c.oid, c.conname, c.conrelid::regclass as tabela
      from pg_constraint c
      join pg_class k on k.oid = c.conrelid
      join pg_namespace n on n.oid = k.relnamespace
     where n.nspname = 'public' and k.relname like 'carbo\_entrega\_trato%' and c.contype = 'c'
       and pg_get_constraintdef(c.oid) like '%sem_solucao%'
       and pg_get_constraintdef(c.oid) not like '%aguardando_transportadora%'
  loop
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
    execute format($f$alter table %s add constraint %I check (situacao in
      ('aberto', 'em_contato', 'aguardando_transportadora', 'reenviado',
       'reembolsado', 'resolvido', 'sem_solucao'))$f$, r.tabela, r.conname);
  end loop;
end $t$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 5 — o `rastreio-sync` deixa de esquecer pedido com mais de 60 dias    ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- A fila só olhava pedido dos últimos 60 dias: o mais velho ficava "em
-- trânsito" para sempre. Vai a 400 dias — DEPOIS de frear os avisos desses
-- pedidos (eles andariam na Esteira e o cliente receberia "entregue" de um
-- pedido de meses atrás). Qualquer falha: nada muda e fica no log.
do $j$
declare
  v_oid oid; v_src text; v_n int; v_freados int;
begin
  select p.oid, p.prosrc into v_oid, v_src
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'carbo_rastreio_fila' and p.pronargs = 4;
  if v_oid is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'carbo_rastreio_fila', false, 'função de 4 argumentos não encontrada');
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_src, 'current_date\s*-\s*60\M', 'g');
  if v_n <> 2 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'carbo_rastreio_fila', v_src ~ 'current_date\s*-\s*400\M',
            format('janela de 60 dias achada %s vezes (esperado 2): nada trocado', v_n));
    return;
  end if;

  with ins as (
    insert into public.carbo_msg_envios (bling_id, etapa, status, motivo, telefone, enviado_em)
    select e.bling_id, x.etapa, 'ignorado',
           'freio 20261319: pedido com mais de 60 dias voltou a ter o rastreio lido',
           e.cliente_fone, now()
      from public.bling2_esteira e
     cross join (values ('em_transito'), ('saiu_entrega'), ('entregue')) as x(etapa)
     where e.etapa in ('nf_emitida', 'etiqueta', 'em_transito')
       and e.data_pedido < current_date - 55
    on conflict do nothing
    returning 1)
  select count(*) into v_freados from ins;

  v_src := regexp_replace(v_src, 'current_date\s*-\s*60\M', 'current_date - 400', 'g');
  execute format($f$
    create or replace function public.carbo_rastreio_fila(
      p_limite      int     default 300,
      p_repescagem  int     default 20,
      p_excluir     text[]  default '{}',
      p_stats       boolean default false
    ) returns jsonb
    language plpgsql security definer set search_path = public as %L
  $f$, v_src);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'carbo_rastreio_fila', true,
          format('janela 60 → 400 dias; %s avisos freados', v_freados));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'carbo_rastreio_fila', false, sqlerrm);
end $j$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 6 — a lista do Pós-venda com a régua nova                             ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $m$
declare
  v_oid  oid;
  v_src  text;
  v_md5  text;
  v_novo text := $corpo$
declare
  v_lim      jsonb;
  v_itens    jsonb;
  v_semanas  jsonb;
  v_antes    int;
  v_novos    int;
  v_casos    jsonb;
  v_primeiro date;
  v_desde    date;
  v_resumo   jsonb;
  v_cfg      record;
  v_hoje     date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if not p_so_casos and not p_so_atencao and p_pedido is null then
    if p_de is null or p_ate is null or p_ate < p_de then
      raise exception 'Período inválido' using errcode = '22023';
    end if;
    if p_ate - p_de > 400 then
      raise exception 'Período longo demais (máximo 400 dias)' using errcode = '22023';
    end if;
  end if;

  select coalesce(jsonb_object_agg(etapa, dias), '{}'::jsonb) into v_lim
    from public.carbo_esteira_limite where ativo;

  select coalesce(max(c.prazo_cd_dias_uteis), 5) as prazo_cd,
         coalesce(max(c.parado_dias), 7)         as parado,
         coalesce(max(c.previsao_folga_dias), 2) as folga
    into v_cfg from public.carbo_posvenda_config c;

  -- Desde quando ler as reclamações: o pedido mais antigo do que vai na lista.
  v_desde := case
    when p_pedido is not null then (select e.data_pedido from public.bling2_esteira e where e.bling_id = p_pedido)
    when p_so_atencao then current_date - 90
    when p_so_casos then (select min(e.data_pedido) from public.bling2_esteira e
                           join public.carbo_posvenda_casos k on k.bling_id = e.bling_id and k.status = 'aberto')
    else p_de
  end;

  with lim as (
    select coalesce((v_lim ->> 'confirmado')::int, 2)   as confirmado,
           coalesce((v_lim ->> 'nf_emitida')::int, 3)   as nf_emitida,
           coalesce((v_lim ->> 'etiqueta')::int, 3)     as etiqueta,
           coalesce((v_lim ->> 'em_transito')::int, 15) as em_transito
  ),
  abertos_caso as materialized (
    select k.bling_id from public.carbo_posvenda_casos k where k.status = 'aberto'
  ),
  alvo as (
    select bling_id from public.bling2_esteira
     where not p_so_casos and p_pedido is null and data_pedido between p_de and p_ate
    union
    select p_pedido where p_pedido is not null
    union
    select bling_id from public.bling2_esteira
     where etapa in ('confirmado', 'nf_emitida', 'etiqueta', 'em_transito')
    union
    select bling_id from abertos_caso
    union
    select t.bling_id from public.carbo_rastreio_transp t
     where t.problema is not null and t.bling_id is not null
    union
    select x.bling_id
      from public.carbo_posvenda_reclamacoes(
             coalesce(v_desde, current_date)::timestamp at time zone 'America/Sao_Paulo', null) x
     where p_so_atencao and x.bling_id is not null
  ),
  base as materialized (
    select e.*, r.status as r_status, r.status_descricao as r_descricao,
           r.previsao_entrega, r.postado_em as r_postado_em, r.entregue_em as r_entregue_em,
           r.ultimo_evento_em, r.url_rastreio,
           tr.situacao as tr_situacao, tr.problema as tr_problema, tr.problema_titulo as tr_problema_titulo,
           tr.problema_em as tr_problema_em, tr.coletado_em as tr_coletado_em, tr.entregue_em as tr_entregue_em,
           tr.ultimo_em as tr_ultimo_em, tr.ultimo_titulo as tr_ultimo_titulo, tr.ultimo_local as tr_ultimo_local,
           tr.previsao as tr_previsao, tr.consultado_em as tr_consultado_em, tr.eventos as tr_eventos,
           cf.motivo as cf_motivo, cf.rotulo as cf_rotulo, cf.orientacao as cf_orientacao
      from alvo a
      join public.bling2_esteira e on e.bling_id = a.bling_id
      left join lateral (
        select x.* from public.rastreio_envios x
         where x.codigo in (e.rastreio, e.rastreio_transportadora)
         order by (x.codigo = e.rastreio) desc nulls last
         limit 1
      ) r on true
      -- O que a TRANSPORTADORA diz (eventos reais, robô `rastreio-transportadora`).
      left join lateral (
        select t.* from public.carbo_rastreio_transp t
         where t.codigo in (btrim(e.rastreio_transportadora), btrim(e.rastreio))
           and t.n_eventos > 0
         order by (t.codigo = btrim(e.rastreio_transportadora)) desc nulls last
         limit 1
      ) tr on true
      -- Canal que o pós-venda não atende (cadastro).
      left join lateral (
        select f.motivo, f.rotulo, f.orientacao from public.carbo_posvenda_canais_fora f
         where f.ativo and coalesce(e.canal, '') ~* f.padrao
         order by f.id limit 1
      ) cf on true
     where not exists (
       select 1 from public.bling_lojas l
        where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null)
  ),
  fatos as materialized (
    select b.*,
           (b.etapa = 'entregue' or coalesce(b.r_status = 'entregue', false)
            or coalesce(b.tr_situacao = 'entregue', false)) as f_entregue,
           (b.etapa in ('em_transito', 'entregue') or b.r_postado_em is not null
            or b.tr_coletado_em is not null) as f_postado,
           case when b.etapa in ('confirmado', 'nf_emitida', 'etiqueta')
                then public.carbo_dias_uteis(b.data_pedido, v_hoje) end as dias_uteis
      from base b
  ),
  julgado as materialized (
    select b.*,
      case
        when b.etapa = 'cancelado' then null
        -- A transportadora registrou avaria, extravio, devolução… vale mesmo
        -- com o aviso de "entregue".
        when b.tr_problema is not null then 'transportadora'
        when b.r_status in ('problema', 'devolvido') and not b.f_entregue then 'transportadora'
        when b.f_entregue then null
        when not b.f_postado and b.me_situacao = 'vencido' and b.me_tem_ativo is not true then 'vencida'
        when not b.f_postado and b.me_situacao = 'cancelado' and b.me_tem_ativo is not true then 'cancelada'
        -- Ainda com a gente: só é problema depois do prazo do CD, em dias
        -- ÚTEIS desde a COMPRA.
        when not b.f_postado then
          case when coalesce(b.dias_uteis, 0) <= v_cfg.prazo_cd then null
               when b.etapa = 'etiqueta'   then 'nao_postado'
               when b.etapa = 'nf_emitida' then 'sem_etiqueta'
               else 'sem_nf' end
        -- Com a transportadora: parado (só quando ela informa eventos) ou
        -- além da previsão.
        when b.tr_ultimo_em is not null
             and b.tr_ultimo_em < now() - make_interval(days => v_cfg.parado) then 'parado'
        when coalesce(coalesce(b.tr_previsao, b.previsao_entrega) + v_cfg.folga,
                      coalesce(b.tr_coletado_em::date, b.r_postado_em::date, b.data_pedido) + l.em_transito)
             < v_hoje then 'atrasado'
      end as problema,
      case
        when b.tr_problema is not null then coalesce(b.tr_problema_em, b.tr_ultimo_em)
        when b.r_status in ('problema', 'devolvido') then b.ultimo_evento_em
        when not b.f_postado and b.me_situacao = 'vencido' then b.me_expirado_em
        when not b.f_postado then b.data_pedido::timestamptz
        when b.tr_ultimo_em is not null
             and b.tr_ultimo_em < now() - make_interval(days => v_cfg.parado) then b.tr_ultimo_em
        when b.etapa = 'em_transito' or b.f_postado
          then coalesce(coalesce(b.tr_previsao, b.previsao_entrega)::timestamptz, b.tr_coletado_em, b.r_postado_em, b.data_pedido::timestamptz)
        else b.data_pedido::timestamptz
      end as desde,
      (b.data_pedido - extract(dow from b.data_pedido)::int) as semana
      from fatos b cross join lim l
  ),
  com_trato as materialized (
    select j.*, t.situacao as t_situacao, t.observacao as t_observacao,
           t.atualizado_em as t_em, nullif(btrim(pr.full_name), '') as t_por,
           t.bling_id is not null as tem_trato,
           coalesce(t.situacao in ('reembolsado', 'resolvido', 'sem_solucao'), false) as trato_final,
           k.caso, k.casos_n
      from julgado j
      left join public.carbo_entrega_trato t on t.bling_id = j.bling_id
      left join public.profiles pr on pr.id = t.atualizado_por
      -- O caso que a lista mostra: o aberto; sem aberto, o mais recente.
      left join lateral (
        select (select jsonb_build_object(
                  'id', c.id, 'tipo', c.tipo, 'passo', c.passo, 'status', c.status,
                  'desfecho', c.desfecho, 'valor', c.valor,
                  'aberto_em', c.aberto_em, 'atualizado_em', c.atualizado_em,
                  'encerrado_em', c.encerrado_em,
                  'responsavel', c.responsavel,
                  'responsavel_nome', (select nullif(btrim(pr2.full_name), '')
                                         from public.profiles pr2 where pr2.id = c.responsavel),
                  'estado', c.estado, 'estado_em', c.estado_em)
                  from public.carbo_posvenda_casos c
                 where c.bling_id = j.bling_id
                 order by (c.status = 'aberto') desc, c.aberto_em desc
                 limit 1) as caso,
               (select count(*) from public.carbo_posvenda_casos c where c.bling_id = j.bling_id) as casos_n
      ) k on true
  ),
  -- O que o cliente RECLAMOU no WhatsApp (assuntos do painel do atendimento),
  -- ligado ao pedido pelo telefone (`carbo_posvenda_reclamacoes`).
  rec_msg as materialized (
    select x.* from public.carbo_posvenda_reclamacoes(
             coalesce(v_desde, current_date)::timestamp at time zone 'America/Sao_Paulo', null) x
     where x.bling_id in (select bling_id from base)
  ),
  rec0 as materialized (
    select m.bling_id, count(*) as n, min(m.ocorrido_em) as primeira_em, max(m.ocorrido_em) as ultima_em,
           (array_agg(m.texto     order by m.ocorrido_em desc))[1] as trecho,
           (array_agg(m.wa_id     order by m.ocorrido_em desc))[1] as wa_id,
           (array_agg(m.numero_id order by m.ocorrido_em desc))[1] as numero_id,
           (select coalesce(jsonb_agg(jsonb_build_object('codigo', a.codigo, 'rotulo', a.rotulo) order by a.ordem), '[]'::jsonb)
              from public.carbo_wa_assuntos a
             where a.codigo in (select u from rec_msg m2 cross join lateral unnest(m2.assuntos) u
                                 where m2.bling_id = m.bling_id)) as assuntos
      from rec_msg m group by m.bling_id
  ),
  rec as materialized (
    select r0.*,
           -- A conversa foi marcada RESOLVIDA depois da última reclamação
           -- (o instante é o do SERVIDOR, no histórico — nunca o `desde`, que
           -- vem do navegador).
           coalesce(exists (
             select 1 from public.carbo_wa_atendimento a
              where a.numero_id = r0.numero_id and a.wa_id = r0.wa_id
                and a.status = 'resolvido'
                and (select max(h.em) from public.carbo_wa_atendimento_hist h
                      where h.numero_id = r0.numero_id and h.wa_id = r0.wa_id
                        and h.status = 'resolvido' and h.marca) > r0.ultima_em
           ), false) as resolvida_na_conversa,
           g.respondida_em, g.ultima_entrada_em,
           (select min(m3.ocorrido_em) from rec_msg m3
             where m3.bling_id = r0.bling_id
               and m3.ocorrido_em > coalesce(g.resp_antes, '-infinity'::timestamptz)) as aguarda_desde,
           r0.ultima_em < now() - interval '30 days' as antiga
      from rec0 r0
      left join lateral (
        select min(mm.ocorrido_em) filter (where mm.direcao = 'saida' and mm.ocorrido_em > r0.ultima_em
                                             and (mm.enviado_por is not null or mm.enviado_por_nome is not null))
                 as respondida_em,
               max(mm.ocorrido_em) filter (where mm.direcao = 'saida' and mm.ocorrido_em <= r0.ultima_em
                                             and (mm.enviado_por is not null or mm.enviado_por_nome is not null))
                 as resp_antes,
               max(mm.ocorrido_em) filter (where mm.direcao = 'entrada') as ultima_entrada_em
          from public.carbo_wa_mensagens mm
         where mm.wa_id = r0.wa_id and mm.numero_id = r0.numero_id
           and mm.ocorrido_em >= r0.primeira_em
      ) g on true
  ),
  -- A FILA: uma regra só, calculada aqui e devolvida em cada pedido
  -- (`atencao`, `aguardando`); a tela não repete a conta.
  lista as materialized (
    select c.*, r.bling_id as r_bling, r.n as r_n, r.primeira_em as r_primeira_em, r.ultima_em as r_ultima_em,
           r.assuntos as r_assuntos, r.trecho as r_trecho, r.wa_id as r_wa_id, r.numero_id as r_numero_id,
           r.resolvida_na_conversa as r_resolvida, r.respondida_em as r_respondida_em,
           r.aguarda_desde as r_aguarda_desde, r.ultima_entrada_em as r_ultima_entrada_em, r.antiga as r_antiga,
           -- Pendente: ninguém está tratando a reclamação — sem caso aberto, o
           -- último caso (se houve) fechou ANTES dela ou foi aberto por engano,
           -- a conversa não foi resolvida depois e a tratativa do pedido não
           -- foi encerrada depois dela.
           (r.bling_id is not null and not r.resolvida_na_conversa
            and coalesce(c.caso ->> 'status', '') <> 'aberto'
            and (c.caso is null or c.caso ->> 'desfecho' = 'cancelado'
                 or (c.caso ->> 'encerrado_em')::timestamptz < r.ultima_em)
            and not (c.trato_final and c.t_em > r.ultima_em)) as rec_pendente,
           (c.problema is not null and not c.trato_final
            and coalesce(c.caso ->> 'status', '') <> 'aberto') as prob_pendente
      from com_trato c
      left join rec r on r.bling_id = c.bling_id
  ),
  fila as materialized (
    select l.*,
           case
             when l.cf_motivo is not null then null
             when l.rec_pendente and l.r_respondida_em is null then 'responder'
             when l.rec_pendente then 'agir'
             when l.prob_pendente and coalesce(l.t_situacao, '') not in ('aguardando_transportadora', 'reenviado') then 'agir'
           end as atencao,
           case
             when l.cf_motivo is not null or l.rec_pendente or not l.prob_pendente then null
             when l.t_situacao = 'aguardando_transportadora' then 'transportadora'
             when l.t_situacao = 'reenviado' then 'reenvio'
           end as aguardando
      from lista l
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
              'bling_id',        c.bling_id,
              'pedido_numero',   c.pedido_numero,
              'pedido_loja',     c.pedido_loja,
              'pedido_codigo',   c.pedido_codigo,
              'canal',           c.canal,
              'data_pedido',     c.data_pedido,
              'total',           c.total,
              'cliente',         c.cliente,
              'cliente_fone',    c.cliente_fone,
              'cidade',          c.entrega_cidade,
              'uf',              c.entrega_uf,
              'etapa',           c.etapa,
              'problema',        c.problema,
              'desde',           c.desde,
              'previsao',        coalesce(c.tr_previsao, c.previsao_entrega),
              'entregue_em',     coalesce(c.r_entregue_em, c.tr_entregue_em),
              'rastreio_status', c.r_descricao,
              'transportadora',  c.transportadora,
              'rastreio',        coalesce(c.rastreio_transportadora, c.rastreio),
              'url_rastreio',    c.url_rastreio,
              'nf_numero',       c.nf_numero,
              'antes_do_corte',  c.data_pedido < p_corte,
              'atencao',         c.atencao,
              'aguardando',      c.aguardando,
              'prazo_cd', case when c.dias_uteis is null or c.f_postado or c.f_entregue then null
                               else jsonb_build_object('dias', c.dias_uteis, 'limite', v_cfg.prazo_cd,
                                                       'dentro', c.dias_uteis <= v_cfg.prazo_cd) end,
              'canal_fora', case when c.cf_motivo is null then null else jsonb_build_object(
                         'motivo', c.cf_motivo, 'rotulo', c.cf_rotulo, 'orientacao', c.cf_orientacao) end,
              'transp', case when c.tr_situacao is null then null else jsonb_build_object(
                         'situacao', c.tr_situacao, 'titulo', c.tr_ultimo_titulo, 'em', c.tr_ultimo_em,
                         'local', c.tr_ultimo_local, 'coletado_em', c.tr_coletado_em,
                         'entregue_em', c.tr_entregue_em, 'problema', c.tr_problema,
                         'problema_titulo', c.tr_problema_titulo, 'consultado_em', c.tr_consultado_em,
                         'eventos', case when p_pedido is not null then c.tr_eventos end) end,
              'trato', case when not c.tem_trato then null else jsonb_build_object(
                         'situacao', c.t_situacao, 'observacao', c.t_observacao,
                         'em', c.t_em, 'por', c.t_por) end,
              'caso',            c.caso,
              'casos_n',         c.casos_n,
              'reclamacao', case when c.r_bling is null then null else jsonb_build_object(
                         'n', c.r_n, 'primeira_em', c.r_primeira_em, 'ultima_em', c.r_ultima_em,
                         'assuntos', c.r_assuntos, 'trecho', left(c.r_trecho, 280),
                         'wa_id', c.r_wa_id, 'numero_id', c.r_numero_id,
                         'resolvida_na_conversa', c.r_resolvida,
                         'respondida_em', c.r_respondida_em,
                         'aguarda_desde', c.r_aguarda_desde,
                         'ultima_entrada_em', c.r_ultima_entrada_em,
                         'antiga', c.r_antiga,
                         'pendente', c.rec_pendente) end
            ) order by c.data_pedido, c.bling_id), '[]'::jsonb)
       from fila c
      where case when p_pedido is not null then c.bling_id = p_pedido
                 when p_so_atencao then c.atencao is not null or c.aguardando is not null
                 when p_so_casos then c.bling_id in (select bling_id from abertos_caso)
                 else c.data_pedido between p_de and p_ate end),
    (select coalesce(jsonb_agg(jsonb_build_object('semana', s.semana, 'antes', s.antes, 'n', s.n)
                               order by s.semana, s.antes), '[]'::jsonb)
       from (select c.semana, c.data_pedido < p_corte as antes, count(*) as n
               from com_trato c
              where c.problema is not null and not c.trato_final and c.cf_motivo is null
              group by 1, 2) s),
    (select count(*) from com_trato c
      where c.problema is not null and not c.trato_final and c.cf_motivo is null and c.data_pedido < p_corte),
    (select count(*) from com_trato c
      where c.problema is not null and not c.trato_final and c.cf_motivo is null and c.data_pedido >= p_corte),
    (select jsonb_build_object(
              'antes', count(*) filter (where c.data_pedido < p_corte),
              'novos', count(*) filter (where c.data_pedido >= p_corte))
       from com_trato c where c.bling_id in (select bling_id from abertos_caso)),
    -- O retrato da fila (todo pedido em andamento + reclamações da janela lida).
    (select jsonb_build_object(
              'responder',      count(*) filter (where c.atencao = 'responder'),
              'agir',           count(*) filter (where c.atencao = 'agir'),
              'aguardando_transportadora', count(*) filter (where c.aguardando = 'transportadora'),
              'reenvio',        count(*) filter (where c.aguardando = 'reenvio'),
              'outros_canais',  count(*) filter (where c.cf_motivo is not null and (c.rec_pendente or c.prob_pendente
                                   or c.etapa in ('confirmado', 'nf_emitida', 'etiqueta', 'em_transito'))),
              'no_prazo_cd',    count(*) filter (where c.cf_motivo is null and c.problema is null
                                   and not c.f_postado and not c.f_entregue
                                   and c.etapa in ('confirmado', 'nf_emitida', 'etiqueta')),
              'prazo_cd',       v_cfg.prazo_cd,
              'parado_dias',    v_cfg.parado)
       from fila c)
    into v_itens, v_semanas, v_antes, v_novos, v_casos, v_resumo;

  select min(e.data_pedido) into v_primeiro
    from public.bling2_esteira e
   where not exists (
     select 1 from public.bling_lojas l
      where e.bling_id < 0 and l.bling_id = e.loja_id and l.plataforma_fatura is not null);

  return jsonb_build_object(
    'gerado_em',     now(),
    'corte',         p_corte,
    'de',            p_de,
    'ate',           p_ate,
    'primeiro',      v_primeiro,
    'abertos',       jsonb_build_object('antes', v_antes, 'novos', v_novos),
    'casos_abertos', v_casos,
    'semanas',       v_semanas,
    'resumo',        v_resumo,
    'itens',         v_itens);
end $corpo$;
begin
  select p.oid, p.prosrc into v_oid, v_src
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'carbo_posvenda'
     and pg_get_function_identity_arguments(p.oid)
         = 'p_de date, p_ate date, p_corte date, p_so_casos boolean, p_pedido bigint, p_so_atencao boolean';
  if v_oid is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'carbo_posvenda', false, 'função de 6 argumentos não encontrada');
    return;
  end if;
  if v_src ~ 'carbo_rastreio_transp' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'carbo_posvenda', true, 'já estava com a régua nova');
    return;
  end if;
  v_md5 := md5(regexp_replace(v_src, '\s+', ' ', 'g'));
  if v_md5 <> 'e33812fa1246a5431ce33e9110610711' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'carbo_posvenda', false,
            format('texto vivo diferente do esperado (impressão %s): régua antiga mantida', v_md5));
    return;
  end if;

  insert into public.carbo_backup_funcoes (funcao, definicao)
  values ('carbo_posvenda (antes de 20261319)', pg_get_functiondef(v_oid));

  execute format($f$
    create or replace function public.carbo_posvenda(
      p_de         date    default null,
      p_ate        date    default null,
      p_corte      date    default date '2026-11-06',
      p_so_casos   boolean default false,
      p_pedido     bigint  default null,
      p_so_atencao boolean default false
    )
    returns jsonb
    language plpgsql stable security definer set search_path = public as %L
  $f$, v_novo);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'carbo_posvenda', true, 'régua nova publicada');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'carbo_posvenda', false, sqlerrm);
end $m$;

comment on function public.carbo_posvenda(date, date, date, boolean, bigint, boolean) is
  'Pós-venda (Atendimento /pos-venda): todo pedido do período menos o ML Full, com o problema (régua de dias úteis, canais fora e eventos da transportadora), a tratativa, o caso e a reclamação. Cada pedido leva `atencao` (responder|agir) e `aguardando`. p_so_atencao = a fila Para tratar + Aguardando. Ver 20261172/73/74/81/82 e 20261319.';


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ 7 — o agendamento do robô (o segredo é COPIADO de um job que funciona)║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261319000000', 'cron rastreio-transportadora-5min', false,
            'Não consegui ler o X-Cron-Secret do bling2-sync-incremental.');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'rastreio-transportadora-5min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 120000) as request_id;',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/rastreio-transportadora',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"source":"cron"}'
  );
  perform cron.schedule('rastreio-transportadora-5min', '4-59/5 * * * *', v_cmd);
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'cron rastreio-transportadora-5min', true, 'agendado');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261319000000', 'cron rastreio-transportadora-5min', false, sqlerrm);
end $cron$;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ Conferência que ABORTA (só estrutura; nada que chame função guardada) ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
do $$
begin
  if public.carbo_dias_uteis(date '2026-12-21', date '2026-12-29') <> 5 then
    raise exception 'ABORTADO: carbo_dias_uteis não pulou o Natal e o fim de semana';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'carbo_posvenda') <> 1 then
    raise exception 'ABORTADO: carbo_posvenda ficou com mais de uma assinatura';
  end if;
  if has_table_privilege('authenticated', 'public.carbo_rastreio_transp', 'select')
     or has_table_privilege('anon', 'public.carbo_rastreio_transp', 'select') then
    raise exception 'ABORTADO: a API lê carbo_rastreio_transp';
  end if;
  if has_function_privilege('authenticated', 'public.carbo_rastreio_transp_fila(int, text[], boolean)', 'execute') then
    raise exception 'ABORTADO: a API executa a fila do robô';
  end if;
end $$;
