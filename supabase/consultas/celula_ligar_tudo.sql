-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento: ligar TUDO o que nasceu desligado, no MESMO instante
-- (21/12/2026, pedido do dono do processo: ligar aos poucos deixaria as
-- métricas com marcos diferentes). Roda no SQL Editor, UM bloco por vez.
--
-- O que o BLOCO 2 liga, com o mesmo `now()`:
--   distribuição automática das filas ativas (o marco `distribuir_desde`)
--   alertas do gestor · pesquisa CSAT · motivo e desfecho · resumo semanal
--   aviso "fale com o SAC" no número dos disparos (Etapa 0)
-- Grava o MESMO que os interruptores das telas gravam
-- (`carbo_atend_fila_configurar`, `carbo_atend_alerta_config_definir`,
-- `carbo_atend_csat_config_definir`, `carbo_atend_tab_config_definir`,
-- `carbo_atend_resumo_config_definir`); no histórico das filas o `por` fica
-- nulo (não há usuário no SQL Editor).
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — CONFERIR ANTES (só lê).
-- ESPERADO: uma linha "atendente" por pessoa da equipe, com as filas em que
-- ela atende (fila fora da lista = o que chegar nela fica SEM DONO), o limite
-- e a escala; ao menos uma linha "recebe os alertas e o resumo" (sem nenhuma,
-- os avisos não chegam a ninguém); e o número da pesquisa CSAT.
select 'atendente' as o_que, p.full_name::text as quem,
       m.papel || case when m.pausado then ' · pausado' else '' end as papel,
       coalesce(m.capacidade::text, 'sem limite') as limite,
       coalesce((select string_agg(f.rotulo, ', ' order by f.ordem)
                   from public.carbo_atend_membro_filas mf
                   join public.carbo_atend_filas f on f.codigo = mf.fila
                  where mf.user_id = m.user_id), 'NENHUMA') as filas,
       coalesce((select case when e.dias is null then 'sem escala'
                             else 'dias ' || array_to_string(e.dias, ',') || ' · '
                                  || coalesce(to_char(e.hora_inicio, 'HH24:MI') || '–' || to_char(e.hora_fim, 'HH24:MI'), 'dia inteiro')
                        end
                   from public.carbo_atend_escala e
                  where e.user_id = m.user_id and e.vigente_desde <= current_date
                  order by e.vigente_desde desc limit 1), 'sem escala') as escala
  from public.carbo_atend_membros m
  join public.profiles p on p.id = m.user_id
 where m.ativo
union all
select 'recebe os alertas e o resumo', d.nome, null, null, null, null
  from public.carbo_atend_alerta_destinatarios() d
union all
select 'número da pesquisa CSAT', coalesce(n.rotulo, x.id), null, null, null, null
  from public.carbo_atend_csat_config c
  cross join lateral unnest(c.numeros) as x(id)
  left join public.carbo_wa_numeros n on n.phone_number_id = x.id;


-- BLOCO 2 — LIGAR TUDO. Tudo ou nada: sem atendente ativo, ou sem o cadastro
-- do aviso, ABORTA e nada muda. Para trocar o texto do aviso, edite só as
-- linhas do texto. ESPERADO: "Success. No rows returned".
do $$
declare
  v_agora timestamptz := now();
  f       record;
