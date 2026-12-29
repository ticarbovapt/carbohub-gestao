-- ═══════════════════════════════════════════════════════════════════════════
-- Pós-venda: a fila "Para tratar" depois da 20261319 (28/12/2026)
-- Só leitura, menos o BLOCO 7 (dispara UMA consulta de diagnóstico) e o
-- BLOCO 8 (cadastro). Rode um bloco por vez: o SQL Editor mostra só o
-- resultado da última consulta.
--
-- ⚠️ `carbo_posvenda` recusa sem usuário. Os blocos 3, 4 e 5 emprestam, só
-- dentro da própria consulta, a identidade de alguém que tem o app
-- Atendimento — nada fica gravado.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? Esperado: três linhas com ok = true
--   carbo_rastreio_fila · carbo_posvenda · cron rastreio-transportadora-5min
-- `carbo_posvenda` com ok = false: o texto vivo não era o esperado e a régua
-- antiga continua; mande a linha de `detalhe`.
select alvo, ok, detalhe, feito_em
  from public.carbo_migracao_log
 where migracao = '20261319000000'
 order by feito_em;

-- BLOCO 2 — o robô da transportadora está rodando? (uma linha por rodada)
-- Esperado: status 200 e `consultados` > 0 enquanto houver fila;
-- `parou_por` = "tempo" é normal nas primeiras horas.
select r.created, r.status_code,
       (r.content::jsonb ->> 'consultados')::int as consultados,
       (r.content::jsonb ->> 'com_eventos')::int as com_eventos,
       (r.content::jsonb ->> 'sem_eventos')::int as sem_eventos,
       (r.content::jsonb ->> 'desconhecidos')::int as desconhecidos,
       (r.content::jsonb ->> 'tipo_desconhecido')::int as tipo_desconhecido,
       (r.content::jsonb ->> 'erros')::int as erros,
       r.content::jsonb ->> 'parou_por' as parou_por,
       r.content::jsonb ->> 'amostra_de_erro' as amostra_de_erro,
       r.content::jsonb -> 'fila_aberta' as fila_aberta
  from net._http_response r
 where r.content like '%"marca": "rastreio-transportadora"%'
 order by r.created desc
 limit 12;

-- BLOCO 2b — o bloco 2 veio vazio? Aqui aparece o porquê: o agendamento, as
-- execuções dos últimos 40 minutos e o que o robô respondeu (erro inclusive).
--   só "agendamento"            ainda não deu o minuto (roda em :04, :09, :14…)
--   "agendamento" = NÃO EXISTE  o cron não foi criado (o bloco 1 diz por quê)
--   execução sem resposta       a rodada ainda está em curso (leva até ~100 s)
with j as (
  select jobid, schedule, active from cron.job where jobname = 'rastreio-transportadora-5min'
)
select 1 as ordem, 'agendamento' as o_que,
       coalesce((select schedule || ' · ativo = ' || active from j), 'NÃO EXISTE') as detalhe,
       null::timestamptz as quando
union all
select 2, 'execução do cron', d.status || ' · ' || left(coalesce(d.return_message, ''), 80), d.start_time
  from cron.job_run_details d
 where d.jobid = (select jobid from j) and d.start_time > now() - interval '40 minutes'
union all
select 3, 'resposta do robô',
       coalesce(r.status_code::text, 'sem código') || ' · ' || left(coalesce(r.content, r.error_msg, ''), 400),
       r.created
  from net._http_response r
 where r.created > now() - interval '40 minutes'
   and (r.content like '%rastreio-transportadora%'
        or r.content like '%fila:%' or r.content like '%alvos:%'
        or r.content like '%NOT_FOUND%'
        or (r.timed_out and r.error_msg like '%120000%'))
 order by 1, 4 desc;

