-- ─────────────────────────────────────────────────────────────────────────────
-- Transcrição dos áudios do WhatsApp (20261337) — conferir, ligar, acompanhar.
-- Rode UM BLOCO POR VEZ: o SQL Editor mostra só o resultado do último comando.
--
-- Antes de ligar: a chave do serviço de transcrição tem de estar em
-- Supabase → Edge Functions → Secrets, com o nome OPENAI_API_KEY.
-- ─────────────────────────────────────────────────────────────────────────────

-- A CHAVE fica em Supabase › Edge Functions › Secrets, nunca aqui:
--   sem custo   GROQ_API_KEY     (console.groq.com › API Keys; plano gratuito, com teto por hora e por dia)
--   paga        OPENAI_API_KEY   (platform.openai.com; cobra por minuto de áudio)
-- Com as duas cadastradas, o secret TRANSCRICAO_SERVICO (groq ou openai) escolhe.

-- BLOCO 1 — a migração entrou? Esperado: ok = true, "agendado";
-- ativo = false (nasce desligada).
select l.ok, l.detalhe, l.feito_em, c.ativo, c.inicio_em, c.limite_dia
  from public.carbo_wa_transcricao_config c
  left join public.carbo_migracao_log l on l.migracao = '20261337'
 where c.id;

-- BLOCO 2 — LIGAR. Só os áudios que chegarem DAQUI EM DIANTE são transcritos
-- sozinhos; os antigos ficam com o botão "Transcrever" na conversa.
-- Esperado: uma linha com ativo = true.
update public.carbo_wa_transcricao_config
   set ativo = true, inicio_em = now(), atualizado_em = now()
 where id
returning ativo, inicio_em, limite_dia;

-- BLOCO 3 — como está indo: quantos por situação, hoje e no total.
-- "falhou" com o mesmo erro em vários = olhar o BLOCO 4.
select status,
       count(*) filter (where tentado_em >= (date_trunc('day', now() at time zone 'America/Sao_Paulo')
                                             at time zone 'America/Sao_Paulo')) as hoje,
       count(*) as total,
       max(tentado_em) as ultima,
       (array_agg(erro order by tentado_em desc) filter (where erro is not null))[1] as ultimo_erro
  from public.carbo_wa_transcricoes
 group by status
 order by status;

-- BLOCO 4 — o que o robô respondeu nas últimas rodadas.
-- `parou` preenchido = problema na conta do serviço (chave recusada, sem saldo).
-- `desligado` = a chave não está nos Secrets.
select r.created, r.status_code,
       r.content::jsonb ->> 'fila' as fila,
       r.content::jsonb ->> 'feitos' as feitos,
       r.content::jsonb ->> 'sem_fala' as sem_fala,
       r.content::jsonb ->> 'falharam' as falharam,
       r.content::jsonb ->> 'tentar' as tentar,
       r.content::jsonb ->> 'parou' as parou,
       r.content::jsonb ->> 'desligado' as desligado,
       r.error_msg
  from net._http_response r
 where r.content like '%whatsapp-transcrever%'
 order by r.created desc
 limit 12;

-- BLOCO 5 — as últimas transcrições (para ler se o texto faz sentido).
select t.feito_em, t.status, left(t.texto, 160) as texto, t.erro, t.tentativas
  from public.carbo_wa_transcricoes t
 order by coalesce(t.feito_em, t.tentado_em) desc nulls last
 limit 15;

-- BLOCO 6 — DESLIGAR (os textos já feitos continuam aparecendo).
-- update public.carbo_wa_transcricao_config set ativo = false, atualizado_em = now() where id;

-- BLOCO 7 — mudar o teto de áudios por dia (padrão 400).
-- update public.carbo_wa_transcricao_config set limite_dia = 400 where id;

-- BLOCO 8 — tudo numa linha: está ligada, quantos áudios chegaram desde então,
-- quantos têm texto, e o que o robô respondeu por último.
-- `ultima_resposta_do_robo` com "desligado" = a chave não está nos Secrets;
-- com "parou" = a chave foi recusada ou a conta está sem saldo.
select c.ativo,
       (select count(*) from public.carbo_wa_mensagens m
         where m.direcao = 'entrada' and m.tipo in ('audio', 'voice', 'ptt')
           and m.midia_id is not null and m.ocorrido_em >= c.inicio_em) as audios_que_chegaram,
       (select count(*) from public.carbo_wa_transcricoes t where t.status = 'feito') as transcritos,
       (select count(*) from public.carbo_wa_transcricoes t where t.status = 'pendente') as esperando,
       (select count(*) from public.carbo_wa_transcricoes t where t.status = 'falhou') as falharam,
       (select left(t.erro, 200) from public.carbo_wa_transcricoes t
         where t.erro is not null order by t.tentado_em desc limit 1) as ultimo_erro,
       (select left(r.content, 300) from net._http_response r
         where r.content like '%whatsapp-transcrever%' order by r.created desc limit 1) as ultima_resposta_do_robo
  from public.carbo_wa_transcricao_config c
 where c.id;
