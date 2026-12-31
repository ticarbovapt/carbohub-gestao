-- ══════════════════════════════════════════════════════════════════════
-- Disparo de um modelo aprovado para uma LISTA dada à mão (31/12/2026)
--
-- Para poucos destinatários escolhidos pelo time (selecionados de um sorteio,
-- aviso a um grupo). Sai pelo robô dos Disparos (`whatsapp-disparo`), com as
-- travas dele, e aparece em Admin › Disparos e nas Conversas do número.
-- Roda no SQL Editor, UM bloco por vez.
--
-- ⚠️ O modelo só sai por número da MESMA conta em que foi aprovado.
-- ⚠️ Os telefones e nomes NÃO ficam neste arquivo: preencha só no SQL Editor.
-- ══════════════════════════════════════════════════════════════════════


-- BLOCO 1 — reler da Meta os modelos das contas. Devolve o `request_id`;
-- espere uns 10 s antes do bloco 2.
select net.http_post(
         url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/whatsapp-meta?modelos=1',
         body := '{}'::jsonb,
         headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', s.segredo),
         timeout_milliseconds := 60000) as request_id
  from (select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] as segredo
          from cron.job where jobname = 'bling2-sync-incremental' limit 1) s
 where s.segredo is not null;


-- BLOCO 2 — por quais números o modelo pode sair. ⚠️ TROQUE o nome do modelo.
-- ESPERADO: `pode_sair` = PODE no número escolhido, `status` = APPROVED,
-- `tem_a_imagem` = true quando o cabeçalho é imagem, `comercial` = liberado.
select n.rotulo as numero, n.phone_number_id, m.status,
       coalesce(public.carbo_wa_modelo_cabe(n.phone_number_id, m.nome), 'PODE') as pode_sair,
       (select string_agg(distinct x[1], ', ')
          from regexp_matches(m.texto, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') x) as variaveis,
       (select string_agg((c ->> 'type') || coalesce(':' || (c ->> 'format'), ''), ' · ')
          from jsonb_array_elements(coalesce(m.componentes, '[]'::jsonb)) c) as partes,
       exists (select 1 from jsonb_array_elements(coalesce(m.componentes, '[]'::jsonb)) c
                where upper(c ->> 'type') = 'HEADER'
                  and (c -> 'example' -> 'header_handle' ->> 0) like 'https://%') as tem_a_imagem,
       case when n.comercial_pausado then 'pausado à mão'
            else 'nota ' || coalesce(n.qualidade, 'não lida') end as comercial
  from public.carbo_wa_modelos_meta m
  join public.carbo_wa_numeros n on n.waba_id = m.waba_id and n.ativo
 where m.nome = 'NOME_DO_MODELO'
 order by n.ordem;


-- BLOCO 3 — criar o disparo, ainda SEM enviar. ⚠️ EDITE as quatro primeiras
-- variáveis e a lista. Do jeito que está, RECUSA rodar.
do $lista$
declare
  v_numero text := null;      -- o phone_number_id do BLOCO 2
  v_modelo text := null;      -- o nome do modelo
  v_nome   text := null;      -- o nome do disparo (aparece em Admin › Disparos)
  v_total  int  := null;      -- quantas pessoas a lista tem
  v_mod    record;
  v_fora   text;
  v_vars   text[];
  v_id     uuid;
  v_n      int;
begin
  if v_numero is null or v_modelo is null or v_nome is null or v_total is null then
    raise exception 'Preencha v_numero, v_modelo, v_nome e v_total antes de rodar.';
  end if;
  if exists (select 1 from public.carbo_campanhas c where c.nome = v_nome and c.status <> 'cancelado') then
    raise exception 'Já existe o disparo "%". Não criei outro, para ninguém receber duas vezes.', v_nome;
  end if;
  if not exists (select 1 from public.carbo_wa_numeros n where n.phone_number_id = v_numero and n.ativo) then
    raise exception 'O número % não está ativo no cadastro.', v_numero;
  end if;
  select m.* into v_mod
    from public.carbo_wa_modelos_meta m
    join public.carbo_wa_numeros n on n.phone_number_id = v_numero and n.waba_id = m.waba_id
   where m.nome = v_modelo and m.status = 'APPROVED' and nullif(btrim(m.texto), '') is not null
   order by (m.idioma = 'pt_BR') desc
   limit 1;
  if not found then
    raise exception 'O modelo % não está aprovado na conta do número %.', v_modelo, v_numero;
  end if;
  v_fora := public.carbo_wa_modelo_cabe(v_numero, v_modelo);
  if v_fora is not null then raise exception 'O modelo não pode sair por este número: %', v_fora; end if;

  select array_agg(distinct x[1]) into v_vars
    from regexp_matches(v_mod.texto, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') x;
  if coalesce(array_length(v_vars, 1), 0) > 1 then
    raise exception 'O modelo tem mais de uma variável (%). Este bloco só preenche o primeiro nome.', array_to_string(v_vars, ', ');
  end if;

  insert into public.carbo_campanhas
    (nome, numero_id, modelo_nome, modelo_idioma, modelo_texto, variaveis, publico, publico_params,
     por_minuto, hora_inicio, hora_fim, total, criado_por_nome)
  values
    (v_nome, v_numero, v_modelo, v_mod.idioma, v_mod.texto,
     case when v_vars is null then '[]'::jsonb
          else jsonb_build_array(jsonb_build_object('nome', v_vars[1], 'de', 'primeiro_nome')) end,
     'lista', '{}'::jsonb, 60, 7, 21, 0, 'SQL Editor')
  returning id into v_id;

  -- ⚠️ A LISTA: (ordem, nome, telefone com DDD, só dígitos).
  insert into public.carbo_campanha_destinatarios (disparo_id, chave, telefone, nome, origem, ordem)
  select v_id, public.carbo_fone_chave(l.fone), '55' || l.fone, l.nome, 'lista', l.ordem
    from (values
      (1, null::text, null::text)      -- ex.: (1, 'Maria Silva', '84999990000')
    ) l(ordem, nome, fone)
   where l.fone is not null;
  get diagnostics v_n = row_count;
  if v_n <> v_total then raise exception 'Entraram % pessoas, e a lista tem %.', v_n, v_total; end if;
  update public.carbo_campanhas set total = v_n where id = v_id;
end $lista$;


-- BLOCO 4 — ENVIAR. ⚠️ TROQUE o nome do disparo. Sai em até 1 minuto.
update public.carbo_campanhas
   set status = 'enviando', iniciado_em = now(), pausa_motivo = null, espera_motivo = null, atualizado_em = now()
 where nome = 'NOME_DO_DISPARO' and status = 'rascunho' and total > 0
returning nome, status, total, to_char(iniciado_em at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as iniciado;


-- BLOCO 5 — quem recebeu. ⚠️ TROQUE o nome do disparo.
-- `situacao`: enviado → entregue → lido. `falhou`/`pulado` = a pessoa NÃO
-- recebeu (o motivo está ao lado). `disparo_parado_por` preenchido = parou.
select d.ordem, d.nome, d.telefone,
       case when d.status = 'enviado' then coalesce(m.status, 'enviado') else d.status end as situacao,
       to_char(coalesce(m.lido_em, m.entregue_em, d.enviado_em) at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as hora,
       coalesce(d.motivo, m.erro_detalhe) as motivo, coalesce(d.erro_codigo, m.erro_codigo) as codigo,
       c.status as disparo, coalesce(c.pausa_motivo, c.espera_motivo) as disparo_parado_por
  from public.carbo_campanhas c
  join public.carbo_campanha_destinatarios d on d.disparo_id = c.id
  left join public.carbo_wa_mensagens m on m.wamid = d.wamid
 where c.nome = 'NOME_DO_DISPARO' and c.status <> 'cancelado'
 order by d.ordem;
