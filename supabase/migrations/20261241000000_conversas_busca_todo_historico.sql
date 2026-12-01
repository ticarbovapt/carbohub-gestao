-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas — a BUSCA olha o histórico inteiro e casa o telefone pela chave
-- (01/12/2026)
--
-- Chamado do dono do processo: procurou "(81) 99294-0838" na caixa e a tela
-- disse "0 de 277 — nada casou", com o cliente na base. Duas causas, as duas
-- caladas:
--   1. A `carbo_wa_caixa_v2` (20261188) só olhava as conversas dos últimos
--      `p_dias` (30) — inclusive na busca. Cliente que falou há 40 dias "não
--      existia", e a tela lia isso como "não temos o contato".
--   2. O número casava por TRECHO do `wa_id`. O `wa_id` da Meta vem com o 55 e,
--      em parte dos números, SEM o 9º dígito (`558192940838`); quem procura
--      digita o do cadastro, com o 9 (`81992940838`) — o trecho nunca casava.
--
-- Hoje, COM busca:
--   • a conversa de QUALQUER data que casa entra, como "quieta" (ela não é
--     trabalho da janela; só aparece porque foi procurada);
--   • o telefone casa pelo trecho OU, com 10+ dígitos, pela `carbo_fone_chave`
--     (DDD + 8 últimos, a mesma de "não contatar" e do carrinho);
--   • `total` e `ativas` continuam contando SÓ a janela — as abas e o "Todas"
--     não mudam de número por causa de uma busca.
-- Sem busca, a função devolve exatamente o que devolvia.
--
-- E `carbo_wa_busca_outros_numeros(busca, numero)`: quando a caixa não acha,
-- a tela diz em qual OUTRO número o contato está (o cliente que escreveu no
-- SAC e foi procurado no CarboZé). Só o rótulo e a contagem; abrir é ir àquela
-- caixa, que tem a regra dela.
--
-- ⚠️ A função pode estar embrulhada pela segurança (20261208000001: a original
-- vira `carbo_wa_caixa_v2__nucleo` e uma casca confere o app). Aqui troca-se o
-- NÚCLEO quando ele existe — `create or replace` na original passaria POR CIMA
-- da casca e a guarda sumiria.
-- ⚠️ Tolerante (regra de 30/11): se o corpo vivo não for o da 20261188 (a
-- âncora da janela não está lá), NÃO troca, anota em `carbo_migracao_log` e
-- segue. A conferência está no fim do arquivo, em comentário.
-- ═══════════════════════════════════════════════════════════════════════════

do $do$
declare
  v_nome text;
  v_def  text;
  v_sql  text;
begin
  v_nome := case
    when to_regprocedure('public.carbo_wa_caixa_v2__nucleo(text,integer,integer,text,uuid,uuid,text)') is not null
      then 'carbo_wa_caixa_v2__nucleo'
    else 'carbo_wa_caixa_v2' end;

  if to_regprocedure(format('public.%I(text,integer,integer,text,uuid,uuid,text)', v_nome)) is null then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261241000000', 'carbo_wa_caixa_v2', false, 'pulado: função não existe');
    return;
  end if;

  v_def := pg_get_functiondef(to_regprocedure(format('public.%I(text,integer,integer,text,uuid,uuid,text)', v_nome)));

  if v_def like '%casa_busca%' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261241000000', v_nome, true, 'já aplicada: o corpo já tem a busca no histórico');
    return;
  end if;

  if v_def not like '%r.ultima_em >= now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120)))%'
     or v_def not like '%m.wa_id like ''%%'' || t.num || ''%%''%' then
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261241000000', v_nome, false,
            'divergente: o corpo vivo não é o da 20261188 — nada trocado; conferir à mão');
    return;
  end if;

  v_sql := $sql$
