-- ═══════════════════════════════════════════════════════════════════════════
-- Storage: os buckets internos passam a perguntar "é do TIME INTERNO?"
-- (03/12/2026, incidente do cadastro público).
--
-- Medido no incidente: uma conta criada pelo signup público (sem sistema
-- nenhum, só a linha automática em `profiles`) conseguia LISTAR 3 imagens do
-- mural do chat (`chat-media`) e 1 comprovante de viagem — buckets PRIVADOS.
-- As regras das TABELAS trocaram `is_employee`/`true` por
-- `carbo_e_time_interno()` em outubro (20261076/78); as do STORAGE ficaram de
-- fora. `is_employee` só confere "tem linha em profiles" — a conta do signup
-- tem, e o licenciado e o lojista também.
--
--   chat-media (4) · chat-avatars (2) · purchase-documents (1)
--       is_employee(auth.uid())  →  (select public.carbo_e_time_interno())
--   viagem-comprovantes (4: ler, gravar, trocar, APAGAR)
--       bucket_id = …            →  bucket_id = … AND (select carbo_e_time_interno())
--       (nasceu pelo painel, sem migração: qualquer logado lia e APAGAVA)
--
-- ⚠️ É a MESMA regra que as tabelas por trás desses arquivos já usam (o chat e
--    as viagens), então ninguém do time perde nada que hoje enxergue na tela.
-- ⚠️ Tolerante: cada regra é trocada sozinha; a que não existir ou falhar vai
--    a `carbo_migracao_log` com o texto de ANTES, e a migração segue.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $do$
declare
  r        record;
  v_antes  text;
  v_using  text;
  v_check  text;
  v_sql    text;
  v_guarda constant text := '(select public.carbo_e_time_interno())';
begin
  for r in
    select * from (values
      -- policy,                               bucket,                 extra (mantido)
      ('chat-media read',                     'chat-media',          'public.chat_is_member(public.chat_path_channel(name), auth.uid())'),
      ('chat-media write',                    'chat-media',          'public.chat_is_member(public.chat_path_channel(name), auth.uid())'),
      ('chat-media feed read',                'chat-media',          '(storage.foldername(name))[1] = ''feed'''),
      ('chat-media feed write',               'chat-media',          '(storage.foldername(name))[1] = ''feed'''),
      ('chat-avatars update',                 'chat-avatars',        null),
      ('chat-avatars write',                  'chat-avatars',        null),
      ('Employees manage purchase-documents', 'purchase-documents',  null),
      ('viagem comprovantes read',            'viagem-comprovantes', null),
      ('viagem comprovantes insert',          'viagem-comprovantes', null),
      ('viagem comprovantes update',          'viagem-comprovantes', null),
      ('viagem comprovantes delete',          'viagem-comprovantes', null)
    ) as t(pol, bucket, extra)
  loop
    begin
      select coalesce(p.qual, '') || ' | ' || coalesce(p.with_check, ''),
             p.qual, p.with_check
        into v_antes, v_using, v_check
        from pg_policies p
       where p.schemaname = 'storage' and p.tablename = 'objects'
         and p.policyname = r.pol;

      if not found then
        insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
        values ('20261258000000', r.pol, true, 'não existe — nada a trocar');
        continue;
      end if;

      -- A condição nova: o bucket, o time interno e o que a regra já exigia.
      v_sql := format('bucket_id = %L and %s%s', r.bucket, v_guarda,
                      case when r.extra is null then '' else ' and ' || r.extra end);

      if v_using is not null and v_check is not null then
        execute format('alter policy %I on storage.objects using (%s) with check (%s)', r.pol, v_sql, v_sql);
      elsif v_using is not null then
        execute format('alter policy %I on storage.objects using (%s)', r.pol, v_sql);
      else
        execute format('alter policy %I on storage.objects with check (%s)', r.pol, v_sql);
      end if;

      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261258000000', r.pol, true, 'antes: ' || v_antes);
    exception when others then
      insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
      values ('20261258000000', r.pol, false, 'não trocou: ' || sqlerrm || ' · antes: ' || coalesce(v_antes, '?'));
    end;
  end loop;
end $do$;

-- Conferência (SQL Editor):
--   select alvo, ok, detalhe from public.carbo_migracao_log
--    where migracao = '20261258000000' order by feito_em;
--   esperado: 11 linhas ok = true.
--   select policyname, qual, with_check from pg_policies
--    where schemaname = 'storage' and tablename = 'objects'
--      and (coalesce(qual,'') || coalesce(with_check,'')) ~* 'is_employee|viagem-comprovantes';
--   esperado: as 4 de viagem com carbo_e_time_interno; NENHUMA com is_employee.
