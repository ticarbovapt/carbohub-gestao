-- ═══════════════════════════════════════════════════════════════════════════
-- 20261274 — Finanças → CAIXAS E BANCOS, a tela do Bling, ao vivo
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (14/12/2026): "incluir essa tela com o mesmo nome,
-- caixas e bancos, refletindo no bling ao vivo" (prints do Bling: Movimentações
-- · Entradas · Saídas, saldo por dia, Incluir lançamento).
--
--   fin_caixas_lancamentos   o ESPELHO de `/caixas` (matriz = 1, filial = 2)
--   fin_caixas_estado        até onde o histórico já foi lido (e erros)
--   fin_caixas_config        o interruptor de ESCREVER no Bling (nasce DESLIGADO)
--   fin_caixas_log           quem incluiu/excluiu (append-only)
--   fin_caixas_gravar        só service role: a função `fin-caixas` grava por aqui
--   fin_caixas_lista         a tela (jsonb, paginada, com o saldo de cada linha)
--   cron fin-caixas-espelho-20min   o histórico e a categoria, aos poucos
--
-- ⚠️ "Ao vivo" é a TELA pedir à função que releia no Bling o período e a conta
-- que ela mostra (acao "sincronizar") antes de ler daqui. O cron só completa o
-- passado e a categoria (que a lista do Bling não traz).
-- ⚠️ A API do Bling NÃO tem saldo de conta: o saldo daqui é a SOMA do espelho
-- (entradas − saídas, desde o primeiro lançamento). Ele só vale depois de o
-- histórico estar lido (`fin_caixas_estado.terminou`), e a tela diz isso; o
-- ensaio da função compara com o saldo que o Bling mostra.
-- ⚠️ Excluído no Bling: some da releitura de uma janela COMPLETA ⇒ `excluido_em`
-- (nunca apaga a linha). Releitura incompleta não marca nada.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

create table if not exists public.fin_caixas_lancamentos (
  conta               smallint not null check (conta in (1, 2)),
  bling_id            bigint   not null,
  conta_financeira_id bigint,
  conta_financeira    text,
  data                date     not null,
  competencia         date,
  deb_cred            char(1)  not null check (deb_cred in ('D', 'C')),
  valor               numeric(14,2) not null check (valor >= 0),
  situacao            text,
  historico           text,
  categoria_id        bigint,
  categoria           text,
  contato_id          bigint,
  contato_nome        text,
  contato_doc         text,
  origem_tipo         text,
  origem_id           bigint,
  transferencia       boolean,
  detalhe_em          timestamptz,
  visto_em            timestamptz not null default now(),
  excluido_em         timestamptz,
  primary key (conta, bling_id)
);
create index if not exists fin_caixas_lanc_conta_data
  on public.fin_caixas_lancamentos (conta, conta_financeira_id, data, bling_id);
create index if not exists fin_caixas_lanc_sem_detalhe
  on public.fin_caixas_lancamentos (conta, data desc) where detalhe_em is null and excluido_em is null;

comment on table public.fin_caixas_lancamentos is
  'Espelho de Caixas e Bancos do Bling (/caixas), conta 1 = matriz, 2 = filial. Escrita só pela função fin-caixas (fin_caixas_gravar). Ver 20261274.';

create table if not exists public.fin_caixas_estado (
  conta         smallint primary key check (conta in (1, 2)),
  recuado_ate   date,                 -- o histórico já foi lido de recuado_ate até hoje
  vazios        int not null default 0,
  terminou      boolean not null default false,
  ultima_rodada timestamptz,
  ultima_ok     timestamptz,
  ultimo_erro   text
);
insert into public.fin_caixas_estado (conta) values (1), (2) on conflict do nothing;

create table if not exists public.fin_caixas_config (
  conta         smallint primary key check (conta in (1, 2)),
  escrita_ativa boolean not null default false
);
insert into public.fin_caixas_config (conta) values (1), (2) on conflict do nothing;

create table if not exists public.fin_caixas_log (
  id        bigint generated always as identity primary key,
  em        timestamptz not null default now(),
  conta     smallint not null,
  acao      text not null,
  bling_id  bigint,
  ok        boolean not null,
  user_id   uuid,
  user_nome text,
  corpo     jsonb,
  resposta  text
);

alter table public.fin_caixas_lancamentos enable row level security;
alter table public.fin_caixas_estado      enable row level security;
alter table public.fin_caixas_config      enable row level security;
alter table public.fin_caixas_log         enable row level security;
-- Ler: quem tem o Finanças. Escrever: só a função (service role). Sem policy de escrita.
drop policy if exists fin_caixas_lanc_ler on public.fin_caixas_lancamentos;
create policy fin_caixas_lanc_ler on public.fin_caixas_lancamentos
  for select to authenticated using ((select public.carbo_tem_app(array['carbo_financas'])));
drop policy if exists fin_caixas_estado_ler on public.fin_caixas_estado;
create policy fin_caixas_estado_ler on public.fin_caixas_estado
  for select to authenticated using ((select public.carbo_tem_app(array['carbo_financas'])));