create or replace function public.__NOME__(
  p_numero_id text,
  p_dias int default 30,
  p_quietas_limite int default 300,
  p_busca text default null,
  p_responsavel uuid default null,
  p_tag uuid default null,
  p_etapa text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  with termo as (
    select x.txt, x.num,
           -- ⚠️ A chave só com 10+ dígitos: com menos é número pela metade, e
           -- a chave de "9294" casaria por acaso.
           case when length(x.num) >= 10 then public.carbo_fone_chave(x.num) end as chave
      from (select nullif(btrim(public.carbo_wa_texto_chave_busca(p_busca)), '') as txt,
                   nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as num) x
  ), fonte as (
    -- A janela, pelo índice (numero_id, ultima_em) — igual a antes.
    select r.*, true as na_janela
      from public.carbo_wa_resumo r
     where r.numero_id = p_numero_id
       and r.ultima_em >= now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120)))
    union all
    -- O resto do histórico, SÓ com busca. ⚠️ A condição sobre `p_busca` é
    -- constante na consulta: sem busca o Postgres nem abre este ramo, e a
    -- caixa sem busca custa o mesmo que custava.
    select r.*, false as na_janela
      from public.carbo_wa_resumo r
     where nullif(btrim(coalesce(p_busca, '')), '') is not null
       and r.numero_id = p_numero_id
       and r.ultima_em < now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120)))
  ), base0 as (
    select r.*, c.nome as nome_whatsapp, c.last_inbound_at,
           a.status as at_status, a.desde as at_desde, a.responsavel, a.responsavel_nome,
           -- ⚠️ `coalesce` em cada parte: sem linha de atendimento, `a.status` é
           -- nulo, e NULL aqui tiraria a conversa das DUAS listas (nem ativa
           -- nem quieta) — medido no teste local da 20261188.
           (
             -- resolvida e o cliente não escreveu depois
             coalesce(a.status = 'resolvido'
                      and (r.ultima_entrada_em is null or r.ultima_entrada_em <= a.desde), false)
             or
             -- sem marca, nada pendente, ninguém de gente respondeu
             coalesce(coalesce(a.status, '') not in ('aguardando', 'resolvido')
                      and cardinality(r.pendentes_em) = 0 and r.ultima_resposta_em is null, false)
           ) as quieta,
           (t.txt is not null and (
              public.carbo_wa_texto_chave_busca(coalesce(r.cliente_pedido, '') || ' ' || coalesce(c.nome, '')) like '%' || t.txt || '%'
              or (t.num is not null and r.wa_id like '%' || t.num || '%')
              or (t.chave is not null and public.carbo_fone_chave(r.wa_id) = t.chave)
           )) as casa_busca
      from fonte r
      cross join termo t
      left join public.carbo_wa_contatos c on c.numero_id = r.numero_id and c.wa_id = r.wa_id
      left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id
     where (select public.carbo_e_time_interno())
  ), base as (
    -- A janela, e — com busca — o que casa em QUALQUER data.
    select * from base0 b where b.na_janela or b.casa_busca
  ), marcada as (
    select b.*,
           (b.na_janela and (
              not b.quieta
              or coalesce(b.last_inbound_at > now() - interval '24 hours', false)
              or coalesce(b.responsavel = (select auth.uid()), false))) as ativa
      from base b
  ), quietas as (
    select m.*
      from marcada m, termo t
     where not m.ativa
       and (p_responsavel is null or m.responsavel = p_responsavel)
       and (p_etapa is null or m.sobre_a_etapa = p_etapa)
       and (p_tag is null or exists (select 1 from public.carbo_wa_conversa_tag ct
                                      where ct.numero_id = m.numero_id and ct.wa_id = m.wa_id
                                        and ct.tag_id = p_tag))
       and (t.txt is null or m.casa_busca)
  ), quietas_pag as (
    select q.* from quietas q
     order by q.ultima_em desc, q.wa_id
     limit greatest(0, least(coalesce(p_quietas_limite, 300), 5000))
  ), linhas as (
    select m.* from marcada m where m.ativa
    union all
    select q.* from quietas_pag q
  )
  select jsonb_build_object(
    -- ⚠️ `total` e `ativas` só da JANELA: a busca não muda o número das abas.
    'total', (select count(*) from marcada where na_janela),
    'ativas', (select count(*) from marcada where ativa),
    'quietas_total', (select count(*) from quietas),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'wa_id', l.wa_id, 'numero_id', l.numero_id,
               'ultima_em', l.ultima_em, 'ultima_wamid', l.ultima_wamid, 'ultima_texto', l.ultima_texto,
               'ultima_tipo', l.ultima_tipo, 'ultima_direcao', l.ultima_direcao,
               'ultima_entrada_em', l.ultima_entrada_em, 'ultima_resposta_em', l.ultima_resposta_em,
               'pendentes_em', l.pendentes_em, 'ultima_pendente_texto', l.ultima_pendente_texto,
               'bling_id', l.bling_id, 'sobre_a_etapa', l.sobre_a_etapa, 'vinculo_exato', l.vinculo_exato,
               'cliente_pedido', l.cliente_pedido, 'nome_whatsapp', l.nome_whatsapp,
               'last_inbound_at', l.last_inbound_at,
               'at_status', l.at_status, 'at_desde', l.at_desde,
               'responsavel', l.responsavel, 'responsavel_nome', l.responsavel_nome,
               'ativa', l.ativa,
               'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'cor', t.cor) order by t.nome)
                                   from public.carbo_wa_conversa_tag ct
                                   join public.carbo_wa_tags t on t.id = ct.tag_id and t.ativo is not false
                                  where ct.numero_id = l.numero_id and ct.wa_id = l.wa_id), '[]'::jsonb))
             order by l.ultima_em desc)
        from linhas l), '[]'::jsonb)
  );
