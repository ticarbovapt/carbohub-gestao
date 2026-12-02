-- ─────────────────────────────────────────────────────────────────────────────
-- Fotos e arquivos das reclamações e conversas do Mercado Livre e da Shopee
-- (pedido do dono do processo, 02/12/2026: "não dá para ver as fotos das
-- reclamações no nosso sistema?").
--
-- O espelho JÁ guardava os anexos (`ml_posvenda_claim_msgs.anexos`,
-- `ml_posvenda_pack_msgs.anexos`, `shopee_posvenda_msgs.conteudo`,
-- `shopee_posvenda_devolucoes.raw -> image/buyer_videos`); as telas só
-- mostravam a CONTAGEM.
--
--  carbo_mkt_midias(canal, tipo, ref, seller)   a lista, por mensagem (tela)
--  carbo_ml_anexo_conferir(tipo, ref, seller, arquivo)
--                                               o `ml-posvenda` (acao "anexo")
--                                               pergunta COM o JWT de quem clicou
--                                               se o arquivo é daquele item
--  bucket `marketplace-anexos` (PRIVADO)        o cofre: o arquivo do ML baixado
--                                               uma vez, servido por URL assinada
--
-- ⚠️ Funções NOVAS: as `carbo_ml_posvenda_reclamacao/_conversa` e as da Shopee
--    NÃO foram tocadas (republicar passaria por cima da casca de segurança).
-- ⚠️ A chave da mensagem é a MESMA que a tela já recebe: no ML a conversa
--    pelo `msg_id`, a reclamação pelo `em` (o mesmo `to_jsonb(enviada_em)`);
--    na Shopee o `message_id`.
-- ⚠️ O arquivo do ML só abre com o token da conta: quem baixa é a função; a
--    URL da Shopee é da própria Shopee e vai direto à tela.
-- ⚠️ Bucket sem policy nenhuma: só a service role lê e grava.
-- ─────────────────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit)
values ('marketplace-anexos', 'marketplace-anexos', false, 26214400)
on conflict (id) do nothing;

