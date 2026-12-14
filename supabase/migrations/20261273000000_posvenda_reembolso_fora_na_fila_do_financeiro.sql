-- ═══════════════════════════════════════════════════════════════════════════
-- 20261273 — o reembolso FEITO POR FORA entra na fila do Financeiro
-- ═══════════════════════════════════════════════════════════════════════════
-- Pedido do dono do processo (14/12/2026), em seguida à 20261272: o caso de
-- compensação que registra um reembolso já feito por fora do fluxo tem de
-- aparecer TAMBÉM em Finanças → Reembolsos, para o Financeiro saber que o
-- dinheiro saiu e conferir.
--
-- Como:
--   1. `carbo_posvenda_reembolsos.status` ganha 'fora_do_fluxo' (+ colunas de
--      quem fez, quando e a conferência).
--   2. GATILHO no caso: desfecho virou `reembolso_fora` ⇒ nasce a linha na fila
--      (valor do caso; forma, quem e quando dos campos do passo) e o Financeiro
--      é avisado; desfecho deixou de ser `reembolso_fora` ("Voltar passo") ⇒ a
--      linha é CANCELADA. Assim a tela do Atendimento não muda de caminho: é o
--      mesmo `carbo_posvenda_caso_responder` de sempre.
--   3. `carbo_posvenda_reembolso_conferir(id, nota)`: o Financeiro marca
--      "conferido". ⚠️ Não vira 'pago': quem pagou não foi o Financeiro, e
--      'pago' exige o comprovante subido por ele (CHECK `pago_coerente`).
--   4. A lista do Financeiro (`carbo_posvenda_reembolsos_lista`) aceita a
--      situação nova e devolve os campos novos — troca no TEXTO VIVO; a que não
--      bate AVISA em `carbo_migracao_log` e segue (a tela tolera a ausência).
--   5. Os casos JÁ encerrados como `reembolso_fora` entram na fila agora, sem
--      aviso (o dono do processo registrou um em 12/12).
--
-- ⚠️ Os ids dos campos (`forma`, `quem`, `quando`) são CONTRATO com o roteiro
-- `compensacao.registrar` em apps/atendimento/src/lib/posvendaCasos.ts (o teste
-- confere a lista).
-- ⚠️ Erro ao criar a linha DERRUBA o registro do caso (de propósito: reembolso
-- registrado e fora da fila do Financeiro é o furo que este pedido fecha). Só o
-- AVISO é melhor-esforço.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);
create table if not exists public.carbo_backup_funcoes (
  feito_em  timestamptz not null default now(),
  funcao    text not null,
  definicao text not null
);

-- ── 1. A situação nova e as colunas ─────────────────────────────────────────
do $do$
declare
  r record;
begin
  for r in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.carbo_posvenda_reembolsos'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) like '%''solicitado''%'
       and pg_get_constraintdef(con.oid) like '%''cancelado''%'
       and pg_get_constraintdef(con.oid) not like '%pago_em%'
  loop
    execute format('alter table public.carbo_posvenda_reembolsos drop constraint %I', r.conname);
  end loop;
end $do$;

alter table public.carbo_posvenda_reembolsos
  add constraint carbo_posvenda_reembolsos_status_valido
  check (status in ('solicitado', 'pago', 'devolvido', 'cancelado', 'fora_do_fluxo'));

alter table public.carbo_posvenda_reembolsos
  add column if not exists feito_por_texto  text check (feito_por_texto is null or length(feito_por_texto) <= 200),
  add column if not exists feito_em         date,
  add column if not exists conferido_por    uuid,
  add column if not exists conferido_em     timestamptz,
  add column if not exists nota_conferencia text check (nota_conferencia is null or length(nota_conferencia) <= 2000);

-- Um registro vivo por caso: dois seriam o mesmo dinheiro contado duas vezes.
create unique index if not exists carbo_posvenda_reembolsos_um_fora
  on public.carbo_posvenda_reembolsos (caso_id) where status = 'fora_do_fluxo';

insert into public.carbo_notif_tipos (tipo, referencia, aba, rotulo, descricao) values
  ('posvenda_reembolso_fora', '', 'financas', 'Reembolso feito por fora',
   'O atendimento registrou um reembolso que já foi feito por fora do fluxo: falta o Financeiro conferir.')
on conflict (tipo, referencia) do nothing;

