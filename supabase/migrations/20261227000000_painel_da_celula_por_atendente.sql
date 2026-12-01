-- ═══════════════════════════════════════════════════════════════════════════
-- Painel do atendimento — a versão da CÉLULA: por atendente, só os números de
-- atendimento (docs/atendimento-celula/PLANO.md, Etapa 7a, 01/12/2026)
--
-- Pedido do dono do processo: "o número CarboZé vai deixar de ser para
-- atendimento … os atendimentos serão em SAC, CarboVAPT e Grupo Carbo … se um
-- atendente for atender só CarboVAPT e Grupo Carbo e o outro só SAC, não faz
-- sentido o cara ver coisas que não são dele, e penalizações … um filtro para
-- eu gestor selecionar o atendente … além dele próprio ver essa tela".
--
--   carbo_wa_numeros.atendimento        CADASTRO: o número conta no painel da célula
--   carbo_atendimento_painel_celula(de, ate, numero, pessoa)   a versão nova
--
-- 1. ⚠️ A função antiga (`carbo_atendimento_painel`) NÃO muda: a tela atual
--    continua igual até o marco (o aviso "fale com o SAC" ligado). A nova é
--    GERADA do texto VIVO da antiga (ou do núcleo dela, se a segurança a
--    embrulhou), com trocas conferidas uma a uma — a regra das rodadas, do
--    TMR, do FCR e do SLA continua num lugar só. Troca que não bate: a função
--    nova NÃO nasce, vai a `carbo_migracao_log`, e a tela diz que ela falta.
-- 2. ⚠️ DONO DA RODADA = o responsável da conversa no instante que decidiu a
--    rodada (a resposta, o "resolvido", o fim da janela; a que espera, agora),
--    lido do histórico (`carbo_wa_atendimento_hist`). Sem histórico: quem
--    respondeu ou quem fechou. É isso que faz cada um ver só o que era DELE —
--    inclusive a perdida e a fechada sem resposta.
-- 3. ⚠️ Quem NÃO é gestor vê só o próprio (`p_pessoa` é ignorado); o gestor
--    escolhe a pessoa ou vê a célula inteira. A lista de atendentes é a EQUIPE
--    (`carbo_atend_e_atendente`): gestor e líder não entram nela.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`, nunca aborta.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── O cadastro: quais números são de ATENDIMENTO ─────────────────────────
do $cad$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'carbo_wa_numeros' and column_name = 'atendimento') then
    alter table public.carbo_wa_numeros add column atendimento boolean not null default false;
    -- SAC, CarboVAPT e Grupo Carbo. O CarboZé (`servico`) é o número dos
    -- disparos: depois do marco, quem escreve nele é mandado ao SAC.
    update public.carbo_wa_numeros set atendimento = true
     where funcao in ('sac', 'carbovapt', 'descarbonizacao');
  end if;
  comment on column public.carbo_wa_numeros.atendimento is
    'O número é de ATENDIMENTO: conta no painel da célula (carbo_atendimento_painel_celula). CADASTRO.';
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261227000000', 'carbo_wa_numeros.atendimento', true,
          (select string_agg(rotulo, ', ' order by ordem) from public.carbo_wa_numeros where atendimento));
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261227000000', 'carbo_wa_numeros.atendimento', false, sqlerrm);
end $cad$;

-- ── A função nova, gerada do texto vivo ──────────────────────────────────
do $gera$
declare
  v_fonte  regprocedure;
  v_def    text;
  v_novo   text;
  v_falhas text[] := '{}';
  t        record;
  v_n      int;
begin
  v_fonte := coalesce(to_regprocedure('public.carbo_atendimento_painel__nucleo(date,date,text)'),
                      to_regprocedure('public.carbo_atendimento_painel(date,date,text)'));
  if v_fonte is null then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261227000000', 'carbo_atendimento_painel_celula', false, 'painel atual não encontrado');
    return;
  end if;
  v_def := pg_get_functiondef(v_fonte);
  v_novo := v_def;

  -- (nome do trecho, regex, troca, quantas ocorrências se espera)
  for t in
    select * from (values
      ('cabeçalho',
       'FUNCTION public\.carbo_atendimento_painel(__nucleo)?\(p_de date, p_ate date, p_numero text DEFAULT NULL::text\)',
       'FUNCTION public.carbo_atendimento_painel_celula(p_de date, p_ate date, p_numero text DEFAULT NULL::text, p_pessoa text DEFAULT NULL::text)',
       1),
      ('declare',
       E'\ndeclare\n',
       E'\ndeclare\n  v_numeros  text[];\n  v_pessoa   text;\n  v_gestor   boolean;\n',
       1),
      ('quem e quais números',
       E'  select \\* into c from public\\.carbo_atendimento_config where id;\n',
       E'  select * into c from public.carbo_atendimento_config where id;\n'
       || E'  v_gestor := public.carbo_atendimento_gestor();\n'
       || E'  -- Quem não é gestor vê SÓ o próprio, sempre.\n'
       || E'  v_pessoa := case when v_gestor then nullif(p_pessoa, \'\') else auth.uid()::text end;\n'
       || E'  v_numeros := array(select n.phone_number_id from public.carbo_wa_numeros n\n'
       || E'                      where n.atendimento and (p_numero is null or n.phone_number_id = p_numero));\n',
       1),
      ('rodadas com dono',
       'select \* from public\.carbo_atendimento_rodadas\(v_ini - interval ''7 days'', p_numero\)',
       E'select x.* from (\n'
       || E'      select rr.*,\n'
       || E'             coalesce(dh.responsavel::text,\n'
       || E'                      case rr.desfecho when \'respondida\' then rr.resp_pessoa\n'
       || E'                                       when \'fechada_sem_resposta\' then rr.mark_por end) as dono\n'
       || E'        from public.carbo_atendimento_rodadas(v_ini - interval \'7 days\', p_numero) rr\n'
       || E'        left join lateral (\n'
       || E'          select h.responsavel from public.carbo_wa_atendimento_hist h\n'
       || E'           where h.numero_id = rr.numero_id and h.wa_id = rr.wa_id\n'
       || E'             and h.em <= case rr.desfecho when \'respondida\' then rr.respondido_em\n'
       || E'                                          when \'fechada_sem_resposta\' then rr.mark_em\n'
       || E'                                          when \'aguardando\' then now()\n'
       || E'                                          else least(now(), rr.ultimo_cliente_em + interval \'24 hours\') end\n'
       || E'           order by h.em desc limit 1) dh on true\n'
       || E'       where rr.numero_id = any (v_numeros)) x\n'
       || E'     where v_pessoa is null or x.dono = v_pessoa',
       1),
      ('filtro de número',
       '\(p_numero is null or (\w+)\.numero_id = p_numero\)',
       '(\1.numero_id = any (v_numeros))',
       7),
      ('mensagens da pessoa',
       '(     where m\.direcao = ''saida'' and \(m\.enviado_por is not null or m\.enviado_por_nome is not null\))',
       E'\\1\n       and (v_pessoa is null or m.enviado_por::text = v_pessoa)',
       1),
      ('resoluções da pessoa',
       '(     where h\.origem = ''tela'' and h\.marca and h\.em >= v_de and h\.em < v_fim)',
       E'\\1\n       and (v_pessoa is null or h.por::text = v_pessoa)',
       1),
      ('recados da pessoa',
       '(     where n\.apagada_em is null and n\.criado_em >= v_de and n\.criado_em < v_fim)',
       E'\\1\n       and (v_pessoa is null or n.autor::text = v_pessoa)',
       1),
      ('aguardando o cliente da pessoa',
       'where a\.status = ''aguardando'' and \(',
       'where a.status = ''aguardando'' and (v_pessoa is null or a.responsavel::text = v_pessoa) and (',
       1),
      ('em atendimento da pessoa',
       'where a\.status = ''em_atendimento'' and \(',
       'where a.status = ''em_atendimento'' and (v_pessoa is null or a.responsavel::text = v_pessoa) and (',
       1),
      ('quem aparece sem atividade: a equipe',
       'where ''carbo_atendimento'' = any \(coalesce\(pr\.allowed_interfaces, ''\{\}''\)\)',
       'where public.carbo_atend_e_atendente(pr.id)',
       1),
      ('lista de atendentes: só a equipe',
       'select p\.chave, max\(p\.nome\) as nome from pessoas p where p\.chave is not null group by p\.chave',
       'select p.chave, max(p.nome) as nome from pessoas p where p.chave is not null'
       || ' and (v_pessoa is null or p.chave = v_pessoa)'
       || ' and case when p.chave ~ ''^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'''
       || ' then public.carbo_atend_e_atendente(p.chave::uuid) else false end group by p.chave',
       1),
      ('só os números de atendimento',
       'from public\.carbo_wa_numeros n\), ''\[\]''::jsonb\),',
       'from public.carbo_wa_numeros n where n.atendimento), ''[]''::jsonb),',
       1),
      ('saída: modo, pessoa e equipe',
       '''gerado_em'', now\(\),',
       '''gerado_em'', now(), ''modo'', ''celula'', ''pessoa'', v_pessoa, ''gestor'', v_gestor,'
       || ' ''equipe'', case when v_gestor then coalesce((select jsonb_agg(jsonb_build_object(''id'', m.user_id, ''nome'', pr.full_name)'
       || ' order by pr.full_name) from public.carbo_atend_membros m join public.profiles pr on pr.id = m.user_id'
       || ' where m.ativo and m.papel = ''atendente''), ''[]''::jsonb) else ''[]''::jsonb end,',
       1)
    ) as x(nome, de, para, vezes)
  loop
    select count(*) into v_n from regexp_matches(v_novo, t.de, 'g');
    if v_n <> t.vezes then
      v_falhas := v_falhas || format('%s: esperava %s, achei %s', t.nome, t.vezes, v_n);
    else
      v_novo := regexp_replace(v_novo, t.de, t.para, 'g');
    end if;
  end loop;

  if cardinality(v_falhas) > 0 then
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261227000000', 'carbo_atendimento_painel_celula', false, array_to_string(v_falhas, ' · '));
    return;
  end if;

  execute v_novo;
  execute 'revoke execute on function public.carbo_atendimento_painel_celula(date, date, text, text) from anon, public';
  execute 'grant execute on function public.carbo_atendimento_painel_celula(date, date, text, text) to authenticated';
  execute $c$comment on function public.carbo_atendimento_painel_celula(date, date, text, text) is
    'Painel da célula (20261227): GERADO do texto vivo de carbo_atendimento_painel — só os números com atendimento, e por atendente (o dono da rodada). Mudou a regra do painel antigo? Gere esta de novo pela mesma migração.'$c$;
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261227000000', 'carbo_atendimento_painel_celula', true, 'gerada de ' || v_fonte::text);
exception when others then
  insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
  values ('20261227000000', 'carbo_atendimento_painel_celula', false, sqlerrm);
end $gera$;

notify pgrst, 'reload schema';
