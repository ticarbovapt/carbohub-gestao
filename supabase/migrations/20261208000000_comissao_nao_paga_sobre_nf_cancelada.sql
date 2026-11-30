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
-- ⚠️ Nota que ainda não chegou ao espelho NÃO tira o pedido: o teste é
-- "existe nota INVÁLIDA com esse id" (`not exists`), e nota ausente não é
-- inválida. Fechar aqui seria não pagar quem vendeu.
--
-- ⚠️ A troca é no TEXTO VIVO (`pg_get_functiondef`), não num corpo escrito de
-- novo: a regra do "faturado" já tem a bonificação (20260982) e o que mais
-- produção tiver. A 1ª versão exigia o join `bling_nfe nf` e ABORTOU na
-- integração (o texto de produção não tem esse join), travando as migrações
-- seguintes. Hoje: não depende de alias nem de join, e quando o texto não bate
-- ela AVISA (`carbo_migracao_log`) e segue — migração aplicada sem ninguém ler
-- não pode travar a fila.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_backup_funcoes (
  feito_em  timestamptz not null default now(),
  funcao    text not null,
  definicao text not null
);
alter table public.carbo_backup_funcoes enable row level security;  -- sem policy: só o dono lê

-- O que cada troca no texto vivo fez (ou por que não fez). Lida pelas consultas.
create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);
alter table public.carbo_migracao_log enable row level security;
revoke all on public.carbo_migracao_log from anon, authenticated;

do $$
declare
  v_fn text;
  v_def text;
  v_novo text;
  v_n int;
  v_trecho constant text := 'and\s+(\w+)\.bling_nf_id\s+is\s+not\s+null';
begin
  foreach v_fn in array array['crm_comissao_agregado', 'crm_comissao_detalhe'] loop
    begin
      if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = v_fn) <> 1 then
        raise exception 'não existe ou tem mais de uma assinatura';
      end if;
      select pg_get_functiondef(p.oid) into v_def
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = v_fn;
      if v_def ~* 'carbo_nf_invalida' then
        insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
        values ('20261208000000', v_fn, true, 'já conferia a nota');
        continue;
      end if;
      select count(*) into v_n from regexp_matches(v_def, v_trecho, 'gi');
      if v_n <> 1 then
        raise exception '% ocorrências de "and <x>.bling_nf_id is not null" (esperado 1)', v_n;
      end if;

      insert into public.carbo_backup_funcoes(funcao, definicao) values (v_fn, v_def);
      v_novo := regexp_replace(v_def, v_trecho,
        E'and \\1.bling_nf_id is not null\n    -- NF cancelada/denegada/rejeitada/bloqueada não comissiona (20261208)\n    and not exists (select 1 from public.bling_nfe nfx where nfx.bling_id = \\1.bling_nf_id and public.carbo_nf_invalida(nfx.situacao))', 'i');
      execute v_novo;
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261208000000', v_fn, true, 'NF inválida passou a ficar de fora');
    exception when others then
      raise warning 'comissão: % não foi trocada: %', v_fn, sqlerrm;
      insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
      values ('20261208000000', v_fn, false, sqlerrm);
    end;
  end loop;
end $$;
