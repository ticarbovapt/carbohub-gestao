-- Projeção do Admin · Atendimento (migração 20261310). Só leitura.
-- Rode UM bloco por vez (o SQL Editor mostra só o resultado do último comando).

-- ── BLOCO 1 ── a troca do prazo no Ao vivo entrou?
--   ok = true  → o "além do prazo" do Ao vivo e da TV conta horário de atendimento.
--   ok = false → o texto de produção não tinha o trecho esperado: nada foi trocado e a
--                tela segue pelo relógio corrido. Mande o detalhe.
select alvo, ok, detalhe, to_char(feito_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') as quando
  from public.carbo_migracao_log
 where migracao = '20261310'
 order by feito_em;

-- ── BLOCO 2 ── quem espera agora: pelo relógio × em horário de atendimento
--   `em_horario` nunca é maior que `pelo_relogio`. De manhã cedo a diferença é
--   quem escreveu depois do expediente de ontem.
select count(*) as esperando,
       count(*) filter (where e.espera_desde < now() - make_interval(mins => c.espera_min)) as pelo_relogio,
       count(*) filter (where public.carbo_atend_alem_do_prazo(e.espera_desde, c.espera_min)) as em_horario,
       max(c.espera_min) as prazo_min
  from public.carbo_atend_esperando() e
  cross join (select espera_min from public.carbo_atend_alerta_config where id) c
 where not e.escalado;

-- ── BLOCO 3 ── o que a tela recebe (o dia, o dia anterior até a mesma hora, erros)
--   No SQL Editor a função recusa (não há usuário logado). A marca abaixo é a do
--   robô do resumo semanal e vale só dentro deste bloco.
--   `erros` tem de vir {} — qualquer chave ali é um pedaço que não foi lido.
begin;
set local carbo.atend_resumo = 'on';
select jsonb_pretty(public.carbo_projecao_atendimento() - 'horas');
rollback;

-- ── BLOCO 4 ── chegaram × respondidas por hora, hoje e no dia de comparação
begin;
set local carbo.atend_resumo = 'on';
select (h ->> 'hora')::int as hora, (h ->> 'chegaram')::int as chegaram, (h ->> 'respondidas')::int as respondidas,
       (h ->> 'chegaram_antes')::int as chegaram_antes, (h ->> 'respondidas_antes')::int as respondidas_antes
  from jsonb_array_elements(public.carbo_projecao_atendimento() -> 'horas') h
 where (h ->> 'chegaram')::int + (h ->> 'respondidas')::int + (h ->> 'chegaram_antes')::int + (h ->> 'respondidas_antes')::int > 0
 order by 1;
rollback;

-- ── BLOCO 5 ── as reclamações dos últimos 7 dias, por assunto (o bloco da direita)
--   Também recusa sem usuário; aqui a conta é feita direto na base.
with r as (
  select * from public.carbo_posvenda_reclamacoes(
    ((now() at time zone 'America/Sao_Paulo')::date - 6)::timestamp at time zone 'America/Sao_Paulo', null)
)
select a.rotulo, count(distinct r.wa_id) as clientes, count(distinct r.bling_id) as pedidos
  from r cross join lateral unnest(r.assuntos) u(codigo)
  join public.carbo_wa_assuntos a on a.codigo = u.codigo
 group by a.rotulo, a.ordem
 order by 2 desc, a.ordem;