drop policy if exists fin_caixas_config_ler on public.fin_caixas_config;
create policy fin_caixas_config_ler on public.fin_caixas_config
  for select to authenticated using ((select public.carbo_tem_app(array['carbo_financas'])));
grant select on public.fin_caixas_lancamentos, public.fin_caixas_estado, public.fin_caixas_config to authenticated;

-- ── A função grava um LOTE lido do Bling ────────────────────────────────────
-- p_completa = a janela [p_de, p_ate] (da conta financeira p_cf, ou de todas)
-- foi lida INTEIRA: o que estava aqui e não veio foi excluído lá.
create or replace function public.fin_caixas_gravar(
  p_conta    smallint,
  p_linhas   jsonb,
  p_de       date default null,
  p_ate      date default null,
  p_cf       bigint default null,
  p_completa boolean default false
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_n   int := 0;
  v_exc int := 0;
begin
  insert into public.fin_caixas_lancamentos as t
    (conta, bling_id, conta_financeira_id, conta_financeira, data, competencia, deb_cred, valor,
     situacao, historico, categoria_id, categoria, contato_id, contato_nome, contato_doc,
     origem_tipo, origem_id, transferencia, detalhe_em, visto_em, excluido_em)
  select p_conta, (l->>'bling_id')::bigint, nullif(l->>'conta_financeira_id', '')::bigint, l->>'conta_financeira',
         (l->>'data')::date, nullif(l->>'competencia', '')::date, l->>'deb_cred', (l->>'valor')::numeric,
         l->>'situacao', l->>'historico', nullif(l->>'categoria_id', '')::bigint, l->>'categoria',
         nullif(l->>'contato_id', '')::bigint, l->>'contato_nome', l->>'contato_doc',
         l->>'origem_tipo', nullif(l->>'origem_id', '')::bigint, (l->>'transferencia')::boolean,
         case when (l->>'com_detalhe')::boolean then now() end, now(), null
    from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) l
  on conflict (conta, bling_id) do update set
    conta_financeira_id = coalesce(excluded.conta_financeira_id, t.conta_financeira_id),
    conta_financeira    = coalesce(excluded.conta_financeira, t.conta_financeira),
    data                = excluded.data,
    competencia         = coalesce(excluded.competencia, t.competencia),
    deb_cred            = excluded.deb_cred,
    valor               = excluded.valor,
    situacao            = coalesce(excluded.situacao, t.situacao),
    historico           = coalesce(excluded.historico, t.historico),
    -- A lista não traz categoria: vazio da lista nunca apaga a do detalhe.
    categoria_id        = coalesce(excluded.categoria_id, t.categoria_id),
    categoria           = coalesce(excluded.categoria, t.categoria),
    contato_id          = coalesce(excluded.contato_id, t.contato_id),
    contato_nome        = coalesce(excluded.contato_nome, t.contato_nome),
    contato_doc         = coalesce(excluded.contato_doc, t.contato_doc),
    origem_tipo         = coalesce(excluded.origem_tipo, t.origem_tipo),
    origem_id           = coalesce(excluded.origem_id, t.origem_id),
    transferencia       = coalesce(excluded.transferencia, t.transferencia),
    detalhe_em          = coalesce(excluded.detalhe_em, t.detalhe_em),
    visto_em            = now(),
    excluido_em         = null;
  get diagnostics v_n = row_count;

  if p_completa and p_de is not null and p_ate is not null then
    update public.fin_caixas_lancamentos t
       set excluido_em = now()
     where t.conta = p_conta and t.excluido_em is null
       and t.data between p_de and p_ate
       and (p_cf is null or t.conta_financeira_id = p_cf)
       and not exists (select 1 from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) l
                        where (l->>'bling_id')::bigint = t.bling_id);
    get diagnostics v_exc = row_count;
  end if;
  return jsonb_build_object('gravados', v_n, 'excluidos', v_exc);
end $$;

revoke execute on function public.fin_caixas_gravar(smallint, jsonb, date, date, bigint, boolean) from public, anon, authenticated;
grant execute on function public.fin_caixas_gravar(smallint, jsonb, date, date, bigint, boolean) to service_role;

