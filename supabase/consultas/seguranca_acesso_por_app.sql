-- ═══════════════════════════════════════════════════════════════════════════
-- SEGURANÇA — o plano "cada um só lê e grava o que o app dele usa"
-- (migrações 20261208000001 = plano e ensaio · 20261209000000 = aplica)
--
-- SÓ LEITURA. Cole bloco a bloco no SQL Editor. Nada aqui muda acesso.
-- ═══════════════════════════════════════════════════════════════════════════


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 1 — o resumo do plano (recalcula com o banco de agora)          ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- ESPERADO: um jsonb com quantas tabelas serão restringidas, quantas ficam,
-- quantas funções ganham a guarda e quantas passam a ser só do servidor.
select public.carbo_seg_calcular();


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 2 — as tabelas que serão RESTRINGIDAS, e a quem                 ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- `apps` = os apps cujo código usa a tabela (direto, por visão, por função
-- ou por gatilho). `flags` = quem passa a ler/gravar (admin passa sempre).
-- O que procurar: tabela que você SABE que um app usa e que não está na
-- lista dele. Mande o resultado se algo parecer estranho.
select tabela, array_to_string(apps, ', ') as apps, array_to_string(flags, ', ') as quem_passa, motivo
from public.carbo_seg_plano_tabelas
where acao = 'restringir'
order by motivo, tabela;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 3 — as funções que ganham a GUARDA ou viram só do servidor      ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
select acao, assinatura, array_to_string(apps, ', ') as apps, array_to_string(flags, ', ') as quem_passa, motivo
from public.carbo_seg_plano_funcoes
where acao in ('proteger','revogar')
order by acao, assinatura;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 4 — o que FICA como está, e por quê (para conferir)             ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
select 'tabela' as tipo, motivo, count(*) as quantas, string_agg(tabela, ', ' order by tabela) as quais
from public.carbo_seg_plano_tabelas where acao = 'manter' group by motivo
union all
select 'função', motivo, count(*), string_agg(assinatura, ', ' order by assinatura)
from public.carbo_seg_plano_funcoes where acao = 'manter' group by motivo
order by 1, 3 desc;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 5 — QUEM PERDE: entra hoje num app SEM ter a flag dele          ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- Hoje o Ops, o Finanças e o Marketing deixam entrar quem é head/CEO/command
-- ou do TI mesmo sem a flag; o Sales deixa entrar quem é gestor ou tem a flag
-- do Portal de Vendas/Licenciados; o Controle (raiz) deixa entrar qualquer
-- interno com departamento. Com a aplicação, a ENTRADA e os DADOS passam a
-- seguir só a flag. Quem aparecer aqui e PRECISA do app: marque a caixinha
-- em TI → Usuários ANTES de aplicar. Quem não precisa: não faça nada.
-- (Admin pelo papel `admin` continua passando em tudo.)
with p as (
  select pr.full_name, pr.department::text as dep, pr.secondary_department::text as dep2,
         pr.funcao, pr.secondary_funcao, coalesce(pr.allowed_interfaces, '{}') as f,
         public.has_role(pr.id, 'admin'::app_role) as admin
    from public.profiles pr
   where coalesce(pr.status, '') not in ('deleted', 'rejected')
     and public.carbo_interface_e_interna(pr.allowed_interfaces)
     and not exists (select 1 from public.carbo_usuarios_bloqueados b where b.user_id = pr.id)
), manda as (
  select *, (dep in ('command','ti_suporte') or dep2 in ('command','ti_suporte')
             or funcao in ('head','ceo','command') or secondary_funcao in ('head','ceo','command')) as manda
    from p
)
select full_name as pessoa, dep as departamento, funcao,
       array_to_string(array_remove(array[
         case when manda and not f && array['carbo_financas'] then 'Finanças' end,
         case when manda and not f && array['carbo_ops_app']  then 'Ops' end,
         case when manda and not f && array['carbo_mkt']      then 'Marketing' end,
         case when (manda or f && array['portal_pdv','portal_licenciado']) and not f && array['carbo_crm'] then 'Sales' end,
         case when dep is not null and not f && array['carbo_ops'] then 'Controle (sistema antigo)' end
       ], null), ', ') as perde_o_app,
       array_to_string(f, ', ') as flags_hoje
  from manda
 where not admin
   and (   (manda and not f @> array['carbo_financas','carbo_ops_app','carbo_mkt','carbo_crm'])
        or (f && array['portal_pdv','portal_licenciado'] and not f && array['carbo_crm'])
        or (dep is not null and not f && array['carbo_ops']))
order by 4 desc, 1;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ BLOCO 6 — DEPOIS de aplicar: conferência                              ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- ESPERADO: ainda_do_time_todo = 0 (nenhuma tabela do plano com a regra
-- antiga) e funcoes_sem_guarda = 0.
select
  (select count(*) from pg_policies p join public.carbo_seg_plano_tabelas pl on pl.tabela = p.tablename
    where p.schemaname = 'public' and pl.acao = 'restringir'
      and (coalesce(p.qual,'') || coalesce(p.with_check,'')) ~ 'carbo_e_time_interno\(\)') as ainda_do_time_todo,
  (select count(*) from public.carbo_seg_plano_funcoes where acao in ('proteger','revogar')) as funcoes_sem_guarda,
  (select count(*) from public.carbo_seg_aplicado where desfeito_em is null) as mudancas_aplicadas;


-- ╔═══════════════════════════════════════════════════════════════════════╗
-- ║ VOLTA (só se precisar): devolve cada regra e cada função ao que era   ║
-- ╚═══════════════════════════════════════════════════════════════════════╝
-- select public.carbo_seg_desfazer();
