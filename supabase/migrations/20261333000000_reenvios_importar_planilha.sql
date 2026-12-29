-- 20261333 · Reenvios: importar a planilha "Pendentes de envio" e cruzar com o quadro
--
-- Regra de migração do documento de 28/12/2026: antes de desligar a planilha
-- "Controle e Acompanhamentos", toda linha dela tem de existir no sistema com a
-- mesma situação. `carbo_reenvios_importar(linhas, ensaio)` recebe as linhas
-- (lidas da planilha por quem roda), acha o pedido de cada uma e:
--
--   não existe reenvio      cria (origem 'manual'), já com rastreio ou "não enviar"
--   Postado + rastreio      grava o código no reenvio sem etiqueta (o casamento
--                           liga a etiqueta pelo código; sem etiqueta no Melhor
--                           Envio, o robô da transportadora lê o código assim mesmo)
--   Não enviar              encerra o reenvio que ainda não foi postado
--   o que enviar / origem   vão para a anotação e o motivo, se estiverem vazios
--
-- e devolve o que NÃO bateu (a planilha diz uma coisa, o sistema outra), sem
-- escolher um lado: etiqueta ligada com código diferente do da planilha, linha
-- "aguardando" com reenvio postado, "não enviar" com pacote já postado, pedido
-- não achado. Também lista os reenvios em aberto que NÃO estão na planilha.
--
-- ⚠️ `p_ensaio` nasce TRUE: grava num sub-bloco e desfaz (o relatório sobrevive).
-- ⚠️ Só pelo SQL Editor / service role: sem execute para quem está logado.
-- ⚠️ Não compra etiqueta, não move card da Esteira, não avisa cliente.
--
-- Cada linha: {n, ref, cz, payt, me, ord, loja, sit, rastreio, enviar, origem, obs}
--   sit = aguardando | postado | nao_enviar

