-- ═══════════════════════════════════════════════════════════════════════════
-- Célula de atendimento: UMA regra para "quais números contam" (21/12/2026)
--
-- Decisão do dono do processo: só o CarboZé SAC conta nos números da célula.
-- Havia dois cadastros dizendo coisas diferentes:
--   carbo_atend_filas (tipo whatsapp)     só o SAC          → Painel da célula, metas, 1:1,
--                                                              resumo semanal, monitoria, carga
--   carbo_wa_numeros.atendimento          SAC, CarboVAPT,   → Ao vivo e alertas, Dimensionamento,
--                                         Grupo Carbo         Motivos, Tela da célula, Produção
-- e as telas não fechavam entre si.
--
-- Daqui em diante quem manda é a FILA: `carbo_wa_numeros.atendimento` passa a
-- ser DERIVADO — verdadeiro só para o número que tem fila de WhatsApp ATIVA —
-- e um gatilho em `carbo_atend_filas` o mantém assim. Número novo na célula
-- entra criando a fila (Admin → Atendimento → Equipe / INSERT), nunca marcando
-- a coluna à mão.
--
-- ⚠️ CarboVAPT e Grupo Carbo continuam como CAIXAS nas Conversas (isso é
--    `ativo`, não muda); deixam de entrar no Ao vivo, nos alertas do gestor, no
--    Dimensionamento, nos Motivos e na Tela da célula.
-- ⚠️ Sem nenhuma fila de WhatsApp ativa a sincronização NÃO faz nada: zerar a
--    coluna esvaziaria o Ao vivo inteiro, calado.
-- ⚠️ A série do "esperando" (20261288) tem fotos de antes desta troca com os
--    três números; dali em diante, só o SAC.
-- Nunca aborta: erro vira registro em `carbo_migracao_log`.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_atend_numeros_da_celula_sincronizar()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_filas int;
  v_antes text;
  v_depois text;
begin
  select count(*) into v_filas
    from public.carbo_atend_filas f
   where f.tipo = 'whatsapp' and f.ativa and f.numero_id is not null;
  if v_filas = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'nenhuma fila de WhatsApp ativa: nada mudou');
  end if;
  select string_agg(rotulo, ', ' order by ordem, rotulo) into v_antes
    from public.carbo_wa_numeros where atendimento;
  update public.carbo_wa_numeros n
     set atendimento = x.da_celula
    from (select nu.phone_number_id,
                 exists (select 1 from public.carbo_atend_filas f
                          where f.tipo = 'whatsapp' and f.ativa and f.numero_id = nu.phone_number_id) as da_celula
            from public.carbo_wa_numeros nu) x
   where x.phone_number_id = n.phone_number_id
     and n.atendimento is distinct from x.da_celula;
  select string_agg(rotulo, ', ' order by ordem, rotulo) into v_depois
    from public.carbo_wa_numeros where atendimento;
  return jsonb_build_object('ok', true, 'antes', v_antes, 'depois', v_depois);
end $$;
revoke execute on function public.carbo_atend_numeros_da_celula_sincronizar() from anon, public, authenticated;
grant execute on function public.carbo_atend_numeros_da_celula_sincronizar() to service_role;

-- O gatilho: mexeu nas filas, a coluna acompanha. Nunca derruba a gravação da fila.
create or replace function public.carbo_atend_filas_sinc_numeros()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.carbo_atend_numeros_da_celula_sincronizar();
  exception when others then
    raise warning 'números da célula não sincronizados: %', sqlerrm;
  end;
  return null;
end $$;
revoke execute on function public.carbo_atend_filas_sinc_numeros() from anon, public, authenticated;

do $t$
begin
  begin
    drop trigger if exists trg_atend_filas_sinc_numeros on public.carbo_atend_filas;
    create trigger trg_atend_filas_sinc_numeros
      after insert or delete or update of tipo, ativa, numero_id on public.carbo_atend_filas
      for each statement execute function public.carbo_atend_filas_sinc_numeros();
  exception when others then
    begin
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261289000000', 'trg_atend_filas_sinc_numeros', false, sqlerrm);
    exception when others then null;
    end;
  end;
end $t$;

-- A troca de hoje, com o antes e o depois no registro.
do $s$
declare v jsonb;
begin
  begin
    v := public.carbo_atend_numeros_da_celula_sincronizar();
    insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
    values ('20261289000000', 'carbo_wa_numeros.atendimento', coalesce((v ->> 'ok')::boolean, false),
            coalesce('antes: ' || (v ->> 'antes') || ' · depois: ' || (v ->> 'depois'), v ->> 'motivo'));
  exception when others then
    begin
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261289000000', 'carbo_wa_numeros.atendimento', false, sqlerrm);
    exception when others then null;
    end;
  end;
end $s$;

comment on column public.carbo_wa_numeros.atendimento is
  'DERIVADO (20261289): verdadeiro só para o número com fila de WhatsApp ATIVA em carbo_atend_filas; o gatilho trg_atend_filas_sinc_numeros mantém. Não marcar à mão: número novo na célula entra criando a fila.';
