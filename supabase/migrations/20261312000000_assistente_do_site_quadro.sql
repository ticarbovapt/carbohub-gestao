-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — o QUADRO no Atendimento
-- (23/12/2026)
--
-- Pedido do dono do processo: as conversas do Roberto (o chat de carbovapt.com,
-- 20261311) aparecem num quadro no app de Atendimento, uma coluna por ponto em
-- que a pessoa parou, para o time chamar quem deixou o contato e não terminou.
--
--   carbo_vapt_chat_quadro(colunas, dias, busca, situacao, teste)
--       o quadro inteiro numa chamada: o total de cada coluna (contado no
--       banco) e os primeiros cartões dela. As colunas são da TELA: ela diz
--       quais etapas formam cada uma e quantos cartões quer ver.
--   carbo_vapt_chat_detalhe(id)
--       a conversa aberta: o retrato, os dados que o chat guardou e a linha do
--       tempo dos eventos.
--   carbo_vapt_chat_marcar(id, atendida, nota)
--       "já falei com essa pessoa": tira o cartão das abertas. Desfaz igual.
--
-- ⚠️ As três exigem o app de Atendimento (`carbo_exige_app`): telefone e
--    documento de cliente não são do portal nem de outro app.
-- ⚠️ Conversa sem telefone não entra no quadro: não há como chamar.
-- ⚠️ `p_teste = true` mostra SÓ as conversas do cliente de teste; o normal as
--    deixa de fora, para o teste não virar lead.
-- ⚠️ Janela declarada: o quadro olha os últimos `p_dias` (30 por padrão, 365 no
--    máximo) e cada coluna devolve no máximo 300 cartões, com o TOTAL de
--    verdade ao lado. A tela mostra "N de M" e pede mais.
-- ═════════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── Quem já foi atendido ────────────────────────────────────────────────────
alter table public.carbo_vapt_chat_conversas
  add column if not exists atendida_em   timestamptz,
  add column if not exists atendida_por  uuid,
  add column if not exists atendida_nota text;

create index if not exists carbo_vapt_chat_conv_abertas_idx
  on public.carbo_vapt_chat_conversas (atualizado_em desc, id)
  where atendida_em is null and telefone is not null;


-- ── O cartão (o mesmo formato no quadro e no detalhe) ───────────────────────
create or replace function public.carbo_vapt_chat_cartao(c public.carbo_vapt_chat_conversas)
returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id, 'tipo', c.tipo, 'etapa', c.etapa,
    'nome', c.nome, 'telefone', c.telefone,
    'centro', c.centro, 'cidade', c.cidade, 'valor', c.valor,
    'forma_pagamento', c.forma_pagamento,
    'veiculo', nullif(btrim(concat_ws(' ', c.dados -> 'cliente' ->> 'modelo', c.dados -> 'cliente' ->> 'ano')), ''),
    'empresa', c.dados -> 'ficha' ->> 'empresa',
    'duvida', c.duvida,
    'abriu_whatsapp', c.abriu_whatsapp, 'pago', c.pago, 'teste', c.teste,
    'atendida_em', c.atendida_em,
    'criado_em', c.criado_em, 'atualizado_em', c.atualizado_em);
$$;
revoke all on function public.carbo_vapt_chat_cartao(public.carbo_vapt_chat_conversas) from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_cartao(public.carbo_vapt_chat_conversas) to service_role;


