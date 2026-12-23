-- ═════════════════════════════════════════════════════════════════════════════
-- Assistente do site — o freio de volume passa a ser de ABUSO, não de uso
-- (23/12/2026)
--
-- A campanha de anúncios do CarboVapt começa hoje. A 20261311 freava em 150
-- eventos por 10 minutos e 30 conversas novas por hora POR ORIGEM, e a origem é
-- o resumo do endereço de quem chamou. Dois jeitos de isso descartar lead de
-- verdade, calado (o chat segue funcionando, o evento volta 429 e ninguém vê):
--
--   · operadora de celular põe muita gente atrás do MESMO endereço;
--   · se a borda não entregar o endereço, TODO MUNDO cai na mesma origem
--     ("desconhecido") — e 30 conversas por hora viram o teto do site inteiro.
--
-- Agora: 3.000 eventos em 10 minutos e 600 conversas novas por hora por origem.
-- Uma conversa inteira tem uns 6 eventos, então mesmo num balde só passam 300
-- conversas a cada 10 minutos. O limite por conversa (80 eventos) não muda: é
-- ele que segura quem tenta encher UMA conversa.
--
-- A função é a mesma da 20261311, inteira, só com os dois números trocados.
-- A edge function passa a preferir `cf-connecting-ip` (`_shared/vaptChat.ts`).
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_vapt_chat_registrar(
  p_conversa uuid,
  p_tipo     text,
  p_dados    jsonb,
  p_retrato  jsonb,
  p_teste    boolean,
  p_quando   timestamptz,
  p_pagina   text,
  p_origem   text
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r         jsonb := coalesce(p_retrato, '{}'::jsonb);
  v_existe  boolean := false;
  v_n       integer;
  v_tipo    text := coalesce(nullif(r ->> 'tipo_conversa', ''), 'outro');
  v_etapa   text := coalesce(nullif(r ->> 'etapa', ''), 'inicio');
  v_ordem   smallint := coalesce((r ->> 'ordem')::smallint, 0);
  v_tel     text := nullif(r ->> 'telefone', '');
begin
  if p_conversa is null or coalesce(p_tipo, '') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'invalido');
  end if;

  -- A linha fica presa até o fim: dois eventos da mesma conversa não se atropelam.
  select true, c.eventos into v_existe, v_n
  from public.carbo_vapt_chat_conversas c
  where c.id = p_conversa
  for update;
  v_existe := coalesce(v_existe, false);

  if v_existe and v_n >= 80 then
    return jsonb_build_object('ok', false, 'motivo', 'limite_da_conversa');
  end if;

  if p_origem is not null then
    select count(*) into v_n
    from public.carbo_vapt_chat_eventos e
    where e.origem = p_origem and e.recebido_em > now() - interval '10 minutes';
    if v_n >= 3000 then
      return jsonb_build_object('ok', false, 'motivo', 'limite_da_origem');
    end if;

    if not v_existe then
      select count(*) into v_n
      from public.carbo_vapt_chat_conversas c
      where c.origem = p_origem and c.criado_em > now() - interval '1 hour';
      if v_n >= 600 then
        return jsonb_build_object('ok', false, 'motivo', 'limite_de_conversas');
      end if;
    end if;
  end if;

  insert into public.carbo_vapt_chat_conversas as c
    (id, tipo, etapa, etapa_ordem, nome, telefone, chave, email, centro, cidade, valor,
     forma_pagamento, duvida, abriu_whatsapp, teste, dados, pagina, origem, eventos)
  values
    (p_conversa, v_tipo, v_etapa, v_ordem,
     nullif(r ->> 'nome', ''), v_tel, public.carbo_fone_chave(v_tel),
     nullif(r ->> 'email', ''), nullif(r ->> 'centro', ''), nullif(r ->> 'cidade', ''),
     (r ->> 'valor')::numeric, nullif(r ->> 'forma_pagamento', ''), nullif(r ->> 'duvida', ''),
     coalesce((r ->> 'abriu_whatsapp')::boolean, false), coalesce(p_teste, false),
     coalesce(r -> 'dados', '{}'::jsonb), p_pagina, p_origem, 1)
  on conflict (id) do update set
    tipo            = case when excluded.tipo <> 'outro' then excluded.tipo else c.tipo end,
    etapa           = case when excluded.etapa_ordem > c.etapa_ordem then excluded.etapa else c.etapa end,
    etapa_ordem     = greatest(c.etapa_ordem, excluded.etapa_ordem),
    nome            = coalesce(excluded.nome, c.nome),
    telefone        = coalesce(excluded.telefone, c.telefone),
    chave           = coalesce(excluded.chave, c.chave),
    email           = coalesce(excluded.email, c.email),
    centro          = coalesce(excluded.centro, c.centro),
    cidade          = coalesce(excluded.cidade, c.cidade),
    valor           = coalesce(excluded.valor, c.valor),
    forma_pagamento = coalesce(excluded.forma_pagamento, c.forma_pagamento),
    duvida          = coalesce(excluded.duvida, c.duvida),
    abriu_whatsapp  = c.abriu_whatsapp or excluded.abriu_whatsapp,
    teste           = c.teste or excluded.teste,
    dados           = c.dados || excluded.dados,
    pagina          = coalesce(c.pagina, excluded.pagina),
    eventos         = c.eventos + 1,
    atualizado_em   = now();

  insert into public.carbo_vapt_chat_eventos (conversa_id, tipo, dados, teste, quando, origem)
  values (p_conversa, p_tipo, coalesce(p_dados, '{}'::jsonb), coalesce(p_teste, false), p_quando, p_origem);

  return jsonb_build_object('ok', true);
end $$;

-- Função nova nasce aberta a anon — fecha aqui. Só o servidor grava.
revoke all on function public.carbo_vapt_chat_registrar(uuid, text, jsonb, jsonb, boolean, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.carbo_vapt_chat_registrar(uuid, text, jsonb, jsonb, boolean, timestamptz, text, text)
  to service_role;

notify pgrst, 'reload schema';
