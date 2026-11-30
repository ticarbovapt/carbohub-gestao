-- ═══════════════════════════════════════════════════════════════════════════
-- SEGURANÇA — cada um só lê e grava o que o APP DELE usa (30/11/2026)
--
-- Pedido do dono do processo: "não tem regras para quem é flegado no admin
-- para ter acesso ao finanças fazer isso? preciso que corrija e faça uma
-- varredura completa".
--
-- O QUE ESTAVA ABERTO (medido no código e nas migrações):
--   1. TABELAS: a rodada 2a (20261078) trocou 258 regras `true` por
--      `carbo_e_time_interno()` — "qualquer pessoa da empresa". A 2b (20261079)
--      apertou só 10 tabelas de Finanças. O resto (estoque, compras, produção,
--      espelhos do Bling, contas da filial, boletos, reembolsos, NFS-e, quadros,
--      WhatsApp…) segue legível e GRAVÁVEL por qualquer interno, de qualquer
--      app, pelo PostgREST — sem tela nenhuma, só com o token do login.
--   2. FUNÇÕES: 46 funções SECURITY DEFINER (rodam como dono, passam por cima
--      da RLS) chamadas pelas telas NÃO conferem quem chama — os painéis do
--      Finanças (`fin_*`), a comissão de todos os vendedores, a lista inteira de
--      perfis, a busca de clientes… E `authenticated` inclui lojista,
--      frentista, microdistribuidor e licenciado (o login é um só).
--
-- A REGRA, a mesma para tabela e função:
--   quem tem a FLAG de um app que USA aquilo no código.
-- "Usa" é MEDIDO, não suposto: um script segue os imports a partir do
-- `main.tsx` de cada app (código morto não conta) e lista todo nome de
-- tabela/visão/função que aparece em texto no código alcançável — o
-- `.from("x")`, o `.rpc("x")`, o embed `"*, carboze_orders(id)"` e o
-- `table: "x"` do Realtime. É a tabela `carbo_seg_uso`.
--
-- E o banco completa o que o código não vê (`carbo_seg_calcular`): quem lê a
-- visão `security_invoker` V precisa das tabelas de V; quem chama a função
-- SECURITY INVOKER F precisa do que F lê; quem grava em T dispara os gatilhos
-- de T; e a regra de T que consulta a tabela U exige U. Tudo isso por grafo,
-- até parar de crescer. Função SECURITY DEFINER corta o caminho para TABELA
-- (ela lê como dono), mas não para FUNÇÃO (a guarda de uma função chamada lá
-- dentro ainda olha o usuário).
--
-- O QUE NÃO SE MEXE, de propósito:
--   • tabela/função que um PORTAL usa (Portal de Vendas, md, Academy,
--     Licenciados, Hub): não sei quem do time entra por lá — fica como está;
--   • função usada por edge function (pode chamar com o token do usuário);
--   • função usada dentro de regra de tabela, gatilho, valor padrão ou CHECK:
--     ela roda para todo mundo que toca a tabela;
--   • tabela que o código usa em TODOS os apps internos (não há o que apertar);
--   • tudo cujo nome não aparece em nenhuma migração dos 4 repositórios
--     (criado pelo painel: não sei o que é, não adivinho);
--   • regra que não é `carbo_e_time_interno()` (a do "dono da linha", a de
--     gestor, a do portal) — só esse pedaço é trocado, então nunca alarga.
--
-- ⚠️ ESTA MIGRAÇÃO NÃO APLICA NADA. Ela cria o mapa, CALCULA o plano e faz um
-- ENSAIO completo da aplicação (cada ALTER POLICY, cada troca de função) dentro
-- de um bloco que é DESFEITO no fim — se alguma troca não funcionar, a
-- migração falha e nada muda. A aplicação de verdade é a 20261209, depois de
-- você ler o plano e a lista de quem perde acesso
-- (`supabase/consultas/seguranca_acesso_por_app.sql`).
--
-- Volta: `select public.carbo_seg_desfazer();` devolve cada regra e cada
-- função ao que eram (o antes fica em `carbo_seg_aplicado`).
-- ═══════════════════════════════════════════════════════════════════════════


