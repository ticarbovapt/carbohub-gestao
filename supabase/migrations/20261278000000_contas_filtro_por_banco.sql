-- ─────────────────────────────────────────────────────────────────────────────
-- Contas a pagar e a receber: filtro por BANCO (16/12/2026, pedido do dono do
-- processo: "filtrar onde está a conta a pagar e a conta a receber, em qual
-- banco estaria, para facilitar para o financeiro").
--
-- O banco de cada título é o PORTADOR (a "conta financeira" do Bling). Ele mora
-- no CRU que os espelhos já guardam — o detalhe (`detalhe->'portador'->'id'`) e,
-- se a listagem o trouxer, a listagem. Nada é buscado de novo no Bling.
--
--   bling_contas_receber/pagar    (matriz)  portador_id  = coluna GERADA do cru
--   bling2_contas_receber/pagar   (filial)  portador_id  = coluna GERADA do cru
--   receivables / purchase_payables         portador_id  = cópia do espelho da
--                                           matriz, por gatilho (a tela da matriz
--                                           lê ESTAS tabelas, não o espelho)
--
-- ⚠️ A cópia é por GATILHO e não pela `fin_bling1_contas_aplicar`: mexer no
--    texto daquela função (que escreve as duas tabelas a cada 10 min) seria o
--    risco desproporcional para uma coluna de filtro.
-- ⚠️ Os gatilhos NUNCA derrubam a gravação do espelho nem do título (erro vira
--    WARNING) e só escrevem quando o valor MUDA — `receivables` e
--    `purchase_payables` estão no Realtime.
-- ⚠️ O id é cadastro de CADA Bling: portador da matriz só vale na matriz.
-- ⚠️ A coluna gerada aceita só dígitos (texto estranho vira nulo, nunca erro):
--    um cast que falhasse derrubaria o espelho inteiro.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.carbo_bling_id_do_json(p text)
returns bigint language sql immutable parallel safe as $$
  select case when p ~ '^[0-9]{1,18}$' and p::numeric > 0 then p::bigint end
$$;

-- ── 1. Espelhos: o portador como coluna gerada ─────────────────────────────
alter table public.bling_contas_receber
  add column if not exists portador_id bigint generated always as (
    public.carbo_bling_id_do_json(coalesce(detalhe -> 'portador' ->> 'id', listagem -> 'portador' ->> 'id'))
  ) stored;
alter table public.bling_contas_pagar
  add column if not exists portador_id bigint generated always as (
    public.carbo_bling_id_do_json(coalesce(detalhe -> 'portador' ->> 'id', listagem -> 'portador' ->> 'id'))
  ) stored;
alter table public.bling2_contas_receber
  add column if not exists portador_id bigint generated always as (
    public.carbo_bling_id_do_json(coalesce(detalhe -> 'portador' ->> 'id', raw_data -> 'portador' ->> 'id'))
  ) stored;
alter table public.bling2_contas_pagar
  add column if not exists portador_id bigint generated always as (
    public.carbo_bling_id_do_json(coalesce(detalhe -> 'portador' ->> 'id', raw_data -> 'portador' ->> 'id'))
  ) stored;

create index if not exists bling2_contas_receber_portador_idx on public.bling2_contas_receber (portador_id);
create index if not exists bling2_contas_pagar_portador_idx   on public.bling2_contas_pagar (portador_id);

-- ── 2. Títulos da matriz: a cópia ──────────────────────────────────────────
alter table public.receivables       add column if not exists portador_id bigint;
alter table public.purchase_payables add column if not exists portador_id bigint;
create index if not exists receivables_portador_idx       on public.receivables (portador_id);
create index if not exists purchase_payables_portador_idx on public.purchase_payables (portador_id);

-- Espelho mudou ⇒ o título acompanha.
create or replace function public.carbo_portador_receber_do_espelho()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    update public.receivables r set portador_id = new.portador_id
     where r.bling_id = new.bling_id and r.portador_id is distinct from new.portador_id;
  exception when others then
    raise warning 'portador do título % (receber) não copiado: %', new.bling_id, sqlerrm;
  end;
  return null;
end $$;

create or replace function public.carbo_portador_pagar_do_espelho()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    update public.purchase_payables p set portador_id = new.portador_id
     where p.bling_id = new.bling_id and p.portador_id is distinct from new.portador_id;
  exception when others then
    raise warning 'portador do título % (pagar) não copiado: %', new.bling_id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists trg_portador_receber_do_espelho on public.bling_contas_receber;
create trigger trg_portador_receber_do_espelho
  after insert or update of detalhe, listagem on public.bling_contas_receber
  for each row execute function public.carbo_portador_receber_do_espelho();

drop trigger if exists trg_portador_pagar_do_espelho on public.bling_contas_pagar;
create trigger trg_portador_pagar_do_espelho
  after insert or update of detalhe, listagem on public.bling_contas_pagar
  for each row execute function public.carbo_portador_pagar_do_espelho();

-- Título novo do Bling ⇒ nasce com o portador que o espelho já tem.
create or replace function public.carbo_portador_receber_ao_nascer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.bling_id is not null and new.portador_id is null then
    begin
      select b.portador_id into new.portador_id from public.bling_contas_receber b where b.bling_id = new.bling_id;
    exception when others then
      raise warning 'portador do título % (receber) não lido: %', new.bling_id, sqlerrm;
    end;
  end if;
  return new;
end $$;

create or replace function public.carbo_portador_pagar_ao_nascer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.bling_id is not null and new.portador_id is null then
    begin
      select b.portador_id into new.portador_id from public.bling_contas_pagar b where b.bling_id = new.bling_id;
    exception when others then
      raise warning 'portador do título % (pagar) não lido: %', new.bling_id, sqlerrm;
    end;
  end if;
  return new;
end $$;

drop trigger if exists trg_portador_receber_ao_nascer on public.receivables;
create trigger trg_portador_receber_ao_nascer
  before insert on public.receivables
  for each row execute function public.carbo_portador_receber_ao_nascer();

drop trigger if exists trg_portador_pagar_ao_nascer on public.purchase_payables;
create trigger trg_portador_pagar_ao_nascer
  before insert on public.purchase_payables
  for each row execute function public.carbo_portador_pagar_ao_nascer();

-- Funções de gatilho: ninguém as chama de fora.
revoke execute on function public.carbo_portador_receber_do_espelho() from public, anon, authenticated;
revoke execute on function public.carbo_portador_pagar_do_espelho()   from public, anon, authenticated;
revoke execute on function public.carbo_portador_receber_ao_nascer()  from public, anon, authenticated;
revoke execute on function public.carbo_portador_pagar_ao_nascer()    from public, anon, authenticated;

-- ── 3. O passado ───────────────────────────────────────────────────────────
update public.receivables r set portador_id = b.portador_id
  from public.bling_contas_receber b
 where b.bling_id = r.bling_id and r.portador_id is distinct from b.portador_id;

update public.purchase_payables p set portador_id = b.portador_id
  from public.bling_contas_pagar b
 where b.bling_id = p.bling_id and p.portador_id is distinct from b.portador_id;
