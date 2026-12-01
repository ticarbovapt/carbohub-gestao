-- ═══════════════════════════════════════════════════════════════════════════
-- O que está ABERTO no nome de quem NÃO é atendente da equipe da célula
-- (gestor, líder, quem saiu). Até a migração 20261222 quem respondia sem dono
-- virava o dono, inclusive o gestor; daqui para frente só ATENDENTE vira.
-- Rodar no SQL Editor, um bloco de cada vez.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — o que está aberto e com quem (só leitura).
with donos as (
  select 'Conversa (WhatsApp)' as item, a.responsavel as dono
    from public.carbo_wa_atendimento a
   where a.responsavel is not null and a.status not in ('aguardando', 'resolvido')
  union all
  select 'Caso de pós-venda', c.responsavel
    from public.carbo_posvenda_casos c
   where c.responsavel is not null and c.status = 'aberto'
  union all
  select 'Mercado Livre / Shopee', i.responsavel
    from public.carbo_atend_mkt_itens i
   where i.responsavel is not null and i.aberto
)
select coalesce(p.full_name, d.dono::text) as pessoa,
       public.carbo_atend_e_atendente(d.dono) as e_atendente,
       d.item, count(*) as abertos
  from donos d left join public.profiles p on p.id = d.dono
 group by 1, 2, 3
 order by 2, 1, 3;

-- BLOCO 2 — LIBERAR (tirar o dono) do que está aberto no nome de quem NÃO é
-- atendente. ⚠️ Troque `false` por `true` em v_liberar para valer; com false
-- ele só conta. O que fica sem dono aparece em "Sem responsável" e a
-- distribuição (quando ligada) reparte o que chegar de novo.
do $lib$
declare
  v_liberar constant boolean := false;
  v_wa int; v_casos int; v_ml_c int; v_ml_p int; v_sh_d int; v_sh_c int;
begin
  if not v_liberar then
    raise notice 'Só contagem (v_liberar = false). Rode o BLOCO 1 para ver o que seria liberado.';
    return;
  end if;
  update public.carbo_wa_atendimento set responsavel = null, responsavel_nome = null, atualizado_em = now()
   where responsavel is not null and status not in ('aguardando', 'resolvido')
     and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_wa = row_count;
  update public.carbo_posvenda_casos set responsavel = null
   where responsavel is not null and status = 'aberto' and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_casos = row_count;
  update public.ml_posvenda_claims set responsavel = null, responsavel_desde = null
   where responsavel is not null and status = 'opened' and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_ml_c = row_count;
  update public.ml_posvenda_packs set responsavel = null, responsavel_desde = null
   where responsavel is not null and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_ml_p = row_count;
  update public.shopee_posvenda_devolucoes set responsavel = null, responsavel_desde = null
   where responsavel is not null and public.shopee_devolucao_aberta(status)
     and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_sh_d = row_count;
  update public.shopee_posvenda_conversas set responsavel = null, responsavel_desde = null
   where responsavel is not null and not public.carbo_atend_e_atendente(responsavel);
  get diagnostics v_sh_c = row_count;
  raise notice 'Liberados: % conversas, % casos, % reclamações ML, % conversas ML, % devoluções Shopee, % conversas Shopee',
    v_wa, v_casos, v_ml_c, v_ml_p, v_sh_d, v_sh_c;
end $lib$;
