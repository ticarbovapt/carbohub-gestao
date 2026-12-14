-- ═══════════════════════════════════════════════════════════════════════════
-- Caixas e Bancos (20261274) — medir, conferir o saldo e ligar a escrita
-- Cole UM bloco por vez no SQL Editor.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — ENSAIO: só LÊ o Bling (matriz e filial). Não escreve nada.
-- Espera: 1 linha com um request_id.
select net.http_post(
  url := 'https://wpkfirmapxevzpxjovjr.supabase.co/functions/v1/fin-caixas',
  headers := jsonb_build_object('Content-Type', 'application/json', 'X-Cron-Secret',
    (select (regexp_match(command, 'X-Cron-Secret''\s*,\s*''([^'']+)'''))[1]
       from cron.job where jobname = 'bling2-sync-incremental' limit 1)),
  body := '{"ensaio": true}'::jsonb,
  timeout_milliseconds := 120000) as request_id;

-- BLOCO 2 — a resposta do ensaio (rode ~30 s depois do BLOCO 1).
-- Espera: status 200 e, em "matriz"/"filial": `contas` (os caixas e bancos),
-- `pagina1.exemplos` (o cru de /caixas — confira data, valor, debCred,
-- contaFinanceira) e `detalhe` (deve trazer `categoria`).
-- Vindo `erro` numa empresa: o motivo está escrito ali (token, permissão do app no Bling).
select r.status_code, r.created at time zone 'America/Sao_Paulo' as quando, left(r.content::text, 30000) as resposta
  from net._http_response r
 where r.content::text like '%fin-caixas-ensaio%'
 order by r.created desc limit 1;

-- BLOCO 3 — o espelho andando (o cron roda aos 37 e 57 de cada hora).
-- Espera: ultima_ok recente, ultimo_erro nulo, e `recuado_ate` voltando no tempo
-- a cada rodada até `terminou = true` (o histórico inteiro lido).
select * from public.fin_caixas_estado order by conta;

-- BLOCO 4 — CONFERIR O SALDO com o Bling (depois de `terminou = true`).
-- Compare `saldo` com o "Saldo atual da conta" da tela Caixas e Bancos do Bling,
-- conta a conta. Bateu = o saldo daqui é confiável. Não bateu = a conta tem
-- saldo inicial que não é lançamento (cadastro da conta no Bling): me mande a
-- diferença por conta.
select conta, conta_financeira_id, max(conta_financeira) as conta_financeira,
       count(*) as lancamentos, min(data) as desde, max(data) as ate,
       sum(case when deb_cred = 'C' then valor else -valor end) as saldo
  from public.fin_caixas_lancamentos
 where excluido_em is null and coalesce(situacao, 'R') <> 'E'
 group by 1, 2 order by 1, 3;

-- BLOCO 5 — LIGAR o "Incluir lançamento" / "Excluir" (escreve NO BLING).
-- ⚠️ EDITE: troque null por 1 (matriz) ou 2 (filial). Com null, nada muda.
do $$
declare v_conta int := null;   -- ⚠️ EDITE
begin
  if v_conta is null then raise exception 'Edite v_conta (1 = matriz, 2 = filial). Nada foi feito.'; end if;
  update public.fin_caixas_config set escrita_ativa = true where conta = v_conta;
end $$;
select * from public.fin_caixas_config order by conta;

-- BLOCO 6 — quem incluiu/excluiu, e o que o Bling respondeu.
select em at time zone 'America/Sao_Paulo' as quando, conta, acao, bling_id, ok, user_nome, resposta
  from public.fin_caixas_log order by em desc limit 20;
