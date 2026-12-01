-- ═══════════════════════════════════════════════════════════════════════════
-- Criar usuário: o login novo pula o número cujo e-mail provisório JÁ ESTÁ no
-- Auth (01/12/2026)
--
-- Chamado do dono do processo: "erro na criação de perfil de usuário" — o TI →
-- Usuários devolvia 500 a cada tentativa. `generate_username` escolhe o menor
-- número livre olhando SÓ `profiles.username`; a conta é criada no Auth com o
-- e-mail `<login>@carbo.internal`. Se esse e-mail já existe no Auth (conta cujo
-- perfil sumiu ou perdeu o username, tentativa anterior pela metade), o número
-- parece livre, o Auth recusa ("already been registered") e a tentativa
-- seguinte escolhe o MESMO número: falha para sempre, igual.
--
-- Agora o número só é livre se também não houver `auth.users` com aquele
-- e-mail provisório (3 e 4 dígitos, como o legado). Nada mais muda: mesmo
-- formato, mesma tabela de sequências, mesma assinatura e mesmos grants.
-- ⚠️ Nunca aborta: falhou ⇒ fica a versão anterior e vai a `carbo_migracao_log`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $login$
begin
  execute $fn$
CREATE OR REPLACE FUNCTION public.generate_username(dept_prefix TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_seq     INTEGER;
  new_username TEXT;
  prefix_upper TEXT;
  max_seq      INTEGER;
BEGIN
  prefix_upper := UPPER(dept_prefix);

  -- Maior número já usado para o prefixo (aceita 3 ou 4 dígitos por causa de legado misto)
  SELECT COALESCE(MAX(CAST(SUBSTRING(username FROM '\d+$') AS INTEGER)), 0)
  INTO max_seq
  FROM public.profiles
  WHERE LOWER(username) LIKE LOWER(prefix_upper) || '%'
    AND username ~ ('(?i)^' || prefix_upper || '\d{3,4}$');

  -- Menor número livre na faixa 1..(max+50): livre no PERFIL e no AUTH (o
  -- e-mail provisório <login>@carbo.internal). A folga de 50 cobre os números
  -- acima do maior perfil que só existem no Auth.
  SELECT MIN(s.n) INTO next_seq
  FROM generate_series(1, max_seq + 50) AS s(n)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE LOWER(username) = LOWER(prefix_upper) || LPAD(s.n::TEXT, 3, '0')
       OR LOWER(username) = LOWER(prefix_upper) || LPAD(s.n::TEXT, 4, '0')
  )
  AND NOT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE LOWER(u.email) = LOWER(prefix_upper) || LPAD(s.n::TEXT, 3, '0') || '@carbo.internal'
       OR LOWER(u.email) = LOWER(prefix_upper) || LPAD(s.n::TEXT, 4, '0') || '@carbo.internal'
  );

  IF next_seq IS NULL THEN
    next_seq := max_seq + 51;
  END IF;

  -- Sempre 3 dígitos; cresce sem truncar se algum dia passar de 999.
  new_username := prefix_upper || LPAD(next_seq::TEXT, GREATEST(3, LENGTH(next_seq::TEXT)), '0');

  -- Mantém a tabela de sequências atualizada (só referência/monitoramento;
  -- a escolha do número vem da lacuna acima, não daqui).
  INSERT INTO public.department_username_sequences (department_prefix, last_sequence)
  VALUES (dept_prefix, next_seq)
  ON CONFLICT (department_prefix) DO UPDATE
    SET last_sequence = GREATEST(department_username_sequences.last_sequence, EXCLUDED.last_sequence),
        updated_at    = now();

  RETURN new_username;
END;
$$;
$fn$;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261234000000', 'generate_username(text)', true, 'pula e-mail provisório já no Auth');
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261234000000', 'generate_username(text)', false, sqlerrm);
end $login$;
