-- ═══════════════════════════════════════════════════════════════════════════
-- Etiquetas que faziam falta no atendimento (pedido do Atendimento, 10/12/2026)
--
-- Os casos que não cabiam nas etiquetas da 20261255:
--   problema   Não coletado (LogHouse) — o atraso é nosso, não da transportadora
--              Entrega não reconhecida — consta entregue e o cliente não recebeu (acareação)
--              Endereço incorreto      — a transportadora devolve por número/endereço faltando
--              Embalagem violada       — chamado próprio no Melhor Envio
--              Compra adicional sem querer — upsell (Regra 1), antes caía em Arrependimento
--   andamento  Aguardando cliente (fotos, endereço, escolha, CPF) · Aguardando decisão
--              (Lucas) · Devolução pendente · Chamado ME aberto
--   resolucao  Devolução recebida (fecha "Devolução pendente")
--   venda      grupo NOVO, azul: Comercial – Anderson · PDV indicado · Brinde/compensação
--
-- ⚠️ Etiqueta do time com o MESMO nome (sem acento/caixa) é PROMOVIDA ao
--    catálogo: mesmo id, as conversas que já a tinham continuam com ela, e o
--    nome passa a ter a grafia do catálogo.
-- ⚠️ Tolerante: o que não der certo vai a `carbo_migracao_log`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_migracao_log (
  feito_em  timestamptz not null default now(),
  migracao  text not null,
  alvo      text not null,
  ok        boolean not null,
  detalhe   text
);

-- ── 1. O grupo "venda" entra no CHECK ─────────────────────────────────────
alter table public.carbo_wa_tags drop constraint if exists carbo_wa_tags_grupo_valido;
alter table public.carbo_wa_tags
  add constraint carbo_wa_tags_grupo_valido
  check (grupo is null or grupo in ('problema','andamento','resolucao','venda'));

comment on column public.carbo_wa_tags.grupo is
  'problema (o que aconteceu) · andamento (o que falta / esperando quem) · resolucao (como terminou) · venda (comercial, PDV, brinde). Nulo = criada pelo time.';

-- ── 2. As etiquetas novas ─────────────────────────────────────────────────
insert into public.carbo_wa_tags (nome, cor, padrao, grupo)
values
  ('Não coletado (LogHouse)',      'vermelho', true, 'problema'),
  ('Entrega não reconhecida',      'vermelho', true, 'problema'),
  ('Endereço incorreto',           'vermelho', true, 'problema'),
  ('Embalagem violada',            'vermelho', true, 'problema'),
  ('Compra adicional sem querer',  'vermelho', true, 'problema'),
  ('Aguardando cliente',           'ambar',    true, 'andamento'),
  ('Aguardando decisão (Lucas)',   'ambar',    true, 'andamento'),
  ('Devolução pendente',           'ambar',    true, 'andamento'),
  ('Chamado ME aberto',            'ambar',    true, 'andamento'),
  ('Devolução recebida',           'verde',    true, 'resolucao'),
  ('Comercial – Anderson',         'azul',     true, 'venda'),
  ('PDV indicado',                 'azul',     true, 'venda'),
  ('Brinde/compensação',           'azul',     true, 'venda')
on conflict ((lower(btrim(nome)))) do update
  set padrao = true, ativo = true,
      nome   = excluded.nome,
      grupo  = excluded.grupo,
      cor    = excluded.cor;

-- ── 3. O par: "Devolução recebida" fecha "Devolução pendente" ─────────────
update public.carbo_wa_tags f
   set encerra = p.id
  from public.carbo_wa_tags p
 where lower(btrim(f.nome)) = lower('Devolução recebida')
   and lower(btrim(p.nome)) = lower('Devolução pendente');

insert into public.carbo_migracao_log (migracao, alvo, ok, detalhe)
select '20261271000000', '(total)', true,
       format('padrão: %s problema · %s andamento · %s resolução · %s venda',
              count(*) filter (where grupo = 'problema'),
              count(*) filter (where grupo = 'andamento'),
              count(*) filter (where grupo = 'resolucao'),
              count(*) filter (where grupo = 'venda'))
  from public.carbo_wa_tags where padrao and ativo;
