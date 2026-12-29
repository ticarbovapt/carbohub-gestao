-- Pós-venda: fotos, vídeos e arquivos da CONVERSA anexados ao caso
-- (etapa 6 do documento do pós-venda, 29/12/2026).
--
-- O anexo é uma REFERÊNCIA à mensagem da conversa (wamid + id da mídia): o arquivo
-- continua no cofre das conversas e é entregue pelo mesmo caminho do balão. Nada é
-- copiado, e tirar o anexo do caso não apaga nada da conversa.
--
--   carbo_posvenda_caso_anexos            a tabela (só as funções escrevem)
--   carbo_posvenda_caso_anexar(caso, wamids[])    junta mensagens com arquivo ao caso
--   carbo_posvenda_caso_anexo_remover(id)         tira do caso
--   carbo_posvenda_caso_anexos_lista(caso)        o que a tela mostra (jsonb)

create table if not exists public.carbo_posvenda_caso_anexos (
  id               uuid primary key default gen_random_uuid(),
  caso_id          uuid not null references public.carbo_posvenda_casos (id) on delete cascade,
  wamid            text not null,
  numero_id        text,
  wa_id            text,
  midia_id         text not null,
  mime             text,
  tipo             text,
  nome             text,
  direcao          text,
  ocorrido_em      timestamptz,
  anexado_por      uuid,
  anexado_por_nome text,
  anexado_em       timestamptz not null default now(),
  removido_em      timestamptz,
  removido_por     uuid,
  unique (caso_id, wamid)
);

create index if not exists carbo_posvenda_caso_anexos_caso
  on public.carbo_posvenda_caso_anexos (caso_id) where removido_em is null;

comment on table public.carbo_posvenda_caso_anexos is
  'Arquivos da conversa do WhatsApp anexados a um caso de pós-venda. Guarda a referência (wamid, midia_id); o arquivo fica no cofre das conversas.';

alter table public.carbo_posvenda_caso_anexos enable row level security;
revoke all on public.carbo_posvenda_caso_anexos from anon, public, authenticated;
grant all on public.carbo_posvenda_caso_anexos to service_role;

create or replace function public.carbo_posvenda_caso_anexar(p_caso uuid, p_wamids text[])
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  c         public.carbo_posvenda_casos;
  v_nome    text;
  v_pedidos integer := coalesce(array_length(p_wamids, 1), 0);
  v_novos   integer := 0;
  v_ja      integer := 0;
  v_achados integer := 0;
begin
  if auth.uid() is null or not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  if v_pedidos = 0 then
    raise exception 'Escolha ao menos um arquivo.' using errcode = '22023';
  end if;
  if v_pedidos > 30 then
    raise exception 'No máximo 30 arquivos por vez.' using errcode = '22023';
  end if;
  select * into c from public.carbo_posvenda_casos where id = p_caso;
  if not found then
    raise exception 'Caso não encontrado' using errcode = 'P0002';
  end if;

  select coalesce(nullif(trim(full_name), ''), 'Alguém') into v_nome
    from public.profiles where id = auth.uid();

  select count(*) into v_achados
    from public.carbo_wa_mensagens m
   where m.wamid = any (p_wamids) and m.midia_id is not null;

  select count(*) into v_ja
    from public.carbo_posvenda_caso_anexos a
   where a.caso_id = c.id and a.wamid = any (p_wamids) and a.removido_em is null;

  with entra as (
    insert into public.carbo_posvenda_caso_anexos as a
      (caso_id, wamid, numero_id, wa_id, midia_id, mime, tipo, nome, direcao, ocorrido_em,
       anexado_por, anexado_por_nome)
    select c.id, m.wamid, m.numero_id, m.wa_id, m.midia_id, m.midia_mime, m.tipo,
           nullif(left(coalesce(m.texto, ''), 200), ''), m.direcao, m.ocorrido_em,
           auth.uid(), coalesce(v_nome, 'Alguém')
      from public.carbo_wa_mensagens m
     where m.wamid = any (p_wamids) and m.midia_id is not null
    on conflict (caso_id, wamid) do update
       set removido_em = null, removido_por = null,
           anexado_por = excluded.anexado_por, anexado_por_nome = excluded.anexado_por_nome,
           anexado_em = now()
     where a.removido_em is not null
    returning 1)
  select count(*) into v_novos from entra;

  if v_novos > 0 then
    insert into public.carbo_posvenda_caso_hist (caso_id, acao, tipo, passo, nota, por)
    values (c.id, 'nota', c.tipo, c.passo,
            case when v_novos = 1 then 'Anexou 1 arquivo da conversa.'
                 else format('Anexou %s arquivos da conversa.', v_novos) end,
            auth.uid());
    update public.carbo_posvenda_casos
       set atualizado_por = auth.uid(), atualizado_em = now() where id = c.id;
  end if;

  return jsonb_build_object('anexados', v_novos, 'ja_estavam', v_ja,
                            'sem_arquivo', v_pedidos - v_achados);
end;
$$;

create or replace function public.carbo_posvenda_caso_anexo_remover(p_id uuid)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  if auth.uid() is null or not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  update public.carbo_posvenda_caso_anexos
     set removido_em = now(), removido_por = auth.uid()
   where id = p_id and removido_em is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

create or replace function public.carbo_posvenda_caso_anexos_lista(p_caso uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not coalesce((select public.carbo_e_time_interno()), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id, 'wamid', a.wamid, 'midia_id', a.midia_id, 'mime', a.mime,
             'tipo', a.tipo, 'nome', a.nome, 'direcao', a.direcao,
             'ocorrido_em', a.ocorrido_em, 'numero_id', a.numero_id, 'wa_id', a.wa_id,
             'anexado_por_nome', a.anexado_por_nome, 'anexado_em', a.anexado_em)
           order by a.ocorrido_em nulls last, a.anexado_em)
      from public.carbo_posvenda_caso_anexos a
     where a.caso_id = p_caso and a.removido_em is null), '[]'::jsonb);
end;
$$;

revoke all on function public.carbo_posvenda_caso_anexar(uuid, text[])     from anon, public;
revoke all on function public.carbo_posvenda_caso_anexo_remover(uuid)      from anon, public;
revoke all on function public.carbo_posvenda_caso_anexos_lista(uuid)       from anon, public;
grant execute on function public.carbo_posvenda_caso_anexar(uuid, text[])  to authenticated, service_role;
grant execute on function public.carbo_posvenda_caso_anexo_remover(uuid)   to authenticated, service_role;
grant execute on function public.carbo_posvenda_caso_anexos_lista(uuid)    to authenticated, service_role;
