-- ══════════════════════════════════════════════════════════════════════
-- Recesso: as duas mensagens automáticas avisam quando o atendimento volta
--
--   CarboZé (1255756280958635)      o aviso "fale com o SAC"  carbo_wa_redirecionamento
--   CarboZé SAC (1347087218483622)  a saudação de quem chega   carbo_wa_saudacao
--
-- Roda no SQL Editor, UM bloco por vez. Só troca TEXTO: quem recebe, quando e
-- quantas vezes continuam iguais. No dia da volta os textos de antes voltam
-- sozinhos (agendamento `recesso-mensagens-voltar`, que se apaga depois).
-- ══════════════════════════════════════════════════════════════════════


-- BLOCO 1 — os textos de AGORA (guarde o resultado: é o que volta depois).
select 'CarboZé (aviso do SAC)' as mensagem, ativo, texto,
       to_char(atualizado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as alterada_em
  from public.carbo_wa_redirecionamento where numero_id = '1255756280958635'
union all
select 'SAC (saudação)', ativo, texto,
       to_char(atualizado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')
  from public.carbo_wa_saudacao where numero_id = '1347087218483622';


-- BLOCO 2 — TROCAR. ⚠️ EDITE `v_volta` (o dia em que o atendimento volta).
-- Do jeito que está, RECUSA rodar.
do $recesso$
declare
  v_volta   date := null;                 -- ex.: date '2027-01-04'
  v_dia     text;
  v_semana  text;
  v_red_de  text;
  v_red     text;
  v_sau_de  text;
  v_sau     text;
  j         bigint;
begin
  if v_volta is null then
    raise exception 'Preencha v_volta com o dia em que o atendimento volta.';
  end if;
  if v_volta <= (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'O dia da volta (%) tem de ser depois de hoje.', v_volta;
  end if;
  if exists (select 1 from cron.job where jobname = 'recesso-mensagens-voltar') then
    raise exception 'Já há um recesso aplicado (agendamento recesso-mensagens-voltar). Rode o BLOCO 4 antes de aplicar outro.';
  end if;

  v_dia := to_char(v_volta, 'DD/MM');
  v_semana := (array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
                     'quinta-feira', 'sexta-feira', 'sábado'])[extract(dow from v_volta)::int + 1];

  select texto into v_red_de from public.carbo_wa_redirecionamento where numero_id = '1255756280958635';
  select texto into v_sau_de from public.carbo_wa_saudacao where numero_id = '1347087218483622';
  if v_red_de is null or v_sau_de is null then
    raise exception 'Não achei as duas mensagens no cadastro (CarboZé: %, SAC: %).',
      v_red_de is not null, v_sau_de is not null;
  end if;

  -- CarboZé: o texto de hoje, mais uma frase no fim.
  v_red := v_red_de || E'\n\n'
        || 'Nosso atendimento está em recesso e volta na ' || v_semana || ', ' || v_dia
        || '. Pode deixar a sua mensagem lá no SAC que respondemos na volta, por ordem de chegada.';

  -- SAC: a saudação inteira.
  v_sau := 'Oi! Que bom ter você por aqui 💚' || E'\n\n'
        || 'Recebemos a sua mensagem e ela já está na nossa fila de atendimento.' || E'\n\n'
        || 'Estamos em recesso e voltamos a atender na ' || v_semana || ', ' || v_dia
        || '. Assim que voltarmos, um dos nossos consultores fala com você por aqui mesmo, por ordem de chegada.';

  update public.carbo_wa_redirecionamento set texto = v_red, atualizado_em = now()
   where numero_id = '1255756280958635';
  update public.carbo_wa_saudacao set texto = v_sau, atualizado_em = now()
   where numero_id = '1347087218483622';

  -- A volta: à meia-noite (Brasília) do dia da volta, os textos de antes. Só
  -- troca se o texto ainda é o do recesso (quem editou à mão fica como está).
  perform cron.schedule(
    'recesso-mensagens-voltar',
    format('0 3 %s %s *', extract(day from v_volta)::int, extract(month from v_volta)::int),
    format(
      'update public.carbo_wa_redirecionamento set texto = %L, atualizado_em = now() where numero_id = %L and texto = %L; '
      || 'update public.carbo_wa_saudacao set texto = %L, atualizado_em = now() where numero_id = %L and texto = %L; '
      || 'select cron.unschedule(%L);',
      v_red_de, '1255756280958635', v_red,
      v_sau_de, '1347087218483622', v_sau,
      'recesso-mensagens-voltar'));
end $recesso$;

-- O que ficou (ESPERADO: as duas com a data da volta, e o agendamento criado).
select 'CarboZé (aviso do SAC)' as mensagem, ativo, texto,
       (select schedule from cron.job where jobname = 'recesso-mensagens-voltar') as volta_agendada
  from public.carbo_wa_redirecionamento where numero_id = '1255756280958635'
union all
select 'SAC (saudação)', ativo, texto,
       (select schedule from cron.job where jobname = 'recesso-mensagens-voltar')
  from public.carbo_wa_saudacao where numero_id = '1347087218483622';


-- BLOCO 3 — acompanhar: quantas saíram desde ontem, em cada número.
select 'CarboZé (aviso do SAC)' as mensagem, count(*) filter (where wamid_resposta is not null) as enviadas,
       count(*) filter (where erro is not null) as com_erro
  from public.carbo_wa_redirecionamento_envios where decidido_em > now() - interval '1 day'
union all
select 'SAC (saudação)', count(*) filter (where wamid_resposta is not null),
       count(*) filter (where erro is not null)
  from public.carbo_wa_saudacao_envios where decidido_em > now() - interval '1 day';


-- BLOCO 4 — VOLTAR AGORA (antes do dia marcado): roda o que o agendamento
-- rodaria. ESPERADO: "Success"; confira com o BLOCO 1.
do $voltar$
declare v_cmd text;
begin
  select command into v_cmd from cron.job where jobname = 'recesso-mensagens-voltar';
  if v_cmd is null then raise exception 'Não há recesso aplicado.'; end if;
  execute v_cmd;
end $voltar$;