begin
  if not exists (select 1 from public.carbo_atend_membros where ativo and papel = 'atendente') then
    raise exception 'Nenhum atendente ativo na Equipe: nada foi ligado.';
  end if;

  -- distribuição das filas ativas: o marco é agora (o que já esperava não é distribuído)
  for f in select * from public.carbo_atend_filas where ativa and not distribuicao_ativa for update loop
    update public.carbo_atend_filas
       set distribuicao_ativa = true, distribuir_desde = v_agora, atualizado_em = v_agora
     where codigo = f.codigo;
    insert into public.carbo_atend_filas_hist (por, fila, antes, depois)
    values (null, f.codigo,
            jsonb_build_object('distribuicao_ativa', f.distribuicao_ativa, 'modo', f.modo,
                               'distribuir_desde', f.distribuir_desde),
            jsonb_build_object('distribuicao_ativa', true, 'modo', f.modo,
                               'distribuir_desde', v_agora));
  end loop;

  -- alertas do gestor
  update public.carbo_atend_alerta_config
     set ativo_desde = case when not ativo then v_agora else ativo_desde end,
         ativo = true, atualizado_em = v_agora
   where id;

  -- pesquisa CSAT
  update public.carbo_atend_csat_config set ativo = true, atualizado_em = v_agora where id;

  -- motivo e desfecho ao resolver
  update public.carbo_atend_tab_config set ativo = true, atualizado_em = v_agora where id;

  -- resumo semanal ao gestor
  update public.carbo_atend_resumo_config
     set ativo_desde = case when not ativo then v_agora else ativo_desde end,
         ativo = true, atualizado_em = v_agora
   where id;

  -- aviso "fale com o SAC" no número dos disparos
  update public.carbo_wa_redirecionamento
     set ativo = true,
         texto = 'Oi{nome}! Este número é só para os avisos automáticos dos seus pedidos 📦' || E'\n\n'
              || 'Precisa de ajuda ou tem alguma dúvida? Chama o nosso SAC, que lá uma pessoa do time te atende:' || E'\n'
              || '{link}',
         atualizado_em = v_agora
   where numero_id = '1255756280958635';
  if not found then
    raise exception 'Cadastro do aviso do SAC não encontrado: nada foi ligado.';
  end if;
end $$;


-- BLOCO 3 — CONFERIR DEPOIS (só lê). ESPERADO: tudo `true`, e as quatro filas
-- e o aviso com o MESMO horário em `desde`.
select 'Aviso "fale com o SAC" (número dos disparos)' as interruptor, ativo::text as ligado, atualizado_em::text as desde
  from public.carbo_wa_redirecionamento
union all select 'Saudação de quem chega no SAC', ativo::text, atualizado_em::text
  from public.carbo_wa_saudacao
union all select 'Distribuição automática · fila ' || rotulo, distribuicao_ativa::text, distribuir_desde::text
  from public.carbo_atend_filas where ativa
union all select 'Alertas do gestor (Ao vivo)', ativo::text, ativo_desde::text
  from public.carbo_atend_alerta_config
union all select 'Pesquisa CSAT', ativo::text, atualizado_em::text
  from public.carbo_atend_csat_config
union all select 'Motivo e desfecho ao resolver', ativo::text || case when obrigatoria then ' (obrigatório)' else '' end, atualizado_em::text
  from public.carbo_atend_tab_config
union all select 'Resumo semanal ao gestor', ativo::text, ativo_desde::text
  from public.carbo_atend_resumo_config
union all select 'Sorteio semanal da monitoria', sorteio_automatico::text, atualizado_em::text
  from public.carbo_atend_monit_config
union all select 'Responder pelo sistema · Mercado Livre', responder_ativo::text, atualizado_em::text
  from public.ml_posvenda_config
union all select 'Responder pelo sistema · Shopee', responder_ativo::text, atualizado_em::text
  from public.shopee_posvenda_config
union all select 'Atendentes ativos na Equipe', count(*)::text, null
  from public.carbo_atend_membros where ativo;


-- BLOCO 4 — o aviso do SAC está saindo? `erro` preenchido = a Meta recusou
-- (o texto diz por quê).
select e.decidido_em at time zone 'America/Sao_Paulo' as quando, e.wa_id,
       e.wamid_resposta is not null as enviado, e.erro
  from public.carbo_wa_redirecionamento_envios e
 order by e.decidido_em desc
 limit 50;


-- DESLIGAR TUDO (se precisar). O marco da distribuição fica gravado; ligar de
-- novo marca um novo.
-- update public.carbo_wa_redirecionamento set ativo = false where numero_id = '1255756280958635';
-- update public.carbo_atend_filas set distribuicao_ativa = false, atualizado_em = now() where distribuicao_ativa;
-- update public.carbo_atend_alerta_config set ativo = false where id;
-- update public.carbo_atend_csat_config set ativo = false where id;
-- update public.carbo_atend_tab_config set ativo = false where id;
-- update public.carbo_atend_resumo_config set ativo = false where id;
