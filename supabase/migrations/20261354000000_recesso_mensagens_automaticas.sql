-- ══════════════════════════════════════════════════════════════════════
-- Recesso: as duas mensagens automáticas avisam que o atendimento volta em
-- 04/01/2027 (pedido do dono do processo em 01/01/2027, que não tinha como
-- rodar os blocos de supabase/consultas/recesso_mensagens_automaticas.sql).
--
--   CarboZé (1255756280958635)      o aviso "fale com o SAC"  carbo_wa_redirecionamento
--   CarboZé SAC (1347087218483622)  a saudação de quem chega   carbo_wa_saudacao
--
-- Só DADO: troca o TEXTO das duas e agenda a volta dos textos de antes para a
-- meia-noite (Brasília) do dia 04/01 (`recesso-mensagens-voltar`, que se apaga
-- depois de rodar). Quem recebe, quando e quantas vezes continuam iguais.
--
-- Nunca aborta: o que não der para fazer fica em carbo_migracao_log.
-- ══════════════════════════════════════════════════════════════════════
do $recesso$
declare
  v_volta   constant date := date '2027-01-04';
  v_mig     constant text := '20261354000000';
  v_dia     text;
  v_semana  text;
  v_red_de  text;
  v_red     text;
  v_sau_de  text;
  v_sau     text;
  v_red_on  boolean;
  v_sau_on  boolean;
  v_ok      boolean := false;
  v_det     text;
begin
  begin
    if v_volta <= (now() at time zone 'America/Sao_Paulo')::date then
      v_det := 'o dia da volta já passou: nada foi trocado';
    elsif exists (select 1 from cron.job where jobname = 'recesso-mensagens-voltar') then
      v_det := 'já havia um recesso aplicado (agendamento recesso-mensagens-voltar): nada foi trocado';
    else
      select texto, ativo into v_red_de, v_red_on
        from public.carbo_wa_redirecionamento where numero_id = '1255756280958635';
      select texto, ativo into v_sau_de, v_sau_on
        from public.carbo_wa_saudacao where numero_id = '1347087218483622';

      if v_red_de is null or v_sau_de is null then
        v_det := format('faltou mensagem no cadastro (CarboZé: %s, SAC: %s): nada foi trocado',
                        v_red_de is not null, v_sau_de is not null);
      elsif v_red_de ilike '%recesso%' or v_sau_de ilike '%recesso%' then
        v_det := 'o texto já falava em recesso: nada foi trocado';
      else
        v_dia := to_char(v_volta, 'DD/MM');
        v_semana := (array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
                           'quinta-feira', 'sexta-feira', 'sábado'])[extract(dow from v_volta)::int + 1];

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

        -- A volta: só troca se o texto ainda é o do recesso (quem editou à mão
        -- fica como está). O texto de antes mora no comando do agendamento.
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

        v_ok := true;
        v_det := format('textos trocados, volta agendada para %s (aviso do CarboZé ligado: %s; saudação do SAC ligada: %s)',
                        v_dia, coalesce(v_red_on, false), coalesce(v_sau_on, false));
      end if;
    end if;
  exception when others then
    -- O bloco acima é desfeito inteiro: ou trocou as duas e agendou, ou nada.
    v_ok := false;
    v_det := 'erro, nada foi trocado: ' || sqlerrm;
  end;

  begin
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values (v_mig, 'mensagens automáticas do recesso', v_ok, v_det);
  exception when others then
    raise warning 'recesso (%): % (e o registro em carbo_migracao_log falhou: %)', v_mig, v_det, sqlerrm;
  end;
end $recesso$;
