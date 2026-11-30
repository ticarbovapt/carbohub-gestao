-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_oauth_states — o `state` das integrações por OAuth (30/11/2026)
--
-- Auditoria de segurança das edge functions: `bling-auth`, `bling2-auth`,
-- `nuvemshop-auth`, `shopee-auth`, `melhor-envio-auth` e `amazon-auth`
-- aceitavam o retorno do OAuth sem conferir `state` — quem autorizasse o app
-- com a conta DELE substituía a integração da empresa pela dele.
--
-- Hoje o início exige gente logada com a flag do app e grava aqui um `state`
-- aleatório; o retorno só vale com um `state` desta tabela, do MESMO provedor,
-- dentro de 15 min e uma vez só (`_shared/oauthPortao.ts`). Molde da
-- `ml_oauth_states` (20260987), que continua sendo a do Mercado Livre.
--
-- ⚠️ RLS ligada e NENHUMA policy, de propósito: só a service role (as edge
-- functions) lê e escreve. Um `state` visível a outro usuário permitiria
-- completar a autorização de outra pessoa.
-- ⚠️ `provedor` é texto SEM CHECK: provedor novo não pede migração, e valor
-- errado só faz o retorno ser recusado (o lado seguro).
-- Idempotente: pode rodar de novo.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.carbo_oauth_states (
  state      text primary key,
  provedor   text not null,
  -- quem iniciou (o retorno do Bling, que cai numa tela logada, confere que é a
  -- MESMA pessoa); nulo só se um dia houver início por máquina.
  user_id    uuid,
  -- opções do início, ex. {"trocar_loja": true}
  dados      jsonb not null default '{}'::jsonb,
  criado_em  timestamptz not null default now(),
  expira_em  timestamptz not null default now() + interval '15 minutes',
  -- ⚠️ USO ÚNICO: preenchido no instante em que o retorno o consome.
  usado_em   timestamptz
);

comment on table public.carbo_oauth_states is
  'State do OAuth das integrações (Bling 1/2, Nuvemshop, Shopee, Melhor Envio, Amazon): aleatório, gravado por quem INICIOU (logado, com a flag do app), válido 15 min e de USO ÚNICO. Sem policy: só as edge functions (service role) leem e escrevem. Ver supabase/functions/_shared/oauthPortao.ts.';

create index if not exists idx_carbo_oauth_states_pendente
  on public.carbo_oauth_states (provedor, criado_em desc)
  where usado_em is null;

create index if not exists idx_carbo_oauth_states_expira
  on public.carbo_oauth_states (expira_em);

alter table public.carbo_oauth_states enable row level security;

-- ⚠️ Os default privileges do Supabase concedem tabela nova a anon e
-- authenticated. A RLS sem policy já fecha; o revoke fecha a segunda porta.
revoke all on table public.carbo_oauth_states from anon, authenticated, public;
grant select, insert, update, delete on table public.carbo_oauth_states to service_role;