-- ── 2. A linha nasce do CASO (o mesmo dado, um lugar só) ────────────────────
create or replace function public.carbo_posvenda_reembolso_fora_cria(p_caso uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c      public.carbo_posvenda_casos;
  v_cam  jsonb;
  v_quem uuid;
  v_forma text;
  v_dia  date;
  v_obs  text;
  v_det  text;
  v_id   uuid;
begin
  select * into c from public.carbo_posvenda_casos where id = p_caso;
  if not found or c.desfecho is distinct from 'reembolso_fora' then
    return null;
  end if;
  if exists (select 1 from public.carbo_posvenda_reembolsos r
              where r.caso_id = c.id and r.status = 'fora_do_fluxo') then
    return null;
  end if;

  select h.campos, h.por, h.nota into v_cam, v_quem, v_obs
    from public.carbo_posvenda_caso_hist h
   where h.caso_id = c.id and h.acao = 'respondeu' and h.desfecho = 'reembolso_fora'
   order by h.id desc limit 1;
  -- O que aconteceu foi escrito no 1º passo (motivo); a observação, no registro.
  select nullif(btrim(coalesce(h.campos ->> 'detalhe', '')), '') into v_det
    from public.carbo_posvenda_caso_hist h
   where h.caso_id = c.id and h.acao = 'respondeu' and h.passo = 'motivo'
   order by h.id desc limit 1;

  if c.valor is null or c.valor <= 0 then
    raise exception 'Informe o valor devolvido' using errcode = '22023';
  end if;
  v_forma := coalesce(nullif(btrim(v_cam ->> 'forma'), ''), '');
  if v_forma not in ('pix', 'estorno', 'transferencia') then
    raise exception 'Informe como o reembolso foi devolvido' using errcode = '22023';
  end if;
  begin
    v_dia := nullif(btrim(v_cam ->> 'quando'), '')::date;
  exception when others then
    v_dia := null;
  end;

  insert into public.carbo_posvenda_reembolsos
    (caso_id, bling_id, tipo, valor, forma, dados, nota, status,
     passo_volta, passo_aguarda, passo_depois, solicitado_por, solicitado_em,
     feito_por_texto, feito_em)
  values (c.id, c.bling_id, 'parcial', c.valor, v_forma, null,
          left(nullif(concat_ws(E'\n\n', v_det, nullif(btrim(coalesce(v_obs, '')), '')), ''), 4000), 'fora_do_fluxo',
          c.passo, c.passo, c.passo, coalesce(v_quem, c.atualizado_por),
          coalesce(c.encerrado_em, now()),
          left(nullif(btrim(coalesce(v_cam ->> 'quem', '')), ''), 200), v_dia)
  returning id into v_id;
  return v_id;
end $$;

revoke execute on function public.carbo_posvenda_reembolso_fora_cria(uuid) from public, anon, authenticated;

create or replace function public.carbo_posvenda_reembolso_fora_sync()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id  uuid;
  v_ped text;
begin
  if new.desfecho = 'reembolso_fora' and old.desfecho is distinct from 'reembolso_fora' then
    v_id := public.carbo_posvenda_reembolso_fora_cria(new.id);
    if v_id is not null then
      begin
        select coalesce(e.pedido_codigo, e.pedido_numero, e.pedido_loja, new.bling_id::text) into v_ped
          from public.bling2_esteira e where e.bling_id = new.bling_id;
        insert into public.notifications (user_id, type, title, body, reference_type, reference_id, is_read)
        select p.id, 'posvenda_reembolso_fora',
               '💸 Reembolso feito por fora · ' || coalesce(v_ped, new.bling_id::text),
               public.carbo_brl(new.valor) || ' · conferir',
               'posvenda_reembolso', v_id::text, false
          from public.profiles p
         where 'carbo_financas' = any (coalesce(p.allowed_interfaces, '{}'))
           and public.carbo_interface_e_interna(p.allowed_interfaces);
      exception when others then
        raise warning 'carbo_posvenda_reembolso_fora_sync (aviso): %', sqlerrm;
      end;
    end if;
  elsif old.desfecho = 'reembolso_fora' and new.desfecho is distinct from 'reembolso_fora' then
    -- "Voltar passo" desfez o registro: a fila do Financeiro desfaz junto.
    update public.carbo_posvenda_reembolsos
       set status = 'cancelado', cancelado_em = now()
     where caso_id = new.id and status = 'fora_do_fluxo';
  end if;
  return null;
end $$;

revoke execute on function public.carbo_posvenda_reembolso_fora_sync() from public, anon, authenticated;

drop trigger if exists trg_posvenda_reembolso_fora on public.carbo_posvenda_casos;
create trigger trg_posvenda_reembolso_fora
  after update of desfecho on public.carbo_posvenda_casos
  for each row execute function public.carbo_posvenda_reembolso_fora_sync();

-- ── 3. O Financeiro confere ─────────────────────────────────────────────────
create or replace function public.carbo_posvenda_reembolso_conferir(p_id uuid, p_nota text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.carbo_posvenda_reembolsos;
begin
  if not coalesce((select public.carbo_tem_app(array['carbo_financas'])), false) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  select * into r from public.carbo_posvenda_reembolsos where id = p_id for update;
  if not found then
    raise exception 'Reembolso não encontrado' using errcode = 'P0002';
  end if;
  if r.status <> 'fora_do_fluxo' then
    raise exception 'Só se confere reembolso feito por fora (este está %)', r.status using errcode = '55000';
  end if;
  if r.conferido_em is not null then
    raise exception 'Este reembolso já foi conferido' using errcode = '55000';
  end if;
  update public.carbo_posvenda_reembolsos
     set conferido_por = auth.uid(), conferido_em = now(),
         nota_conferencia = nullif(btrim(coalesce(p_nota, '')), '')
   where id = r.id;
end $$;

revoke execute on function public.carbo_posvenda_reembolso_conferir(uuid, text) from public, anon;
grant execute on function public.carbo_posvenda_reembolso_conferir(uuid, text) to authenticated;

-- ── 4. A lista do Financeiro (texto vivo) ───────────────────────────────────
do $do$
declare
  f      record;
  v_def  text;
  v_novo text;
  c_sit  constant text := $p$not in \(\s*'solicitado'\s*,\s*'pago'\s*,\s*'devolvido'\s*,\s*'cancelado'\s*\)$p$;
  c_sit_para constant text := $r$not in ('solicitado', 'pago', 'devolvido', 'cancelado', 'fora_do_fluxo')$r$;
  c_cam  constant text := $p$'cancelado_em'\s*,\s*x\.cancelado_em\s*,$p$;
  c_cam_para constant text := $r$'cancelado_em', x.cancelado_em,
           'feito_em', x.feito_em, 'feito_por_texto', x.feito_por_texto,
           'conferido_em', x.conferido_em, 'nota_conferencia', x.nota_conferencia,
           'conferido_por', (select nullif(btrim(pc.full_name), '') from public.profiles pc where pc.id = x.conferido_por),$r$;
  v_n    int := 0;
begin
  for f in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.proname in ('carbo_posvenda_reembolsos_lista', 'carbo_posvenda_reembolsos_lista__nucleo')
       and p.prosrc ~ c_sit
       and p.prosrc !~ 'fora_do_fluxo'
  loop
    begin
      v_def := pg_get_functiondef(f.oid);
      if (select count(*) from regexp_matches(v_def, c_sit, 'g')) <> 1
         or (select count(*) from regexp_matches(v_def, c_cam, 'g')) <> 1 then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261273000000', f.proname, false, 'não trocou: os trechos não aparecem exatamente uma vez');
        continue;
      end if;
      v_novo := regexp_replace(v_def, c_sit, c_sit_para);
      v_novo := regexp_replace(v_novo, c_cam, c_cam_para);
      insert into public.carbo_backup_funcoes (funcao, definicao) values (f.proname, v_def);
      execute v_novo;
      v_n := v_n + 1;
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261273000000', f.proname, true, 'a lista conhece fora_do_fluxo');
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261273000000', f.proname, false, 'não trocou: ' || sqlerrm);
    end;
  end loop;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261273000000', '(lista)',
          exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.proname = 'carbo_posvenda_reembolsos_lista'
                     and p.prosrc ~ 'fora_do_fluxo'),
          format('funções trocadas agora: %s', v_n));
end $do$;

-- ── 5. O que já foi registrado entra na fila (sem aviso) ────────────────────
do $do$
declare
  k  record;
  v_n int := 0;
begin
  for k in
    select c.id from public.carbo_posvenda_casos c
     where c.desfecho = 'reembolso_fora'
       and not exists (select 1 from public.carbo_posvenda_reembolsos r
                        where r.caso_id = c.id and r.status = 'fora_do_fluxo')
  loop
    begin
      if public.carbo_posvenda_reembolso_fora_cria(k.id) is not null then v_n := v_n + 1; end if;
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261273000000', 'caso ' || k.id, false, 'não entrou na fila: ' || sqlerrm);
    end;
  end loop;
  insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
  values ('20261273000000', '(passado)', true, format('casos levados à fila: %s', v_n));
end $do$;
