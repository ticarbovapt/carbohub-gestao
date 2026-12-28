-- Ops → Suprimentos → ML Full vazio ("nunca sincronizado"): o que houve.
-- Só leitura. Rode UM bloco por vez (o SQL Editor mostra só o resultado do último comando).

-- ── BLOCO 1 ── a cópia e a conta do Full, lado a lado (sem token nenhum)
--   linhas_na_copia = 0 com a conta `active` ⇒ a cópia foi apagada por leitura que falhou
--   (corrigido em 28/12/2026: leitura pela metade não apaga mais).
--   `ultimo_erro` é o motivo que o robô deixou; vale se for mais novo que `renovado_em`.
select (select count(*) from public.ml_estoque_full)                                   as linhas_na_copia,
       to_char((select max(sincronizado_em) from public.ml_estoque_full)
               at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')                      as ultima_copia,
       a.status                                                                         as conta,
       a.last_error                                                                     as ultimo_erro,
       to_char(a.updated_at      at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')    as conta_mexida_em,
       to_char(a.last_refresh_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')    as renovado_em,
       to_char(a.expires_at      at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')    as token_vale_ate,
       to_char(now()             at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')    as agora
  from (select 1) x
  left join public.ml_accounts a on a.platform_key = 'mercadolivre_full';

-- ── BLOCO 2 ── o que o robô respondeu nas últimas rodadas
--   `completa: true` com `linhas` > 0 = leu tudo e gravou.
--   `completa: false` traz `amostra`: o que o Mercado Livre respondeu.
--   `erro: items/search …` = nem a lista de anúncios veio.
--   `nenhuma conta mercadolivre_full ativa` = a conta precisa ser reconectada.
select to_char(r.created at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando,
       r.status_code, r.timed_out, left(coalesce(r.error_msg, ''), 80) as erro_de_rede,
       left(r.content, 500) as resposta
  from net._http_response r
 where r.content like '%mercadolivre_full%'
   and (r.content like '%anuncios%' or r.content like '%items/search%'
        or r.content like '%nenhuma conta mercadolivre_full%' or r.content like '%ml-estoque-full%')
 order by r.created desc
 limit 12;

-- ── BLOCO 3 ── o agendamento existe e está ligado?
select jobname, schedule, active from cron.job where jobname like 'ml-estoque-full%';

-- ── BLOCO 4 ── adiantar a rodada do robô (não espera o próximo quarto de hora)
--   Roda AGORA o mesmo comando do agendamento, copiado do próprio agendamento
--   (o segredo não é digitado nem aparece). Volta "Success. No rows returned".
--   Espere 1 minuto e rode o BLOCO 2 para ver a resposta.
do $$
declare v_comando text;
begin
  select command into v_comando from cron.job where jobname = 'ml-estoque-full-15min';
  if v_comando is null then
    raise exception 'Agendamento ml-estoque-full-15min não encontrado.';
  end if;
  execute v_comando;
end $$;