create or replace function public.carbo_reenvios_importar(p_linhas jsonb, p_ensaio boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l         record;
  v_ids     bigint[];
  v_bid     bigint;
  r         public.carbo_reenvios;
  v_cod     text;
  v_cod_me  text;
  v_post    boolean;
  v_nota    text;
  v_acoes   jsonb := '[]'::jsonb;
  v_diverg  jsonb := '[]'::jsonb;
  v_vistos  bigint[] := '{}';
  v_fora    jsonb;
  v_n       int := 0;
  v_res     jsonb;
begin
  if jsonb_typeof(p_linhas) is distinct from 'array' then
    raise exception 'Passe as linhas como um array json.';
  end if;

  begin
    for l in
      select x.ord::int as i,
             nullif(btrim(x.j ->> 'n'), '')        as n,
             nullif(btrim(x.j ->> 'ref'), '')      as ref,
             upper(nullif(btrim(x.j ->> 'cz'), ''))   as cz,
             upper(nullif(btrim(x.j ->> 'payt'), '')) as payt,
             upper(nullif(btrim(x.j ->> 'me'), ''))   as me,
             upper(nullif(btrim(x.j ->> 'ord'), ''))  as ordp,
             nullif(btrim(x.j ->> 'loja'), '')     as loja,
             lower(coalesce(x.j ->> 'sit', ''))    as sit,
             public.carbo_reenvio_codigo_de(x.j ->> 'rastreio') as rastreio,
             nullif(btrim(x.j ->> 'enviar'), '')   as enviar,
             nullif(btrim(x.j ->> 'origem'), '')   as origem,
             nullif(btrim(x.j ->> 'obs'), '')      as obs
        from jsonb_array_elements(p_linhas) with ordinality as x(j, ord)
    loop
      v_n := v_n + 1;
      if l.sit not in ('aguardando', 'postado', 'nao_enviar') then
        v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'situacao_desconhecida', 'planilha', l.sit);
        continue;
      end if;

      -- O pedido: CZ, depois o código da PayT, o rastreio do envio original, o
      -- protocolo do Melhor Envio, o número da loja. Só vale achado ÚNICO.
      v_ids := null;
      if l.cz is not null then
        select array_agg(distinct e.bling_id) into v_ids from public.bling2_esteira e where e.pedido_codigo = l.cz;
      end if;
      if coalesce(cardinality(v_ids), 0) = 0 and l.payt is not null then
        select array_agg(distinct e.bling_id) into v_ids from public.bling2_esteira e
         where upper(e.pedido_loja) like 'PAYT\_%\_' || l.payt escape '\';
      end if;
      if coalesce(cardinality(v_ids), 0) = 0 and l.me is not null then
        select array_agg(distinct e.bling_id) into v_ids from public.bling2_esteira e
         where l.me in (upper(btrim(e.rastreio)), upper(btrim(e.rastreio_transportadora)));
        if coalesce(cardinality(v_ids), 0) = 0 then
          select array_agg(distinct s.bling_id) into v_ids from public.melhorenvio_envios s
           where s.bling_id is not null and l.me in (upper(btrim(s.tracking)), upper(btrim(s.self_tracking)), upper(btrim(s.melhorenvio_tracking)));
        end if;
      end if;
      if coalesce(cardinality(v_ids), 0) = 0 and l.ordp is not null then
        select array_agg(distinct s.bling_id) into v_ids from public.melhorenvio_envios s
         where s.bling_id is not null and upper(btrim(s.protocol)) = l.ordp;
      end if;
      if coalesce(cardinality(v_ids), 0) = 0 and l.loja is not null then
        select array_agg(distinct e.bling_id) into v_ids from public.bling2_esteira e
         where e.pedido_loja = l.loja and e.canal ilike 'nuvem%';
      end if;

      if coalesce(cardinality(v_ids), 0) = 0 then
        v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'pedido_nao_encontrado', 'planilha', l.sit);
        continue;
      elsif cardinality(v_ids) > 1 then
        v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'mais_de_um_pedido', 'planilha', l.sit);
        continue;
      end if;
      v_bid := v_ids[1];
      v_vistos := v_vistos || v_bid;
      v_nota := nullif(concat_ws(E'\n', 'Enviar: ' || l.enviar, l.obs), '');

      -- O reenvio do pedido: o que está em aberto vem antes do encerrado.
      select * into r from public.carbo_reenvios x where x.bling_id = v_bid
       order by (x.nao_enviar_em is null) desc, x.criado_em desc limit 1;

      if not found then
        insert into public.carbo_reenvios (bling_id, origem, motivo, rastreio, observacao, nao_enviar_em, nao_enviar_motivo)
        values (v_bid, 'manual', left(l.origem, 200),
                case when l.sit = 'postado' then l.rastreio end,
                left(v_nota, 2000),
                case when l.sit = 'nao_enviar' then now() end,
                case when l.sit = 'nao_enviar' then left(coalesce(l.obs, 'Planilha: não enviar'), 500) end);
        v_acoes := v_acoes || jsonb_build_object('n', l.n, 'ref', l.ref, 'acao', 'criado', 'planilha', l.sit);
        if l.sit = 'postado' and l.rastreio is null then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'postado_sem_rastreio_na_planilha', 'planilha', l.sit);
        end if;
        continue;
      end if;

      -- O que o sistema sabe da etiqueta ligada.
      select upper(coalesce(nullif(btrim(s.tracking), ''), nullif(btrim(s.self_tracking), ''), nullif(btrim(s.melhorenvio_tracking), ''))),
             (s.postado_em is not null or s.entregue_em is not null)
        into v_cod_me, v_post
        from public.melhorenvio_envios s where s.me_id = r.me_id;
      v_cod := coalesce(v_cod_me, public.carbo_reenvio_codigo_de(r.rastreio));
      v_post := coalesce(v_post, false)
                or exists (select 1 from public.carbo_rastreio_transp t where t.codigo = v_cod and t.coletado_em is not null);

      -- Anotação e motivo só entram onde está vazio.
      if (r.observacao is null and v_nota is not null) or (r.motivo is null and l.origem is not null) then
        update public.carbo_reenvios set observacao = coalesce(observacao, left(v_nota, 2000)),
               motivo = coalesce(motivo, left(l.origem, 200)), atualizado_em = now() where id = r.id;
        v_acoes := v_acoes || jsonb_build_object('n', l.n, 'ref', l.ref, 'acao', 'anotado', 'planilha', l.sit);
      end if;

      if l.sit = 'postado' then
        if r.nao_enviar_em is not null then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'planilha_postado_sistema_encerrado', 'planilha', l.rastreio);
        elsif l.rastreio is null then
          if not v_post then
            v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'postado_sem_rastreio_na_planilha', 'sistema', v_cod);
          end if;
        elsif r.me_id is not null and v_cod_me is distinct from l.rastreio then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'etiqueta_ligada_com_outro_codigo',
                                                     'planilha', l.rastreio, 'sistema', v_cod_me);
        elsif r.me_id is null and public.carbo_reenvio_codigo_de(r.rastreio) is distinct from l.rastreio then
          update public.carbo_reenvios set rastreio = l.rastreio, atualizado_em = now() where id = r.id;
          v_acoes := v_acoes || jsonb_build_object('n', l.n, 'ref', l.ref, 'acao', 'rastreio_gravado', 'planilha', l.rastreio);
        end if;
      elsif l.sit = 'nao_enviar' then
        if r.nao_enviar_em is null and v_post then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'planilha_nao_enviar_sistema_postado', 'sistema', v_cod);
        elsif r.nao_enviar_em is null then
          update public.carbo_reenvios set nao_enviar_em = now(),
                 nao_enviar_motivo = left(coalesce(l.obs, 'Planilha: não enviar'), 500), atualizado_em = now() where id = r.id;
          v_acoes := v_acoes || jsonb_build_object('n', l.n, 'ref', l.ref, 'acao', 'encerrado', 'planilha', l.sit);
        end if;
      else  -- aguardando
        if r.nao_enviar_em is not null then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'planilha_aguardando_sistema_encerrado',
                                                     'sistema', left(r.nao_enviar_motivo, 120));
        elsif v_post then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'planilha_aguardando_sistema_postado', 'sistema', v_cod);
        elsif r.me_id is not null or v_cod is not null then
          v_diverg := v_diverg || jsonb_build_object('n', l.n, 'ref', l.ref, 'o_que', 'planilha_aguardando_sistema_com_etiqueta', 'sistema', v_cod);
        end if;
      end if;
    end loop;

    -- O caminho inverso: reenvio em aberto no sistema que a planilha não tem.
    select coalesce(jsonb_agg(jsonb_build_object('pedido', coalesce(e.pedido_codigo, e.pedido_numero), 'cliente', e.cliente,
                                                  'origem', x.origem, 'desde', x.criado_em::date,
                                                  'tem_etiqueta', x.me_id is not null) order by x.criado_em), '[]'::jsonb)
      into v_fora
      from public.carbo_reenvios x
      left join public.bling2_esteira e on e.bling_id = x.bling_id
      left join public.melhorenvio_envios s on s.me_id = x.me_id
     where x.nao_enviar_em is null
       and s.entregue_em is null
       and x.bling_id <> all (v_vistos);

    v_res := jsonb_build_object(
      'ensaio', p_ensaio,
      'linhas', v_n,
      'acoes', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb)
                  from (select a ->> 'acao' as k, count(*) as c from jsonb_array_elements(v_acoes) a group by 1) q),
      'divergencias_por_tipo', (select coalesce(jsonb_object_agg(k, c), '{}'::jsonb)
                  from (select d ->> 'o_que' as k, count(*) as c from jsonb_array_elements(v_diverg) d group by 1) q),
      'divergencias', v_diverg,
      'no_sistema_fora_da_planilha', jsonb_array_length(v_fora),
      'fora_da_planilha', v_fora);

    if p_ensaio then raise exception '__ensaio__'; end if;
  exception when others then
    if sqlerrm <> '__ensaio__' then raise; end if;
  end;

  return v_res;
end $$;

revoke execute on function public.carbo_reenvios_importar(jsonb, boolean) from anon, public, authenticated;
grant execute on function public.carbo_reenvios_importar(jsonb, boolean) to service_role;