-- ── A tela ──────────────────────────────────────────────────────────────────
create or replace function public.fin_caixas_lista(
  p_conta  smallint,
  p_cf     bigint,
  p_de     date,
  p_ate    date,
  p_tipo   text default 'todos',      -- todos | entradas | saidas
  p_busca  text default null,
  p_limite int  default 200,
  p_offset int  default 0
)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_ini   numeric;
  v_res   jsonb;
  v_itens jsonb;
  v_total int;
  v_est   public.fin_caixas_estado;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_financas'])), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if p_conta not in (1, 2) or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'Empresa ou período inválido' using errcode = '22023';
  end if;
  if coalesce(p_tipo, 'todos') not in ('todos', 'entradas', 'saidas') then
    raise exception 'Tipo inválido' using errcode = '22023';
  end if;

  select * into v_est from public.fin_caixas_estado where conta = p_conta;

  -- Saldo no começo do período: tudo o que veio antes.
  select coalesce(sum(case when l.deb_cred = 'C' then l.valor else -l.valor end), 0) into v_ini
    from public.fin_caixas_lancamentos l
   where l.conta = p_conta and l.excluido_em is null and coalesce(l.situacao, 'R') <> 'E'
     and (p_cf is null or l.conta_financeira_id = p_cf) and l.data < p_de;

  with per as (
    select l.*,
           v_ini + sum(case when l.deb_cred = 'C' then l.valor else -l.valor end)
                   over (order by l.data, l.bling_id rows between unbounded preceding and current row) as saldo_apos
      from public.fin_caixas_lancamentos l
     where l.conta = p_conta and l.excluido_em is null and coalesce(l.situacao, 'R') <> 'E'
       and (p_cf is null or l.conta_financeira_id = p_cf)
       and l.data between p_de and p_ate
  ),
  filtrados as (
    select * from per
     where (coalesce(p_tipo, 'todos') = 'todos'
            or (p_tipo = 'entradas' and deb_cred = 'C')
            or (p_tipo = 'saidas' and deb_cred = 'D'))
       and (v_busca is null
            or concat_ws(' ', historico, categoria, contato_nome, conta_financeira) ilike '%' || v_busca || '%')
  ),
  pagina as (
    select * from filtrados order by data, bling_id
     limit greatest(1, least(coalesce(p_limite, 200), 500)) offset greatest(coalesce(p_offset, 0), 0)
  )
  select (select count(*) from filtrados),
         coalesce((select jsonb_agg(jsonb_build_object(
           'bling_id', x.bling_id, 'data', x.data, 'competencia', x.competencia, 'deb_cred', x.deb_cred,
           'valor', x.valor, 'historico', x.historico, 'categoria', x.categoria, 'categoria_id', x.categoria_id,
           'contato_nome', x.contato_nome, 'contato_doc', x.contato_doc, 'conta_financeira', x.conta_financeira,
           'conta_financeira_id', x.conta_financeira_id, 'origem_tipo', x.origem_tipo,
           'transferencia', x.transferencia, 'saldo_apos', x.saldo_apos, 'com_detalhe', x.detalhe_em is not null
         ) order by x.data, x.bling_id) from pagina x), '[]'::jsonb),
         jsonb_build_object(
           'saldo_inicial', v_ini,
           'entradas', (select coalesce(sum(valor), 0) from per where deb_cred = 'C'),
           'saidas',   (select coalesce(sum(valor), 0) from per where deb_cred = 'D'),
           'saldo_final', v_ini + (select coalesce(sum(case when deb_cred = 'C' then valor else -valor end), 0) from per),
           'quantidade', (select count(*) from per),
           'saldo_atual', (select coalesce(sum(case when l.deb_cred = 'C' then l.valor else -l.valor end), 0)
                             from public.fin_caixas_lancamentos l
                            where l.conta = p_conta and l.excluido_em is null and coalesce(l.situacao, 'R') <> 'E'
                              and (p_cf is null or l.conta_financeira_id = p_cf))
         )
    into v_total, v_itens, v_res;

  return jsonb_build_object(
    'itens', v_itens, 'total', coalesce(v_total, 0), 'resumo', v_res,
    'historico', jsonb_build_object(
      'completo', coalesce(v_est.terminou, false), 'lido_desde', v_est.recuado_ate,
      'ultima_ok', v_est.ultima_ok, 'ultimo_erro', v_est.ultimo_erro));
end $$;

revoke execute on function public.fin_caixas_lista(smallint, bigint, date, date, text, text, int, int) from public, anon;
grant execute on function public.fin_caixas_lista(smallint, bigint, date, date, text, text, int, int) to authenticated;

-- ── O agendamento (o segredo é COPIADO de um job que funciona) ─────────────
-- ⚠️ Sem o segredo legível NÃO aborta (migração que aborta trava as seguintes):
-- avisa no log, e o agendamento entra pela consulta supabase/consultas/caixas_e_bancos.sql.
do $cron$
declare v_secret text; v_cmd text; j bigint;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v_secret
    from cron.job where jobname = 'bling2-sync-incremental' limit 1;
  if v_secret is null or btrim(v_secret) = '' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261274000000', 'cron fin-caixas-espelho-20min', false, 'segredo do bling2-sync-incremental ilegível: não agendado');
    return;
  end if;
  for j in select jobid from cron.job where jobname = 'fin-caixas-espelho-20min' loop
    perform cron.unschedule(j);
  end loop;
  v_cmd := format(
    'select net.http_post(url := %L, headers := jsonb_build_object(%L, %L, %L, %L), body := %L::jsonb, timeout_milliseconds := 150000) as request_id;',
    'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/fin-caixas',
    'Content-Type', 'application/json',
    'X-Cron-Secret', v_secret,
    '{"acao":"espelho"}'
  );
  perform cron.schedule('fin-caixas-espelho-20min', '37-59/20 * * * *', v_cmd);
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261274000000', 'cron fin-caixas-espelho-20min', true, 'agendado (37 e 57 de cada hora)');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261274000000', 'cron fin-caixas-espelho-20min', false, 'não agendado: ' || sqlerrm);
end $cron$;
