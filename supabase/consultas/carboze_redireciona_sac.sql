-- ═══════════════════════════════════════════════════════════════════════════
-- Número CarboZé (disparos) → SAC: conferir, ligar e acompanhar (20261214)
-- Roda no SQL Editor, UM bloco por vez.
-- ═══════════════════════════════════════════════════════════════════════════

-- BLOCO 1 — a migração entrou? ESPERADO: uma linha ok = true
-- ("automatico com marca = false") e o cadastro com ativo = false.
select feito_em, ok, detalhe from public.carbo_migracao_log where migracao = '20261214000000';
select numero_id, para_numero_id, ativo, intervalo, oferta_dias, texto
  from public.carbo_wa_redirecionamento;


-- BLOCO 2 — LIGAR. `{nome}` vira ", Maria" (ou some, sem nome) e `{link}` o
-- link do SAC. Para trocar o texto, edite só a linha do texto.
update public.carbo_wa_redirecionamento
   set ativo = true,
       texto = 'Oi{nome}! Este número é só para os avisos automáticos dos seus pedidos 📦' || E'\n\n'
            || 'Para dúvidas, reclamações ou qualquer ajuda, fale com o nosso SAC — lá uma pessoa do nosso time te atende:' || E'\n'
            || '{link}',
       atualizado_em = now()
 where numero_id = '1255756280958635';


-- BLOCO 3 — acompanhar. `erro` preenchido = a Meta recusou (o texto diz por quê).
select e.decidido_em at time zone 'America/Sao_Paulo' as quando, e.wa_id,
       e.wamid_resposta is not null as enviado, e.erro
  from public.carbo_wa_redirecionamento_envios e
 order by e.decidido_em desc
 limit 50;


-- DESLIGAR (se precisar):
-- update public.carbo_wa_redirecionamento set ativo = false where numero_id = '1255756280958635';