-- ── A guarda das funções ────────────────────────────────────────────────────
-- Passa: sem requisição (cron, SQL Editor, gatilho de máquina) e service role
-- (edge functions). Senão exige uma das flags (ou admin, pela carbo_tem_app).
-- RECUSA FALA (42501), nunca devolve vazio: "falha vira nada" é a doença do repo.
create or replace function public.carbo_exige_app(p_flags text[])
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role');
begin
  if v_role is null or v_role = 'service_role' then
    return true;
  end if;
  if public.carbo_tem_app(p_flags) then
    return true;
  end if;
  raise exception 'Sem permissão: esta informação é de outro app (precisa de: %).',
    array_to_string(p_flags, ', ') using errcode = '42501';
end $$;
grant execute on function public.carbo_exige_app(text[]) to authenticated, service_role;
revoke execute on function public.carbo_exige_app(text[]) from anon, public;


-- ── As tabelas do mapa (sem policy, sem grant: só o dono lê) ────────────────
create table if not exists public.carbo_seg_apps (
  app     text primary key,
  flags   text[],              -- nulo = portal/edge: o que ele usa fica como está
  externo boolean not null default false
);
create table if not exists public.carbo_seg_uso (
  app  text not null,
  nome text not null,
  primary key (app, nome)
);
create table if not exists public.carbo_seg_conhecidos (nome text primary key);
create table if not exists public.carbo_seg_arestas (
  de_tipo char(1) not null, de_oid oid not null,
  para_tipo char(1) not null, para_oid oid not null,
  cruza_dono boolean not null,
  origem text not null
);
create table if not exists public.carbo_seg_alcance (
  app text not null, tipo char(1) not null, oid oid not null, sob_dono boolean not null
);
create table if not exists public.carbo_seg_plano_tabelas (
  tabela text primary key, apps text[], flags text[], acao text not null, motivo text,
  calculado_em timestamptz not null default now()
);
create table if not exists public.carbo_seg_plano_funcoes (
  fn_oid oid primary key, assinatura text not null, apps text[], flags text[],
  acao text not null, motivo text,
  calculado_em timestamptz not null default now()
);
create table if not exists public.carbo_seg_aplicado (
  id bigserial primary key,
  feito_em timestamptz not null default now(),
  tipo text not null,                 -- 'regra' | 'funcao' | 'revogada'
  objeto text not null,
  antes jsonb not null,
  desfeito_em timestamptz
);
do $$
declare t text;
begin
  foreach t in array array['carbo_seg_apps','carbo_seg_uso','carbo_seg_conhecidos','carbo_seg_arestas',
                           'carbo_seg_alcance','carbo_seg_plano_tabelas','carbo_seg_plano_funcoes','carbo_seg_aplicado'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
create index if not exists carbo_seg_arestas_de on public.carbo_seg_arestas (de_tipo, de_oid);


-- ── Os apps e as flags ──────────────────────────────────────────────────────
-- A raiz (controle) entra pela flag `carbo_ops` — a mesma que a 20261079 usou.
insert into public.carbo_seg_apps(app, flags, externo) values
  ('admin',       array['carbo_admin'],       false),
  ('atendimento', array['carbo_atendimento'], false),
  ('crm',         array['carbo_crm'],         false),
  ('financas',    array['carbo_financas'],    false),
  ('mkt',         array['carbo_mkt'],         false),
  ('ops',         array['carbo_ops_app'],     false),
  ('prevendas',   array['carbo_prevendas'],   false),
  ('ti',          array['carbo_ti'],          false),
  ('raiz',        array['carbo_ops'],         false),
  ('lojas',       null, true),
  ('md',          null, true),
  ('academy',     null, true),
  ('licenciados', null, true),
  ('hub',         null, true),
  ('edge',        null, true)
on conflict (app) do update set flags = excluded.flags, externo = excluded.externo;