-- Os campos de UM anexo do ML, em qualquer das formas que ele chega (objeto
-- com filename/original_filename/type/size, ou só o nome do arquivo).
create or replace function public.ml_anexo_campos(a jsonb)
returns jsonb
language sql immutable set search_path = public as $$
  select case
    when jsonb_typeof(a) = 'string' then
      jsonb_build_object('arquivo', a #>> '{}', 'nome', a #>> '{}', 'mime', null, 'tamanho', null)
    when jsonb_typeof(a) = 'object' then
      jsonb_build_object(
        'arquivo', coalesce(a ->> 'filename', a ->> 'id', a ->> 'attachment_id', a ->> 'file_name'),
        'nome',    coalesce(a ->> 'original_filename', a ->> 'original_name', a ->> 'name',
                            a ->> 'filename', a ->> 'file_name'),
        'mime',    coalesce(a ->> 'type', a ->> 'content_type', a ->> 'mime_type'),
        'tamanho', case when coalesce(a ->> 'size', '') ~ '^\d+$' then (a ->> 'size')::bigint end)
    else null
  end
$$;
revoke execute on function public.ml_anexo_campos(jsonb) from anon, public;
grant execute on function public.ml_anexo_campos(jsonb) to authenticated, service_role;

-- O tipo para a tela: imagem · video · arquivo.
create or replace function public.carbo_mkt_tipo_midia(p_mime text, p_nome text)
returns text
language sql immutable set search_path = public as $$
  select case
    when lower(coalesce(p_mime, '')) like 'image/%'
      or lower(coalesce(p_nome, '')) ~ '\.(jpe?g|png|gif|webp|heic|bmp)$' then 'imagem'
    when lower(coalesce(p_mime, '')) like 'video/%'
      or lower(coalesce(p_nome, '')) ~ '\.(mp4|mov|webm|3gp|avi)$' then 'video'
    else 'arquivo'
  end
$$;
revoke execute on function public.carbo_mkt_tipo_midia(text, text) from anon, public;
grant execute on function public.carbo_mkt_tipo_midia(text, text) to authenticated, service_role;

-- A lista de fotos/arquivos de UM item, cada um com a chave da mensagem.
--  canal 'ml'     tipo 'reclamacao' (ref = claim_id) | 'conversa' (ref = pack_id, seller)
--  canal 'shopee' tipo 'devolucao'  (ref = return_sn) | 'conversa' (ref = conversation_id)
create or replace function public.carbo_mkt_midias(
  p_canal text, p_tipo text, p_ref text, p_seller bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.carbo_atend_exige_app();

  if p_canal = 'ml' and p_tipo = 'reclamacao' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'msg', to_jsonb(m.enviada_em) #>> '{}', 'de', m.sender_role, 'em', m.enviada_em,
             'arquivo', f ->> 'arquivo', 'nome', f ->> 'nome', 'mime', f ->> 'mime',
             'tamanho', f -> 'tamanho',
             'tipo', public.carbo_mkt_tipo_midia(f ->> 'mime', coalesce(f ->> 'nome', f ->> 'arquivo')),
             'url', null, 'miniatura', null)
           order by m.enviada_em, m.chave, n), '[]'::jsonb)
      into v
      from public.ml_posvenda_claims c
      join public.ml_posvenda_claim_msgs m on m.claim_id = c.claim_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(m.anexos) = 'array' then m.anexos else '[]'::jsonb end)
                 with ordinality as x(a, n)
      cross join lateral (select public.ml_anexo_campos(x.a) as f) ff
     where c.claim_id = p_ref::bigint
       and c.platform_key = any (public.ml_posvenda_contas())
       and f ->> 'arquivo' is not null;

  elsif p_canal = 'ml' and p_tipo = 'conversa' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'msg', m.msg_id, 'de', case when m.de_vendedor then 'loja' else 'comprador' end, 'em', m.enviada_em,
             'arquivo', f ->> 'arquivo', 'nome', f ->> 'nome', 'mime', f ->> 'mime',
             'tamanho', f -> 'tamanho',
             'tipo', public.carbo_mkt_tipo_midia(f ->> 'mime', coalesce(f ->> 'nome', f ->> 'arquivo')),
             'url', null, 'miniatura', null)
           order by m.enviada_em, m.msg_id, n), '[]'::jsonb)
      into v
      from public.ml_posvenda_packs pk
      join public.ml_posvenda_pack_msgs m on m.pack_id = pk.pack_id and m.seller_id = pk.seller_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(m.anexos) = 'array' then m.anexos else '[]'::jsonb end)
                 with ordinality as x(a, n)
      cross join lateral (select public.ml_anexo_campos(x.a) as f) ff
     where pk.pack_id = p_ref and pk.seller_id = p_seller
       and pk.platform_key = any (public.ml_posvenda_contas())
       and f ->> 'arquivo' is not null;

  elsif p_canal = 'shopee' and p_tipo = 'devolucao' then
    -- As provas da devolução: fotos (lista de URLs) e vídeos do comprador.
    select coalesce(jsonb_agg(i order by o), '[]'::jsonb) into v
      from (
        select 1 as g, n as o, jsonb_build_object(
                 'msg', null, 'de', 'comprador', 'em', d.criada_em,
                 'arquivo', null, 'nome', 'Foto ' || n, 'mime', null, 'tamanho', null, 'tipo', 'imagem',
                 'url', case when jsonb_typeof(x.a) = 'string' then x.a #>> '{}' else coalesce(x.a ->> 'url', x.a ->> 'image_url') end,
                 'miniatura', case when jsonb_typeof(x.a) = 'string' then x.a #>> '{}' else coalesce(x.a ->> 'thumbnail_url', x.a ->> 'url') end) as i
          from public.shopee_posvenda_devolucoes d
          cross join lateral jsonb_array_elements(case when jsonb_typeof(d.raw -> 'image') = 'array' then d.raw -> 'image' else '[]'::jsonb end)
                     with ordinality as x(a, n)
         where d.return_sn = p_ref
        union all
        select 2, 1000 + n, jsonb_build_object(
                 'msg', null, 'de', 'comprador', 'em', d.criada_em,
                 'arquivo', null, 'nome', 'Vídeo ' || n, 'mime', null, 'tamanho', null, 'tipo', 'video',
                 'url', case when jsonb_typeof(x.a) = 'string' then x.a #>> '{}' else coalesce(x.a ->> 'video_url', x.a ->> 'url') end,
                 'miniatura', case when jsonb_typeof(x.a) = 'object' then x.a ->> 'thumbnail_url' end)
          from public.shopee_posvenda_devolucoes d
          cross join lateral jsonb_array_elements(case when jsonb_typeof(d.raw -> 'buyer_videos') = 'array' then d.raw -> 'buyer_videos' else '[]'::jsonb end)
                     with ordinality as x(a, n)
         where d.return_sn = p_ref
      ) t
     where i ->> 'url' is not null;

  elsif p_canal = 'shopee' and p_tipo = 'conversa' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'msg', m.message_id, 'de', case when m.de_vendedor then 'loja' else 'comprador' end, 'em', m.enviada_em,
             'arquivo', null, 'nome', case when m.tipo = 'video' then 'Vídeo' else 'Foto' end,
             'mime', null, 'tamanho', null,
             'tipo', case when m.tipo = 'video' then 'video' else 'imagem' end,
             'url', coalesce(m.conteudo ->> 'url', m.conteudo ->> 'video_url', m.conteudo ->> 'image_url'),
             'miniatura', coalesce(m.conteudo ->> 'thumb_url', m.conteudo ->> 'thumbnail_url', m.conteudo ->> 'url'))
           order by m.enviada_em, m.message_id), '[]'::jsonb)
      into v
      from public.shopee_posvenda_msgs m
     where m.conversation_id = p_ref
       and m.tipo in ('image', 'video')
       and coalesce(m.conteudo ->> 'url', m.conteudo ->> 'video_url', m.conteudo ->> 'image_url') is not null;

  else
    raise exception 'Canal/tipo desconhecido: % / %', p_canal, p_tipo using errcode = '22023';
  end if;

  return coalesce(v, '[]'::jsonb);