-- BLOCO 3 — o retrato da fila (o que a tela mostra no topo de "Para tratar")
select jsonb_pretty(public.carbo_posvenda(p_so_atencao => true) -> 'resumo') as resumo
  from (select set_config('request.jwt.claims', json_build_object(
                 'sub', (select p.id from public.profiles p
                          where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                 'role', 'authenticated')::text, true) as c offset 0) s
 where s.c is not null;

-- BLOCO 4 — do que a fila é feita (fila × problema × canal)
select coalesce(i ->> 'atencao', 'aguardando: ' || (i ->> 'aguardando')) as fila,
       coalesce(i ->> 'problema', '(só reclamação)') as problema,
       i ->> 'canal' as canal, count(*) as pedidos
  from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
          from (select set_config('request.jwt.claims', json_build_object(
                         'sub', (select p.id from public.profiles p
                                  where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                         'role', 'authenticated')::text, true) as c offset 0) s
         where s.c is not null) x
 group by 1, 2, 3
 order by 1, 4 desc;

-- BLOCO 5 — os pedidos de teste do documento de 28/12
select i ->> 'pedido_codigo' as pedido, i ->> 'cliente' as cliente, i ->> 'etapa' as etapa,
       i ->> 'problema' as problema, i ->> 'atencao' as atencao, i ->> 'aguardando' as aguardando,
       i -> 'prazo_cd' ->> 'dias' as dias_uteis, i -> 'transp' ->> 'situacao' as transportadora,
       i -> 'transp' ->> 'titulo' as ultimo_evento, i -> 'transp' ->> 'problema_titulo' as ocorrencia,
       i -> 'caso' ->> 'status' as caso, i -> 'trato' ->> 'situacao' as tratativa
  from (select jsonb_array_elements(public.carbo_posvenda(current_date - 120, current_date) -> 'itens') as i
          from (select set_config('request.jwt.claims', json_build_object(
                         'sub', (select p.id from public.profiles p
                                  where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                         'role', 'authenticated')::text, true) as c offset 0) s
         where s.c is not null) x
 where i ->> 'pedido_codigo' in ('CZ2026110830', 'CZ2026111125', 'CZ2026120194', 'CZ2026120081',
                                 'CZ2026110069', 'CZ2026120792', 'CZ2026121024', 'CZ2026120419',
                                 'CZ2026120494', 'CZ2026120543', 'CZ2026120613')
 order by 1;

-- BLOCO 6 — o que a transportadora já respondeu (cobertura do robô)
select coalesce(situacao, case when erro is not null then '(erro)' else '(sem leitura)' end) as situacao,
       problema, tipo, count(*) as codigos, max(consultado_em) as ultima_consulta,
       min(erro) as exemplo_de_erro
  from public.carbo_rastreio_transp
 group by 1, 2, 3
 order by 4 desc;

-- BLOCO 7 — diagnóstico de UM código (troque CODIGO_AQUI). Dispara a consulta;
-- a resposta crua aparece no bloco 7b uns segundos depois. Não grava nada.
do $$
declare v text;
begin
  select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1] into v
    from cron.job where jobname = 'rastreio-transportadora-5min';
  if v is null then raise exception 'Agendamento rastreio-transportadora-5min não encontrado.'; end if;
  perform net.http_post(
    url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/rastreio-transportadora?diagnostico=CODIGO_AQUI',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret', v),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;

-- BLOCO 7b — a resposta do diagnóstico
select r.created, r.status_code, left(r.content, 6000) as resposta
  from net._http_response r
 where r.content like '%"resposta_crua"%'
 order by r.created desc
 limit 1;

-- BLOCO 8 — cadastro (edite antes de rodar)
-- Canal que o pós-venda não atende (expressão sobre o nome do canal):
--   insert into public.carbo_posvenda_canais_fora (padrao, motivo, rotulo, orientacao)
--   values ('shopee', 'terceiro', 'Shopee: atender pela Shopee', 'A compra é da Shopee: o atendimento é pelo chat da Shopee.');
-- Voltar um canal para a fila:
--   update public.carbo_posvenda_canais_fora set ativo = false where padrao = 'amazon';
-- Prazo do CD (dias úteis), dias parado e folga da previsão:
--   update public.carbo_posvenda_config set prazo_cd_dias_uteis = 5, parado_dias = 7, previsao_folga_dias = 2;
-- Feriado a mais (ex.: Carnaval):
--   insert into public.carbo_feriados (dia, nome) values ('2027-02-09', 'Carnaval');
select padrao, motivo, rotulo, ativo from public.carbo_posvenda_canais_fora order by id;

-- BLOCO 9 — os "transportadora" de "Precisamos agir": quem acusa o problema?
-- "transportadora: …" = o evento lido pelo robô; "Melhor Envio: …" = só o
-- status do Melhor Envio (a transportadora ainda não foi lida ou não confirma).
select case when i -> 'transp' ->> 'problema' is not null
            then 'transportadora: ' || (i -> 'transp' ->> 'problema')
            else 'Melhor Envio: ' || coalesce(i ->> 'rastreio_status', '(sem texto)') end as quem_acusa,
       i ->> 'etapa' as etapa,
       coalesce(i -> 'transp' ->> 'situacao', '(ainda não lido)') as transportadora_diz,
       count(*) as pedidos,
       min(left(i ->> 'data_pedido', 10)) as mais_antigo,
       max(left(i ->> 'data_pedido', 10)) as mais_novo
  from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
          from (select set_config('request.jwt.claims', json_build_object(
                         'sub', (select p.id from public.profiles p
                                  where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                         'role', 'authenticated')::text, true) as c offset 0) s
         where s.c is not null) x
 where i ->> 'atencao' = 'agir' and i ->> 'problema' = 'transportadora'
 group by 1, 2, 3
 order by 4 desc;

-- BLOCO 10 — os "só reclamação" de "Precisamos agir": reclamação já respondida,
-- sem caso aberto. Há quanto tempo o cliente não escreve, e em que etapa o
-- pedido está?
select i ->> 'etapa' as etapa,
       coalesce(i -> 'trato' ->> 'situacao', '(sem tratativa)') as tratativa,
       case when d <= 2 then '1 · até 2 dias'
            when d <= 7 then '2 · 3 a 7 dias'
            when d <= 14 then '3 · 8 a 14 dias'
            else '4 · mais de 14 dias' end as cliente_calado_ha,
       count(*) as pedidos
  from (select i, extract(epoch from now() - coalesce(
                    nullif(i -> 'reclamacao' ->> 'ultima_entrada_em', '')::timestamptz,
                    nullif(i -> 'reclamacao' ->> 'ultima_em', '')::timestamptz)) / 86400 as d
          from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
                  from (select set_config('request.jwt.claims', json_build_object(
                                 'sub', (select p.id from public.profiles p
                                          where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                                 'role', 'authenticated')::text, true) as c offset 0) s
                 where s.c is not null) x
         where i ->> 'atencao' = 'agir' and i ->> 'problema' is null) y
 group by 1, 2, 3
 order by 3, 4 desc;

-- BLOCO 11 — a regra do "sem retorno" entrou? (20261321) Esperado: ok = true,
-- "regra do sem retorno publicada"
select migracao, alvo, ok, detalhe, feito_em
  from public.carbo_migracao_log
 where migracao = '20261321000000'
 order by feito_em;

-- BLOCO 12 — mudar o prazo do "sem retorno" (padrão 7 dias). Edite o número.
-- update public.carbo_posvenda_config set sem_retorno_dias = 7 where id;

-- BLOCO 13 — o contador COMO A TELA MOSTRA, e do que ele é feito.
-- "na_tela" = entra no número de "Para tratar"; "antiga" = reclamação de mais de
-- 30 dias sem problema de entrega (a tela guarda em "Antigas", fora do número).
-- As datas dizem de quando são os pedidos de cada grupo.
select case when coalesce((i -> 'reclamacao' ->> 'antiga')::boolean, false)
                 and i ->> 'problema' is null then 'antiga' else 'na_tela' end as onde,
       i ->> 'atencao' as fila,
       coalesce(i ->> 'problema', '(só reclamação)') as motivo,
       count(*) as pedidos,
       min(left(i ->> 'data_pedido', 10)) as mais_antigo,
       max(left(i ->> 'data_pedido', 10)) as mais_novo
  from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
          from (select set_config('request.jwt.claims', json_build_object(
                         'sub', (select p.id from public.profiles p
                                  where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                         'role', 'authenticated')::text, true) as c offset 0) s
         where s.c is not null) x
 where i ->> 'atencao' is not null
 group by 1, 2, 3
 order by 1 desc, 2, 4 desc;

-- BLOCO 14 — por dentro dos três grupos grandes de "Precisamos agir" (29/12/2026).
-- Medido no bloco 13 em 29/12: 146 parado, 142 não postado, 98 transportadora.
-- Uma linha por recorte; `com_reenvio` = o pedido já tem reenvio no quadro da Esteira.
--   1 a 4  parado: há quanto tempo, onde parou, o último evento, a transportadora
--   5 a 7  não postado: o que a transportadora diz, dias úteis, o que o Melhor Envio diz
--   8 e 9  transportadora: qual problema e de que mês é a compra
--   10     todos, por motivo e situação do caso
with itens as materialized (
  select i
    from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
            from (select set_config('request.jwt.claims', json_build_object(
                           'sub', (select p.id from public.profiles p
                                    where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                           'role', 'authenticated')::text, true) as c offset 0) s
           where s.c is not null) x
   where i ->> 'atencao' is not null
     and not (coalesce((i -> 'reclamacao' ->> 'antiga')::boolean, false) and i ->> 'problema' is null)
), p as materialized (
  select coalesce(i ->> 'problema', 'so_reclamacao') as problema,
         i -> 'transp' ->> 'situacao' as tr_sit,
         i -> 'transp' ->> 'titulo' as tr_titulo,
         i -> 'transp' ->> 'problema' as tr_prob,
         (i -> 'transp' ->> 'em')::timestamptz as tr_em,
         i ->> 'rastreio_status' as me_status,
         nullif(i ->> 'rastreio', '') as rastreio,
         coalesce(nullif(i ->> 'transportadora', ''), '(sem transportadora)') as transportadora,
         (i -> 'prazo_cd' ->> 'dias')::int as dias_uteis,
         left(i ->> 'data_pedido', 7) as mes,
         jsonb_typeof(i -> 'reclamacao') = 'object' as tem_rec,
         i -> 'caso' ->> 'status' as caso_status,
         exists (select 1 from public.carbo_reenvios r
                  where r.bling_id = (i ->> 'bling_id')::bigint and r.nao_enviar_em is null) as tem_reenvio
    from itens
), linhas as (
  select '1 parado: dias sem evento' as bloco,
         case when now() - tr_em < interval '15 days' then 'a) 7 a 14 dias'
              when now() - tr_em < interval '31 days' then 'b) 15 a 30 dias'
              when now() - tr_em < interval '61 days' then 'c) 31 a 60 dias'
              else 'd) mais de 60 dias' end as recorte,
         count(*) as pedidos, count(*) filter (where tem_rec) as com_reclamacao,
         count(*) filter (where tem_reenvio) as com_reenvio
    from p where problema = 'parado' group by 2
  union all
  select '2 parado: onde parou', coalesce(tr_sit, '(sem leitura)'), count(*),
         count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'parado' group by 2
  union all
  select * from (
    select '3 parado: último evento (12 mais comuns)', left(coalesce(tr_titulo, '(sem título)'), 70), count(*),
           count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
      from p where problema = 'parado' group by 2 order by 3 desc limit 12) t
  union all
  select '4 parado: transportadora', transportadora, count(*),
         count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'parado' group by 2
  union all
  select '5 não postado: o que a transportadora diz',
         coalesce(tr_sit, '(robô ainda não leu)') || case when rastreio is null then ' · sem código' else ' · com código' end,
         count(*), count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'nao_postado' group by 2
  union all
  select '6 não postado: dias úteis desde a compra',
         case when dias_uteis <= 10 then 'a) 6 a 10' when dias_uteis <= 15 then 'b) 11 a 15'
              when dias_uteis <= 20 then 'c) 16 a 20' else 'd) mais de 20' end,
         count(*), count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'nao_postado' group by 2
  union all
  select '7 não postado: Melhor Envio diz', coalesce(me_status, '(nada)') || ' · ' || transportadora,
         count(*), count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'nao_postado' group by 2
  union all
  select '8 transportadora: qual problema',
         coalesce(tr_prob, 'Melhor Envio: ' || coalesce(me_status, '(nada)')),
         count(*), count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'transportadora' group by 2
  union all
  select '9 transportadora: mês da compra', mes, count(*),
         count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p where problema = 'transportadora' group by 2
  union all
  select '10 todos: por motivo', problema || case when caso_status is not null then ' · caso ' || caso_status else ' · sem caso' end,
         count(*), count(*) filter (where tem_rec), count(*) filter (where tem_reenvio)
    from p group by 2
)
select bloco, recorte, pedidos, com_reclamacao, com_reenvio
  from linhas
 order by split_part(bloco, ' ', 1)::int, recorte;

-- BLOCO 15 — "não postado" que o Melhor Envio diz "received" (29/12/2026).
-- "received" = a encomenda foi recebida num ponto de distribuição (Pegaki): já saiu do CD.
-- Aqui: há quantos dias cada um está no ponto sem a transportadora movimentar (pelo último
-- evento que ela informa). É o que diz quantos saem de "Precisamos agir" se "recebido no
-- ponto" passar a contar como "saiu do CD" e quantos voltariam como "parado" (7 dias).
with itens as materialized (
  select i
    from (select jsonb_array_elements(public.carbo_posvenda(p_so_atencao => true) -> 'itens') as i
            from (select set_config('request.jwt.claims', json_build_object(
                           'sub', (select p.id from public.profiles p
                                    where 'carbo_atendimento' = any (p.allowed_interfaces) limit 1),
                           'role', 'authenticated')::text, true) as c offset 0) s
           where s.c is not null) x
   where i ->> 'problema' = 'nao_postado' and i ->> 'atencao' is not null
), p as (
  select coalesce(i ->> 'rastreio_status', '(nada)') as me_status,
         (i -> 'transp' ->> 'em')::timestamptz as tr_em,
         left(coalesce(i -> 'transp' ->> 'titulo', '(sem evento)'), 60) as tr_titulo
    from itens
)
select me_status,
       case when tr_em is null then 'e) sem data'
            when now() - tr_em < interval '3 days' then 'a) até 2 dias'
            when now() - tr_em < interval '7 days' then 'b) 3 a 6 dias'
            when now() - tr_em < interval '15 days' then 'c) 7 a 14 dias'
            else 'd) 15 dias ou mais' end as no_ponto_ha,
       tr_titulo as ultimo_evento,
       count(*) as pedidos,
       min(tr_em)::date as mais_antigo,
       max(tr_em)::date as mais_recente
  from p
 group by 1, 2, 3
 order by 1, 2, 4 desc;

-- BLOCO 16 — o que a transportadora diz dos códigos lidos como "aguardando coleta" (29/12/2026).
-- Antes da correção de 29/12 (leitura pelo título quando o evento vem sem número), o evento
-- "Seu pacote foi coletado pela transportadora" aparecia aqui. Depois dela, os códigos são
-- relidos em até 3 horas e essas linhas somem: sobra "Aguardando postagem" e parecidos.
select coalesce(t.eventos -> 0 ->> 'titulo', '(sem evento)') as ultimo_evento,
       coalesce(t.eventos -> 0 ->> 'id', '(sem número)') as numero,
       t.eventos -> 0 ->> 'flag' as flag,
       count(*) as codigos,
       min(t.consultado_em) as lido_mais_antigo,
       max(t.consultado_em) as lido_mais_recente
  from public.carbo_rastreio_transp t
 where t.situacao = 'aguardando_coleta'
 group by 1, 2, 3
 order by 4 desc;
