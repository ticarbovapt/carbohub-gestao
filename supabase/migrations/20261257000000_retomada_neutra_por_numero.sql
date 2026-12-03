-- ═══════════════════════════════════════════════════════════════════════════
-- "Retomar atendimento": o modelo NEUTRO nos números que não são o CarboZé
-- (03/12/2026, dono do processo).
--
-- O `retomada_atendimento` diz "Aqui é do CarboZé 💚" — errado no CarboVAPT, no
-- SAC e no Grupo Carbo. O dono do processo criou `retomada_atendimento_neutro`
-- (MARKETING, pt_BR, variável `primeiro_nome`, botões "Podemos sim" / "Agora
-- não") nas DUAS contas, com o mesmo nome e o mesmo texto:
--
--   número                        conta (WABA)                 modelo
--   1255756280958635 CarboZé      1777955220017913 CarboZé     retomada_atendimento
--   1274076859132981 CarboVAPT    1777955220017913 CarboZé     retomada_atendimento_neutro
--   1347087218483622 CarboZé SAC  1777955220017913 CarboZé     retomada_atendimento_neutro
--   973490422516674  Grupo Carbo  865968932866347  Carboflix   retomada_atendimento_neutro
--
-- ⚠️ `numeros` (nulo = todos) diz em que número o botão aparece; a tela e o
--    `whatsapp-responder` filtram pela MESMA coluna. Quem diz se o modelo pode
--    sair pela conta do número continua sendo `carbo_wa_modelo_cabe`.
-- ⚠️ Os dois nascem PENDING no catálogo (`carbo_wa_modelos_meta`), um por
--    conta: enquanto a Meta não aprovar, o envio é RECUSADO dizendo isso. O
--    aviso de status do modelo (webhook) ou a releitura `whatsapp-meta?modelos=1`
--    os passa a APPROVED. `on conflict do nothing`: se a releitura já os trouxe,
--    o status dela vale.
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.carbo_wa_modelos_atendimento
  add column if not exists numeros text[];

comment on column public.carbo_wa_modelos_atendimento.numeros is
  'phone_number_id dos números em que o modelo aparece para quem atende. Nulo = todos. A conta (WABA) quem confere é carbo_wa_modelo_cabe.';

-- O de sempre fica só no CarboZé (é o único em que "Aqui é do CarboZé" é verdade).
update public.carbo_wa_modelos_atendimento
   set numeros = array['1255756280958635']
 where codigo = 'retomada';

insert into public.carbo_wa_modelos_atendimento
  (codigo, rotulo, meta_template_nome, meta_idioma, meta_variaveis, texto, comercial, ordem, numeros)
values (
  'retomada_neutro', 'Retomar atendimento', 'retomada_atendimento_neutro', 'pt_BR',
  -- Sem nome na conversa a Meta recusa parâmetro vazio: sai "Oi, cliente!".
  '[{"nome": "primeiro_nome", "de": "primeiro_nome", "fallback": "cliente"}]'::jsonb,
  E'Oi, {{primeiro_nome}}! Tudo bem?\n\nSeu atendimento ficou em aberto por aqui. Podemos continuar agora?',
  true, 1,
  array['1274076859132981', '1347087218483622', '973490422516674']
)
on conflict (codigo) do update set
  rotulo = excluded.rotulo, meta_template_nome = excluded.meta_template_nome,
  meta_idioma = excluded.meta_idioma, meta_variaveis = excluded.meta_variaveis,
  texto = excluded.texto, comercial = excluded.comercial, ordem = excluded.ordem,
  numeros = excluded.numeros, ativo = true;

-- O modelo existe nas DUAS contas (é por conta que a Meta aprova).
insert into public.carbo_wa_modelos_meta (waba_id, nome, idioma, categoria, status, texto, tem_variaveis)
select w.waba, 'retomada_atendimento_neutro', 'pt_BR', 'MARKETING', 'PENDING',
       E'Oi, {{primeiro_nome}}! Tudo bem?\n\nSeu atendimento ficou em aberto por aqui. Podemos continuar agora?',
       true
  from (values ('1777955220017913'), ('865968932866347')) as w(waba)
on conflict (waba_id, nome, idioma) do nothing;

-- Conferência (SQL Editor):
--   select codigo, meta_template_nome, numeros, ativo
--     from public.carbo_wa_modelos_atendimento order by ordem, codigo;
--   select waba_id, nome, status from public.carbo_wa_modelos_meta
--    where nome like 'retomada_atendimento%' order by nome, waba_id;
--   select n.rotulo, public.carbo_wa_modelo_cabe(n.phone_number_id, 'retomada_atendimento_neutro') as neutro
--     from public.carbo_wa_numeros n where n.ativo order by n.ordem;
--   esperado depois da aprovação: neutro nulo (= pode) em CarboVAPT, SAC e Grupo Carbo.
