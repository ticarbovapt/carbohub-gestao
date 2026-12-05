-- ═══════════════════════════════════════════════════════════════════════════
-- Conversas — carregar o histórico de ANTES da janela de 30 dias (05/12/2026)
--
-- Pedido do dono do processo: a lista abre com os últimos 30 dias (rápida, e
-- isso NÃO muda), mas deve dar para carregar as conversas mais antigas, se a
-- pessoa quiser — os disparos começaram há uns 3 meses e a lista acabava em
-- novembro.
--
-- `carbo_wa_caixa_antigas(numero, dias, antes, antes_wa, limite, responsavel,
-- tag, etapa)`: as conversas do número cuja última mensagem é ANTERIOR à
-- janela, em páginas pela ordem (ultima_em desc, wa_id) — `antes`/`antes_wa`
-- são a última linha da página anterior (keyset: página 10 custa o mesmo que
-- a 1ª). Devolve `{total, itens}` no MESMO formato de item da
-- `carbo_wa_caixa_v2`, todas como `ativa = false`.
--
-- ⚠️ Função NOVA de propósito: a `carbo_wa_caixa_v2` (ou o núcleo dela) não é
-- tocada — é ela que faz a tela abrir rápido, e o texto vivo dela já difere do
-- repositório.
-- ⚠️ `total` conta o histórico inteiro de antes da janela (com os filtros).
-- ⚠️ Guarda: `carbo_e_time_interno()`, como a caixa.
-- ESPERADO: "Success. No rows returned".
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.carbo_wa_caixa_antigas(
  p_numero_id text,
  p_dias int default 30,
  p_antes timestamptz default null,
  p_antes_wa text default null,
  p_limite int default 300,
  p_responsavel uuid default null,
  p_tag uuid default null,
  p_etapa text default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  with corte as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120))) as ate
  ), base as (
    select r.*, c.nome as nome_whatsapp, c.last_inbound_at,
           a.status as at_status, a.desde as at_desde, a.responsavel, a.responsavel_nome
      from public.carbo_wa_resumo r
      cross join corte k
      left join public.carbo_wa_contatos c on c.numero_id = r.numero_id and c.wa_id = r.wa_id
      left join public.carbo_wa_atendimento a on a.numero_id = r.numero_id and a.wa_id = r.wa_id
     where (select public.carbo_e_time_interno())
       and r.numero_id = p_numero_id
       and r.ultima_em < k.ate
       and (p_responsavel is null or a.responsavel = p_responsavel)
       and (p_etapa is null or r.sobre_a_etapa = p_etapa)
       and (p_tag is null or exists (select 1 from public.carbo_wa_conversa_tag ct
                                      where ct.numero_id = r.numero_id and ct.wa_id = r.wa_id
                                        and ct.tag_id = p_tag))
  ), pagina as (
    select b.* from base b
     where p_antes is null
        or b.ultima_em < p_antes
        or (b.ultima_em = p_antes and b.wa_id < coalesce(p_antes_wa, ''))
     order by b.ultima_em desc, b.wa_id desc
     limit greatest(1, least(coalesce(p_limite, 300), 1000))
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'wa_id', l.wa_id, 'numero_id', l.numero_id,
               'ultima_em', l.ultima_em, 'ultima_wamid', l.ultima_wamid, 'ultima_texto', l.ultima_texto,
               'ultima_tipo', l.ultima_tipo, 'ultima_direcao', l.ultima_direcao,
               'ultima_entrada_em', l.ultima_entrada_em, 'ultima_resposta_em', l.ultima_resposta_em,
               'pendentes_em', l.pendentes_em, 'pendentes_pede_em', l.pendentes_pede_em,
               'ultima_pendente_texto', l.ultima_pendente_texto,
               'bling_id', l.bling_id, 'sobre_a_etapa', l.sobre_a_etapa, 'vinculo_exato', l.vinculo_exato,
               'cliente_pedido', l.cliente_pedido, 'nome_whatsapp', l.nome_whatsapp,
               'last_inbound_at', l.last_inbound_at,
               'at_status', l.at_status, 'at_desde', l.at_desde,
               'responsavel', l.responsavel, 'responsavel_nome', l.responsavel_nome,
               'ativa', false,
               'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'cor', t.cor) order by t.nome)
                                   from public.carbo_wa_conversa_tag ct
                                   join public.carbo_wa_tags t on t.id = ct.tag_id and t.ativo is not false
                                  where ct.numero_id = l.numero_id and ct.wa_id = l.wa_id), '[]'::jsonb))
             order by l.ultima_em desc, l.wa_id desc)
        from pagina l), '[]'::jsonb)
  );
$fn$;

revoke execute on function public.carbo_wa_caixa_antigas(text, int, timestamptz, text, int, uuid, uuid, text) from anon, public;
grant execute on function public.carbo_wa_caixa_antigas(text, int, timestamptz, text, int, uuid, uuid, text) to authenticated, service_role;

comment on function public.carbo_wa_caixa_antigas(text, int, timestamptz, text, int, uuid, uuid, text) is
  'Conversas do número ANTERIORES à janela da caixa (p_dias), em páginas por (ultima_em desc, wa_id): o "Carregar conversas anteriores" das Conversas. Mesmo formato de item da carbo_wa_caixa_v2, todas ativa=false (20261261).';

notify pgrst, 'reload schema';