end $$;
revoke execute on function public.carbo_mkt_midias(text, text, text, bigint) from anon, public;
grant execute on function public.carbo_mkt_midias(text, text, text, bigint) to authenticated;

-- O `ml-posvenda` (acao "anexo") pergunta, COM o JWT de quem clicou, se o
-- arquivo pertence ao item — a função não baixa nome de arquivo digitado.
create or replace function public.carbo_ml_anexo_conferir(
  p_tipo text, p_ref text, p_seller bigint, p_arquivo text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public.carbo_atend_exige_app();
  select jsonb_build_object('platform_key', z.platform_key, 'seller_id', z.seller_id,
                            'nome', z.f ->> 'nome', 'mime', z.f ->> 'mime')
    into v
    from (
      select c.platform_key, c.seller_id, public.ml_anexo_campos(x.a) as f
        from public.ml_posvenda_claims c
        join public.ml_posvenda_claim_msgs m on m.claim_id = c.claim_id
        cross join lateral jsonb_array_elements(case when jsonb_typeof(m.anexos) = 'array' then m.anexos else '[]'::jsonb end) x(a)
       where p_tipo = 'reclamacao' and c.claim_id = p_ref::bigint and c.seller_id = p_seller
      union all
      select pk.platform_key, pk.seller_id, public.ml_anexo_campos(x.a)
        from public.ml_posvenda_packs pk
        join public.ml_posvenda_pack_msgs m on m.pack_id = pk.pack_id and m.seller_id = pk.seller_id
        cross join lateral jsonb_array_elements(case when jsonb_typeof(m.anexos) = 'array' then m.anexos else '[]'::jsonb end) x(a)
       where p_tipo = 'conversa' and pk.pack_id = p_ref and pk.seller_id = p_seller
    ) z
   where z.f ->> 'arquivo' = p_arquivo
     and z.platform_key = any (public.ml_posvenda_contas())
   limit 1;
  if v is null then
    raise exception 'Este arquivo não é desta reclamação/conversa.' using errcode = 'P0002';
  end if;
  return v;
end $$;
revoke execute on function public.carbo_ml_anexo_conferir(text, text, bigint, text) from anon, public;
grant execute on function public.carbo_ml_anexo_conferir(text, text, bigint, text) to authenticated;

notify pgrst, 'reload schema';
