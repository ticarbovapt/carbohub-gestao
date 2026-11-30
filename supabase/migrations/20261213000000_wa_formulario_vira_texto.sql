-- ═══════════════════════════════════════════════════════════════════════════
-- Resposta de FORMULÁRIO da Meta (interactive.nfm_reply) passa a ter texto
-- (30/11/2026)
--
-- O webhook só lia `button_reply`/`list_reply` do tipo `interactive`; o
-- formulário (WhatsApp Flow, o dos anúncios "clique para o WhatsApp") chegava
-- com texto nulo e a conversa mostrava "Mensagem do tipo interactive — a tela
-- ainda não sabe mostrar". O webhook novo (`textoDoFormulario`, em
-- `_shared/metaWebhook.ts`) resolve o que chegar daqui em diante; esta
-- migração preenche o que JÁ chegou, com a MESMA regra: cada campo do
-- `response_json` vira "campo: valor" (sem o `flow_token`), e sem campo
-- legível fica o `body`.
--
-- ⚠️ Só preenche texto NULO — nunca reescreve. Linha que não se lê fica como
-- estava. Tolerante: falha AVISA em `carbo_migracao_log` e segue.
-- ⚠️ O gatilho do resumo da conversa (20261187) recalcula as tocadas.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

do $$
declare
  r      record;
  v      jsonb;
  v_txt  text;
  v_n    int := 0;
  v_nada int := 0;
begin
  begin
    for r in
      select m.wamid, m.payload -> 'interactive' -> 'nfm_reply' as nfm
        from public.carbo_wa_mensagens m
       where m.tipo = 'interactive'
         and m.texto is null
         and (m.payload -> 'interactive') ? 'nfm_reply'
    loop
      v_txt := null;
      begin
        v := case when jsonb_typeof(r.nfm -> 'response_json') = 'string'
                  then (r.nfm ->> 'response_json')::jsonb
                  else r.nfm -> 'response_json' end;
        select string_agg(
                 replace(t.k, '_', ' ') || ': ' ||
                 case jsonb_typeof(t.val)
                   when 'array'  then (select string_agg(x, ', ') from jsonb_array_elements_text(t.val) x)
                   when 'string' then t.val #>> '{}'
                   else t.val::text
                 end, E'\n')
          into v_txt
          from jsonb_each(v) as t(k, val)
         where t.k <> 'flow_token'
           and coalesce(t.val #>> '{}', '') <> '';
      exception when others then
        v_txt := null;   -- response_json malformado: cai no body
      end;
      v_txt := coalesce(nullif(v_txt, ''), nullif(btrim(r.nfm ->> 'body'), ''));
      if v_txt is null then
        v_nada := v_nada + 1;
        continue;
      end if;
      update public.carbo_wa_mensagens set texto = v_txt
       where wamid = r.wamid and texto is null;
      v_n := v_n + 1;
    end loop;

    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261213000000', 'carbo_wa_mensagens.texto (nfm_reply)', true,
            v_n || ' preenchida(s) · ' || v_nada || ' sem nada legível');
  exception when others then
    raise warning 'formulário da Meta não foi preenchido: %', sqlerrm;
    insert into public.carbo_migracao_log(migracao, alvo, ok, detalhe)
    values ('20261213000000', 'carbo_wa_mensagens.texto (nfm_reply)', false, sqlstate || ' · ' || sqlerrm);
  end;
end $$;