-- ── O quadro ────────────────────────────────────────────────────────────────
-- `p_colunas`: [{"id": "contato", "etapas": ["contato"], "limite": 30}, …]
create or replace function public.carbo_vapt_chat_quadro(
  p_colunas  jsonb,
  p_dias     int     default 30,
  p_busca    text    default null,
  p_situacao text    default 'abertas',
  p_teste    boolean default false
)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_dias   int  := greatest(1, least(coalesce(p_dias, 30), 365));
  v_sit    text := coalesce(nullif(p_situacao, ''), 'abertas');
  v_teste  boolean := coalesce(p_teste, false);
  v_busca  text := nullif(btrim(coalesce(p_busca, '')), '');
  v_nome   text;
  v_fone   text;
  v_desde  timestamptz;
  v_col    jsonb;
  v_etapas text[];
  v_lim    int;
  v_tot    bigint;
  v_itens  jsonb;
  v_cols   jsonb := '[]'::jsonb;
  v_abertas bigint;
  v_atendidas bigint;
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  if v_sit not in ('abertas', 'atendidas', 'todas') then
    raise exception 'Situação desconhecida: %', v_sit using errcode = '22023';
  end if;
  if p_colunas is null or jsonb_typeof(p_colunas) <> 'array'
     or jsonb_array_length(p_colunas) = 0 or jsonb_array_length(p_colunas) > 16 then
    raise exception 'Colunas do quadro inválidas.' using errcode = '22023';
  end if;

  v_desde := now() - make_interval(days => v_dias);
  if v_busca is not null then
    -- O que a pessoa digitou é texto, não padrão: % e _ valem por eles mesmos.
    v_nome := '%' || replace(replace(replace(left(v_busca, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_fone := nullif(regexp_replace(v_busca, '\D', '', 'g'), '');
    if v_fone is not null and length(v_fone) < 4 then v_fone := null; end if;
  end if;

  for v_col in select * from jsonb_array_elements(p_colunas) loop
    if jsonb_typeof(v_col -> 'etapas') <> 'array' or coalesce(v_col ->> 'id', '') = '' then
      raise exception 'Coluna do quadro inválida.' using errcode = '22023';
    end if;
    select coalesce(array_agg(e), '{}') into v_etapas from jsonb_array_elements_text(v_col -> 'etapas') e;
    v_lim := greatest(1, least(coalesce((v_col ->> 'limite')::int, 30), 300));

    -- `c` inteiro (e não `c.*`): o cartão recebe a LINHA da tabela, e um CTE com
    -- `c.*` devolve um registro anônimo que a função não aceita.
    with base as (
      select c as linha, c.atualizado_em, c.id from public.carbo_vapt_chat_conversas c
      where c.etapa = any (v_etapas)
        and c.telefone is not null
        and c.teste = v_teste
        and c.atualizado_em >= v_desde
        and (v_sit = 'todas'
             or (v_sit = 'abertas' and c.atendida_em is null)
             or (v_sit = 'atendidas' and c.atendida_em is not null))
        and (v_busca is null
             or c.nome ilike v_nome escape '\'
             or (v_fone is not null and regexp_replace(c.telefone, '\D', '', 'g') like '%' || v_fone || '%'))
    ), pag as (
      select * from base order by atualizado_em desc, id limit v_lim
    )
    select (select count(*) from base),
           coalesce((select jsonb_agg(public.carbo_vapt_chat_cartao(p.linha) order by p.atualizado_em desc, p.id) from pag p), '[]'::jsonb)
      into v_tot, v_itens;

    v_cols := v_cols || jsonb_build_object('id', v_col ->> 'id', 'total', v_tot, 'limite', v_lim, 'itens', v_itens);
  end loop;

  -- Os dois números do seletor de situação, na mesma janela e com a mesma marca de teste.
  select count(*) filter (where c.atendida_em is null), count(*) filter (where c.atendida_em is not null)
    into v_abertas, v_atendidas
  from public.carbo_vapt_chat_conversas c
  where c.telefone is not null and c.teste = v_teste and c.atualizado_em >= v_desde;

  return jsonb_build_object('dias', v_dias, 'situacao', v_sit, 'teste', v_teste,
                            'abertas', v_abertas, 'atendidas', v_atendidas, 'colunas', v_cols);
end $$;


-- ── A conversa aberta ───────────────────────────────────────────────────────
create or replace function public.carbo_vapt_chat_detalhe(p_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  c public.carbo_vapt_chat_conversas;
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  select * into c from public.carbo_vapt_chat_conversas where id = p_id;
  if not found then
    return jsonb_build_object('conversa', null, 'eventos', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'conversa', public.carbo_vapt_chat_cartao(c) || jsonb_build_object(
      'email', c.email, 'dados', c.dados, 'pago_em', c.pago_em, 'eventos', c.eventos,
      'atendida_nota', c.atendida_nota,
      'atendida_por_nome', (select pr.full_name from public.profiles pr where pr.id = c.atendida_por)),
    -- No máximo 80 por conversa (o freio da gravação): cabe inteiro.
    'eventos', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'tipo', e.tipo, 'recebido_em', e.recebido_em)
                                          order by e.id)
                         from public.carbo_vapt_chat_eventos e where e.conversa_id = c.id), '[]'::jsonb));
end $$;


-- ── Marcar como atendida (e desfazer) ───────────────────────────────────────
create or replace function public.carbo_vapt_chat_marcar(p_id uuid, p_atendida boolean, p_nota text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  v_eu uuid := auth.uid();
  v_em timestamptz;
begin
  perform public.carbo_exige_app(array['carbo_atendimento']);
  if v_eu is null then
    raise exception 'Sem usuário.' using errcode = '42501';
  end if;
  if p_atendida is null then
    raise exception 'Diga se a conversa foi atendida.' using errcode = '22023';
  end if;

  -- ⚠️ Não mexe em `atualizado_em`: ele é a última vez que o CLIENTE fez algo,
  -- e é por ele que o quadro ordena e a janela de dias conta.
  update public.carbo_vapt_chat_conversas
     set atendida_em   = case when p_atendida then now() else null end,
         atendida_por  = case when p_atendida then v_eu else null end,
         atendida_nota = case when p_atendida then nullif(left(btrim(coalesce(p_nota, '')), 1000), '') else null end
   where id = p_id
  returning atendida_em into v_em;
  if not found then
    raise exception 'Conversa não encontrada.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'atendida_em', v_em);
end $$;


-- ── Permissões: função nova nasce aberta a anon — fecha aqui ────────────────
revoke all on function public.carbo_vapt_chat_quadro(jsonb, int, text, text, boolean) from public, anon;
revoke all on function public.carbo_vapt_chat_detalhe(uuid) from public, anon;
revoke all on function public.carbo_vapt_chat_marcar(uuid, boolean, text) from public, anon;
grant execute on function public.carbo_vapt_chat_quadro(jsonb, int, text, text, boolean) to authenticated, service_role;
grant execute on function public.carbo_vapt_chat_detalhe(uuid) to authenticated, service_role;
grant execute on function public.carbo_vapt_chat_marcar(uuid, boolean, text) to authenticated, service_role;


-- ── O mapa de uso (segurança) sabe que o Atendimento usa as funções novas ───
do $$
begin
  insert into public.carbo_seg_uso(app, nome) values
    ('atendimento', 'carbo_vapt_chat_quadro'),
    ('atendimento', 'carbo_vapt_chat_detalhe'),
    ('atendimento', 'carbo_vapt_chat_marcar')
  on conflict do nothing;
  perform public.carbo_seg_calcular();
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261312', 'mapa de uso do quadro do assistente do site', true, 'três funções registradas para o Atendimento');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261312', 'mapa de uso do quadro do assistente do site', false, sqlerrm);
end $$;

notify pgrst, 'reload schema';