$fn$;
$sql$;

  execute replace(v_sql, '__NOME__', v_nome);

  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261241000000', v_nome, true, 'aplicada: busca no histórico inteiro + telefone pela chave');
exception when others then
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261241000000', 'carbo_wa_caixa_v2', false, 'erro: ' || sqlstate || ' ' || sqlerrm);
end
$do$;


-- ── Em que OUTRO número o contato procurado está ───────────────────────────
-- A mesma régua da busca da caixa (nome sem acento, trecho do número, chave do
-- telefone), em todos os números ATIVOS menos o da tela. Devolve
-- `[{numero_id, rotulo, cor, conversas}]`.
create or replace function public.carbo_wa_busca_outros_numeros(p_busca text, p_numero_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with termo as (
    select x.txt, x.num,
           case when length(x.num) >= 10 then public.carbo_fone_chave(x.num) end as chave
      from (select nullif(btrim(public.carbo_wa_texto_chave_busca(p_busca)), '') as txt,
                   nullif(regexp_replace(coalesce(p_busca, ''), '\D', '', 'g'), '') as num) x
  ), achadas as (
    select r.numero_id, count(*) as conversas
      from public.carbo_wa_resumo r
      cross join termo t
      join public.carbo_wa_numeros n on n.phone_number_id = r.numero_id and n.ativo
      left join public.carbo_wa_contatos c on c.numero_id = r.numero_id and c.wa_id = r.wa_id
     where (select public.carbo_e_time_interno())
       and length(coalesce(t.txt, '')) >= 2
       and r.numero_id is distinct from p_numero_id
       and (public.carbo_wa_texto_chave_busca(coalesce(r.cliente_pedido, '') || ' ' || coalesce(c.nome, '')) like '%' || t.txt || '%'
            or (t.num is not null and r.wa_id like '%' || t.num || '%')
            or (t.chave is not null and public.carbo_fone_chave(r.wa_id) = t.chave))
     group by r.numero_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'numero_id', a.numero_id, 'rotulo', n.rotulo, 'cor', n.cor, 'conversas', a.conversas)
           order by n.ordem, n.rotulo), '[]'::jsonb)
    from achadas a
    join public.carbo_wa_numeros n on n.phone_number_id = a.numero_id;
$$;

revoke execute on function public.carbo_wa_busca_outros_numeros(text, text) from anon, public;
grant execute on function public.carbo_wa_busca_outros_numeros(text, text) to authenticated, service_role;

notify pgrst, 'reload schema';

-- ── Conferência (SQL Editor) ───────────────────────────────────────────────
-- select ok, alvo, detalhe from public.carbo_migracao_log
--  where migracao = '20261241000000' order by feito_em;
--   esperado: UMA linha ok = true, "aplicada…" (alvo = carbo_wa_caixa_v2__nucleo
--   ou carbo_wa_caixa_v2). "divergente" = o corpo vivo não é o da 20261188 e a
--   busca continua presa nos 30 dias — me mande a linha.
