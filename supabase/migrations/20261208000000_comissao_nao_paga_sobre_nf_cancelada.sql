-- ═══════════════════════════════════════════════════════════════════════════
-- Comissão não se paga sobre NF CANCELADA — daqui para frente (30/11/2026)
--
-- Decisão do dono do processo: "corrige isso daqui para frente, o que passou
-- passou". As duas RPCs de /comissionamento (`crm_comissao_agregado` e
-- `crm_comissao_detalhe`) diziam "faturado" com `bling_nf_id is not null` e
-- nunca perguntavam se a nota VALE. Pedido com a NF cancelada no Bling e sem
-- nota nova continuava comissionando o valor cheio.
--
-- O que muda: as duas passam a pular pedido cuja nota (bling_nfe pelo
-- `bling_nf_id`) está numa situação INVÁLIDA — a lista única
-- `carbo_nf_invalida` (Cancelada, Denegada, Rejeitada, Bloqueada), a MESMA
-- da `carbo_vendas_metrica`. Nota EM VOO (Pendente) continua contando: ela
-- ainda vai valer, e tirá-la faria o vendedor sumir do mês até a autorização.
--
-- "O que passou passou": o FECHAMENTO é congelado em
-- `commission_statement_items` no momento em que é gerado, e esta migração
-- não toca nele. Comissão já fechada/paga fica como está. O que muda é toda
-- conta feita a partir de agora (o mês ainda não fechado inclusive).
--
-- ⚠️ `left join`: nota que ainda não chegou ao espelho NÃO tira o pedido
-- (`carbo_nf_invalida(null)` é false). Fechar aqui seria não pagar quem vendeu.
--
-- ⚠️ A troca é no TEXTO VIVO (`pg_get_functiondef`), não num corpo escrito de
-- novo: a regra do "faturado" já tem a bonificação (20260982) e o que mais
-- produção tiver. Exige UMA ocorrência do trecho em cada função, e o join com
-- o alias `nf` — senão ABORTA dizendo qual função não bateu, e nada muda.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_backup_funcoes (
  feito_em  timestamptz not null default now(),
  funcao    text not null,
  definicao text not null
);
alter table public.carbo_backup_funcoes enable row level security;  -- sem policy: só o dono lê

do $$
declare
  v_fn text;
  v_def text;
  v_novo text;
  v_n int;
  v_trecho constant text := 'and\s+o\.bling_nf_id\s+is\s+not\s+null';
begin
  foreach v_fn in array array['crm_comissao_agregado', 'crm_comissao_detalhe'] loop
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn;
    if v_def is null then
      raise exception 'comissão: % não existe em produção', v_fn;
    end if;
    if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = v_fn) <> 1 then
      raise exception 'comissão: % tem mais de uma assinatura — revisar à mão', v_fn;
    end if;
    if v_def ~* 'carbo_nf_invalida' then
      raise notice 'comissão: % já confere a nota — nada a fazer', v_fn;
      continue;
    end if;
    if v_def !~* 'left\s+join\s+(public\.)?bling_nfe\s+nf\s+on\s+nf\.bling_id\s*=\s*o\.bling_nf_id' then
      raise exception 'comissão: % não tem o join "left join bling_nfe nf on nf.bling_id = o.bling_nf_id" — o texto vivo mudou, revisar à mão', v_fn;
    end if;
    select count(*) into v_n from regexp_matches(v_def, v_trecho, 'gi');
    if v_n <> 1 then
      raise exception 'comissão: % tem % ocorrências de "and o.bling_nf_id is not null" (esperado 1)', v_fn, v_n;
    end if;

    insert into public.carbo_backup_funcoes(funcao, definicao) values (v_fn, v_def);

    v_novo := regexp_replace(v_def, v_trecho,
      E'and o.bling_nf_id is not null\n    -- NF cancelada/denegada/rejeitada/bloqueada não comissiona (20261208)\n    and not public.carbo_nf_invalida(nf.situacao)', 'i');
    execute v_novo;
  end loop;
end $$;

-- Conferência que ABORTA: as duas têm de conferir a nota agora.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('crm_comissao_agregado', 'crm_comissao_detalhe')
       and pg_get_functiondef(p.oid) !~* 'carbo_nf_invalida\(nf\.situacao\)'
  ) then
    raise exception 'comissão: alguma das duas funções ficou sem a regra da NF cancelada';
  end if;
end $$;
