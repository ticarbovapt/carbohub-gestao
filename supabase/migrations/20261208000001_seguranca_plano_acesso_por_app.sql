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


-- ── Os nomes que as migrações dos 4 repositórios criam (o que está fora disto não é tocado) ──
truncate public.carbo_seg_conhecidos;
insert into public.carbo_seg_conhecidos(nome) select unnest(array[
  '_seed_org_member', '_sonda_tmp', 'academy_acessos', 'academy_acessos_fila', 'academy_aprovado',
  'academy_atribuicoes', 'academy_atribuir', 'academy_aulas', 'academy_avisar_quem_pediu',
  'academy_avisar_ti_do_pedido', 'academy_casas', 'academy_certificado', 'academy_certificados',
  'academy_concluir_aula', 'academy_curso', 'academy_curso_da_aula', 'academy_curso_do_modulo',
  'academy_cursos', 'academy_decidir_acesso', 'academy_definir_arquivo', 'academy_definir_capa',
  'academy_e_carbo', 'academy_e_ti', 'academy_excluir_aula', 'academy_excluir_curso',
  'academy_excluir_modulo', 'academy_gestao_cursos', 'academy_manda', 'academy_meus_acessos',
  'academy_meus_cursos', 'academy_minha_casa', 'academy_modulos', 'academy_mover',
  'academy_pasta_da_aula', 'academy_pedir_acesso', 'academy_pode_gravar', 'academy_pode_ler',
  'academy_posso_editar_curso', 'academy_progresso', 'academy_progresso_equipe',
  'academy_progresso_geral', 'academy_registrar_progresso', 'academy_resolver_aviso_do_pedido',
  'academy_salvar_aula', 'academy_salvar_curso', 'academy_salvar_modulo', 'academy_so_licenciado',
  'academy_sou_publico', 'academy_status_curso', 'academy_toca_curso', 'academy_vejo_curso',
  'add_lead_activity', 'adjust_stock', 'admin_adjust_posto_stock', 'admin_adjust_stock',
  'admin_assign_carbo_account', 'admin_assign_posto_manager', 'admin_attendance_coverage',
  'admin_audit_feed', 'admin_cobertura_imports', 'admin_commission_by_seller',
  'admin_commission_detail', 'admin_conversion_summary', 'admin_create_internal_loja',
  'admin_create_micro_depot', 'admin_create_posto', 'admin_create_product', 'admin_create_rede',
  'admin_definir_local_maquina', 'admin_delete_member', 'admin_desfazer_import',
  'admin_estado_entregas', 'admin_estoque_alertas', 'admin_estoque_rede',
  'admin_get_closing_services', 'admin_get_commission', 'admin_get_conversion',
  'admin_get_global_kpis', 'admin_get_investor_commission', 'admin_get_licensees_kpis',
  'admin_get_licensees_timeseries', 'admin_get_loja_kpis', 'admin_get_loja_maquina_checks',
  'admin_get_loja_services_timeseries', 'admin_get_loja_stock_status', 'admin_get_mapa_maquinas',
  'admin_get_maquina_checks', 'admin_get_maquinas_overview', 'admin_get_porte_breakdown',
  'admin_get_porte_timeseries', 'admin_get_posto_stock', 'admin_get_ranking',
  'admin_get_supply_settings', 'admin_historico_imports', 'admin_import_attendance',
  'admin_importar_atendimentos', 'admin_importar_produtividade', 'admin_list_carbo_accounts',
  'admin_list_carbo_people', 'admin_list_commission_rates', 'admin_list_commission_unit_rates',
  'admin_list_low_stock', 'admin_list_micro_depots', 'admin_list_micros',
  'admin_list_posto_managers', 'admin_list_posto_prices', 'admin_list_posto_sellers',
  'admin_list_postos', 'admin_list_rede_prices', 'admin_list_redes', 'admin_list_stock_movements',
  'admin_list_users', 'admin_listar_entregas', 'admin_micro_prices', 'admin_multi_stock',
  'admin_periodos_importados', 'admin_purchase_suggestion', 'admin_register_maquina_check',
  'admin_register_service', 'admin_registrar_leituras', 'admin_remove_posto_manager',
  'admin_repair_login', 'admin_reset_password', 'admin_revoke_carbo_account',
  'admin_set_carbo_share_pct', 'admin_set_commission_rate', 'admin_set_commission_unit_rate',
  'admin_set_controls_stock', 'admin_set_loja_internal', 'admin_set_member_active',
  'admin_set_micro_default_enabled', 'admin_set_micro_suggested_price',
  'admin_set_micro_supervisor', 'admin_set_posto_price', 'admin_set_posto_stock',
  'admin_set_posto_suggested_price', 'admin_set_price', 'admin_set_product_enabled',
  'admin_set_rede_price', 'admin_set_supply_settings', 'admin_set_uses_os', 'admin_stock_coverage',
  'admin_stock_movement_summary', 'admin_update_member', 'admin_update_user',
  'admin_upsert_maquina', 'admin_vendas_importadas', 'ai_insights', 'alinhar_maquinas',
  'aplicar_movimento_de_estoque', 'app_settings', 'apply_production_stock_movements',
  'attach_os_to_service', 'attendances', 'aud_etiquetas', 'aud_expedicao', 'audit_logs',
  'avaliar_entregas_externas', 'b2b_leads', 'baixa_estoque_do_pedido', 'belongs_to_loja',
  'belongs_to_posto', 'bling2_bridge_cancelar_sem_nota', 'bling2_bridge_completar_entrega',
  'bling2_bridge_pedidos_faturados', 'bling2_contacts', 'bling2_contas_espelho_log',
  'bling2_contas_nao_apaga_pagamento', 'bling2_contas_pagar', 'bling2_contas_receber',
  'bling2_esteira', 'bling2_esteira_calc', 'bling2_faturamento_por_canal', 'bling2_frete_do_pedido',
  'bling2_integration', 'bling2_lojas', 'bling2_nf_e_valida', 'bling2_nfe', 'bling2_orders',
  'bling2_pedidos_compra', 'bling2_product_variations', 'bling2_products', 'bling2_sync_log',
  'bling2_vendedores', 'bling_bridge_stats', 'bling_contacts', 'bling_contas_espelho_log',
  'bling_contas_pagar', 'bling_contas_receber', 'bling_integration', 'bling_lojas',
  'bling_lojas_pendentes', 'bling_nfe', 'bling_orders', 'bling_products', 'bling_sync_log',
  'block_licenciado_internal_profile', 'block_self_privilege_change', 'bonificacao_pap', 'buckets',
  'calculate_licensee_level', 'call_accept', 'call_cancel', 'call_decline', 'call_end',
  'call_notify_on_ring', 'call_participants', 'call_post_event', 'call_post_event_group',
  'call_sessions', 'call_start', 'can_access_macro_flow', 'can_access_os', 'can_access_profile',
  'can_deactivate_user', 'can_execute_os_stage', 'can_grant_access_override', 'can_os_advance',
  'can_os_advance_to_stage', 'can_read_lojas', 'can_see_lead', 'can_use_os', 'can_validate_stage',
  'can_view_all_orders', 'canal_metas', 'cancel_service', 'capture_suprimentos_snapshot',
  'carbo_accounts', 'carbo_add_business_days', 'carbo_admin_name', 'carbo_ajustar_estoque',
  'carbo_alerta_estoque_caixa', 'carbo_alerta_estoque_caixa_rodar', 'carbo_alertar_parados',
  'carbo_all_profiles', 'carbo_atendimento_assunto_clientes', 'carbo_atendimento_assuntos',
  'carbo_atendimento_config', 'carbo_atendimento_config_definir', 'carbo_atendimento_gestor',
  'carbo_atendimento_painel', 'carbo_atendimento_painel_pode', 'carbo_atendimento_pessoa',
  'carbo_atendimento_rodadas', 'carbo_avisar_nf_invalida', 'carbo_aviso_venda_online',
  'carbo_aviso_venda_online_definir', 'carbo_aviso_venda_online_lista', 'carbo_backup_20261029',
  'carbo_backup_funcoes', 'carbo_backup_grants', 'carbo_backup_historico_migracoes',
  'carbo_backup_policies', 'carbo_backup_viewdef', 'carbo_bling2_nfe_releitura',
  'carbo_bling2_releitura', 'carbo_bling2_reler_nfe_sem_natureza',
  'carbo_bling2_reler_pedidos_sem_nf', 'carbo_bling_loja_e_online', 'carbo_bloqueados_acessos',
  'carbo_bloqueia_edicao_pos_nf', 'carbo_bloqueia_remessa_bonificacao', 'carbo_bonificacao_auto',
  'carbo_bonificacao_espelha_preco', 'carbo_bonificacao_gemeo', 'carbo_bridge_entrega_config',
  'carbo_brl', 'carbo_bug_calc_priority', 'carbo_bug_kind_label', 'carbo_bug_notify_assignee',
  'carbo_bug_notify_gestores', 'carbo_bug_notify_reporter', 'carbo_bug_on_assignee_change',
  'carbo_bug_on_status_change', 'carbo_bug_post_to_chat_ins', 'carbo_bug_post_to_chat_upd',
  'carbo_bug_reports', 'carbo_bug_set_priority', 'carbo_canal_estoque',
  'carbo_cancelamento_nao_ressuscita', 'carbo_carimbar_entregas', 'carbo_carrinho_config',
  'carbo_carrinho_horas_ate', 'carbo_carrinho_marcar_respostas', 'carbo_carrinho_nao_descompleta',
  'carbo_carrinho_pipeline', 'carbo_carrinho_quadro', 'carbo_carrinho_respostas',
  'carbo_cidade_alias', 'carbo_cidade_canonica', 'carbo_clientes_busca', 'carbo_comercial_name',
  'carbo_competencia_da_nf', 'carbo_competencia_suspeita', 'carbo_compute_prazos',
  'carbo_config_fiscal', 'carbo_convert_unit', 'carbo_count_business_days', 'carbo_ddl_estado',
  'carbo_ddl_log', 'carbo_ddl_origens_ok', 'carbo_ddl_registrar', 'carbo_ddl_vigiar',
  'carbo_decide_discount', 'carbo_decide_production', 'carbo_demanda_activities',
  'carbo_demanda_counts', 'carbo_departments', 'carbo_distribuir_meta', 'carbo_e_time_interno',
  'carbo_ecommerce_deduzir_estoque', 'carbo_ecommerce_estornar_estoque',
  'carbo_ecommerce_sku_resolve', 'carbo_ecommerce_unidades_exibidas', 'carbo_entrega_backfill',
  'carbo_entrega_bridge', 'carbo_entrega_bridge_cancelar', 'carbo_entrega_bridge_erros',
  'carbo_entrega_carimbo', 'carbo_entrega_futura_saldo', 'carbo_entrega_itens_reagente',
  'carbo_entrega_pendencias', 'carbo_entrega_trato', 'carbo_entrega_trato_hist',
  'carbo_entrega_trato_registrar', 'carbo_entregas_sem_fila', 'carbo_esteira_alarme',
  'carbo_esteira_alarme_fonte', 'carbo_esteira_alerta', 'carbo_esteira_atualizacao_log',
  'carbo_esteira_atualizar', 'carbo_esteira_calcular', 'carbo_esteira_cards',
  'carbo_esteira_estado', 'carbo_esteira_hash', 'carbo_esteira_hash_fonte', 'carbo_esteira_limite',
  'carbo_esteira_parados', 'carbo_esteira_pendentes', 'carbo_esteira_vigiar',
  'carbo_esteira_vigiar_fontes', 'carbo_estoque_consumo', 'carbo_estoque_ensaio',
  'carbo_estoque_vendedor_criar', 'carbo_estoques', 'carbo_faixa_preco', 'carbo_faturamento_busca',
  'carbo_fone_chave', 'carbo_foto_esteira', 'carbo_foto_esteira_restaurar',
  'carbo_foto_esteira_tirar', 'carbo_fulfill_config', 'carbo_fulfill_fila', 'carbo_fulfill_log',
  'carbo_functions', 'carbo_gerar_codigos_pedido', 'carbo_interface_e_interna', 'carbo_is_gestor',
  'carbo_is_ti', 'carbo_itens_para_estoque', 'carbo_licenciado_armazem', 'carbo_licenciado_estoque',
  'carbo_licenciado_estoque_meu', 'carbo_licenciado_recebimentos',
  'carbo_login_bloqueado_tentativas', 'carbo_mapa_vendas', 'carbo_md_name',
  'carbo_melhorenvio_conciliar', 'carbo_meta_acao', 'carbo_meta_ads_painel',
  'carbo_meta_ads_segmentos', 'carbo_minutos_uteis', 'carbo_movimento_ecommerce_card',
  'carbo_msg_config', 'carbo_msg_disparo', 'carbo_msg_disparo_entrada', 'carbo_msg_disparo_fila',
  'carbo_msg_envios', 'carbo_msg_fila', 'carbo_msg_fila_contar', 'carbo_msg_status_meta',
  'carbo_msg_status_rank', 'carbo_msg_templates', 'carbo_natureza_e_bonificacao',
  'carbo_natureza_sem_faturamento', 'carbo_naturezas_fiscais', 'carbo_nf_filial_desvincular',
  'carbo_nf_filial_sem_pedido', 'carbo_nf_filial_vincular', 'carbo_nf_invalida',
  'carbo_nf_reconferencia', 'carbo_nf_reconferir_vendas', 'carbo_nf_referencia_nota_nossa',
  'carbo_nf_sem_pedido', 'carbo_nf_valida', 'carbo_nfe_situacao_label', 'carbo_nfse_atualizar',
  'carbo_nfse_cnpj', 'carbo_nfse_dfe', 'carbo_nfse_emissao_concluir', 'carbo_nfse_emissao_preparar',
  'carbo_nfse_emissao_reservar', 'carbo_nfse_emissoes', 'carbo_nfse_evento_cancela',
  'carbo_nfse_eventos', 'carbo_nfse_eventos_mat', 'carbo_nfse_eventos_orfaos',
  'carbo_nfse_eventos_tipos', 'carbo_nfse_gravar_lote', 'carbo_nfse_notas', 'carbo_nfse_notas_mat',
  'carbo_nfse_saude', 'carbo_nfse_serie_contador', 'carbo_nfse_sync_log', 'carbo_nfse_txt',
  'carbo_nfse_ultimo_nsu', 'carbo_nfse_visao', 'carbo_nfse_visao_dados', 'carbo_nome_chave',
  'carbo_nome_curto', 'carbo_normaliza_cidade', 'carbo_nossos_cnpjs', 'carbo_notif_abas',
  'carbo_notif_config', 'carbo_notif_definir', 'carbo_notif_escolha', 'carbo_notif_painel',
  'carbo_notif_regra', 'carbo_notif_tipos', 'carbo_notificacao_push', 'carbo_notifications',
  'carbo_numeracao', 'carbo_numero_proximo', 'carbo_parcela_agendada_continua_agendada',
  'carbo_payt_carrinhos_sincronizar', 'carbo_pdv_backfill_candidatos', 'carbo_pdv_pedidos',
  'carbo_pdvs_painel', 'carbo_pdvs_serie_mensal', 'carbo_pedido_codigo', 'carbo_pedido_faturado',
  'carbo_pedido_sem_nota', 'carbo_pode_avisar_status', 'carbo_pode_editar_acesso',
  'carbo_pode_mexer_estoque', 'carbo_pode_ver_caixa', 'carbo_posvenda', 'carbo_posvenda_caso_abrir',
  'carbo_posvenda_caso_anotar', 'carbo_posvenda_caso_atribuir', 'carbo_posvenda_caso_dono',
  'carbo_posvenda_caso_encerrar', 'carbo_posvenda_caso_estado', 'carbo_posvenda_caso_hist',
  'carbo_posvenda_caso_responder', 'carbo_posvenda_caso_trato', 'carbo_posvenda_caso_voltar',
  'carbo_posvenda_casos', 'carbo_posvenda_do_cliente', 'carbo_posvenda_painel',
  'carbo_posvenda_reclamacoes', 'carbo_posvenda_reembolso_devolver',
  'carbo_posvenda_reembolso_pagar', 'carbo_posvenda_reembolso_solicitar',
  'carbo_posvenda_reembolsos', 'carbo_posvenda_reembolsos_lista', 'carbo_prazos_do_texto',
  'carbo_preco_faixa_criar', 'carbo_prevendas_gestor', 'carbo_prevendas_gestor_do_lead',
  'carbo_prevendas_repasses', 'carbo_prevendas_vendas', 'carbo_produto_alias',
  'carbo_produto_no_vender', 'carbo_profile_vendedor_estoque', 'carbo_pronta_entrega_after_insert',
  'carbo_pronta_entrega_deduzir', 'carbo_pronta_entrega_encerra',
  'carbo_pronta_entrega_virou_pronta', 'carbo_push_teste', 'carbo_rastreio_fila',
  'carbo_recompra_atualizacao_log', 'carbo_recompra_atualizar', 'carbo_recompra_base',
  'carbo_recompra_base_fluxo', 'carbo_recompra_calc', 'carbo_recompra_calcular',
  'carbo_recompra_config', 'carbo_recompra_definir_link', 'carbo_recompra_devido',
  'carbo_recompra_estado', 'carbo_recompra_fluxo_do_pedido', 'carbo_recompra_fluxos',
  'carbo_recompra_marcar_respostas', 'carbo_recompra_nova', 'carbo_recompra_pendentes',
  'carbo_recompra_pipeline', 'carbo_recompra_pipeline_ref_20261178', 'carbo_recompra_respostas',
  'carbo_recurrence_step', 'carbo_reg_mov_producao', 'carbo_reg_mov_venda',
  'carbo_registrar_tentativa_bloqueada', 'carbo_remessas_bonificacao_ignoradas',
  'carbo_resolve_discount_tier', 'carbo_revenda_vira_pdv', 'carbo_set_discount_approval',
  'carbo_set_product_price', 'carbo_set_production_approval', 'carbo_set_segmento_pdv',
  'carbo_share_pct', 'carbo_sincroniza_armazem', 'carbo_sincroniza_cancelamento',
  'carbo_status_aviso', 'carbo_status_aviso_touch', 'carbo_status_pela_plataforma',
  'carbo_status_sonda', 'carbo_status_sonda_faxina', 'carbo_status_ultimo', 'carbo_team_members',
  'carbo_tem_app', 'carbo_teto_atingido', 'carbo_teto_registrar', 'carbo_ti_ranking',
  'carbo_ti_time', 'carbo_time_interno_lista', 'carbo_transferencias', 'carbo_user_roles',
  'carbo_usuario_bloqueio_log', 'carbo_usuarios_bloqueados', 'carbo_venda_avisada',
  'carbo_venda_chave', 'carbo_vendas_busca', 'carbo_vendas_metrica', 'carbo_vendas_nf_cancelada',
  'carbo_vincula_nf', 'carbo_vincula_nf_filial', 'carbo_wa_agendadas', 'carbo_wa_agendadas_fila',
  'carbo_wa_assumir_ao_responder', 'carbo_wa_assunto_grupos', 'carbo_wa_assunto_versao',
  'carbo_wa_assuntos', 'carbo_wa_assuntos_calcular', 'carbo_wa_assuntos_classificar',
  'carbo_wa_assuntos_dispensam', 'carbo_wa_assuntos_janela', 'carbo_wa_assuntos_nova_versao',
  'carbo_wa_assuntos_valida', 'carbo_wa_atendentes', 'carbo_wa_atendimento',
  'carbo_wa_atendimento_hist', 'carbo_wa_atendimento_registra', 'carbo_wa_aviso_ciente',
  'carbo_wa_botao_do_template', 'carbo_wa_caixa', 'carbo_wa_caixa_resumo', 'carbo_wa_caixa_v2',
  'carbo_wa_contatos', 'carbo_wa_conversa_mensagens', 'carbo_wa_conversa_tag', 'carbo_wa_conversas',
  'carbo_wa_definir_responsavel', 'carbo_wa_definir_status', 'carbo_wa_eventos',
  'carbo_wa_janela_aberta', 'carbo_wa_mensagens', 'carbo_wa_modelo_cabe', 'carbo_wa_modelo_status',
  'carbo_wa_modelos_atendimento', 'carbo_wa_modelos_meta', 'carbo_wa_modelos_meta_gravar',
  'carbo_wa_msg_assunto', 'carbo_wa_nao_contatar', 'carbo_wa_nao_contatar_desmarcar',
  'carbo_wa_nao_contatar_marcar', 'carbo_wa_nomes_por_fone', 'carbo_wa_notas',
  'carbo_wa_notifica_inbound', 'carbo_wa_notificados', 'carbo_wa_notificaveis', 'carbo_wa_numeros',
  'carbo_wa_optout_automatico', 'carbo_wa_optout_estado', 'carbo_wa_pede_resposta',
  'carbo_wa_pendentes_por_numero', 'carbo_wa_qualidade_hist', 'carbo_wa_qualidade_registrar',
  'carbo_wa_reacoes', 'carbo_wa_resolver_antigas', 'carbo_wa_resolvidas',
  'carbo_wa_resposta_normaliza', 'carbo_wa_respostas', 'carbo_wa_resumo',
  'carbo_wa_resumo_calcular', 'carbo_wa_resumo_drenar', 'carbo_wa_resumo_fila',
  'carbo_wa_resumo_tocar', 'carbo_wa_risco', 'carbo_wa_semear_contatos', 'carbo_wa_tags',
  'carbo_wa_tema', 'carbo_wa_texto_chave', 'carbo_wa_texto_chave_busca',
  'carbo_wa_texto_do_template', 'carbo_wa_texto_pede_parar', 'carbo_wa_trazer_conversas_antigas',
  'carbovapt_payments', 'carbovapt_requests', 'carboze_ativar_parcelas_devidas',
  'carboze_criar_recorrencia', 'carboze_order_cancel', 'carboze_order_delete',
  'carboze_order_deletions', 'carboze_orders', 'carboze_orders_absorve_no_lead',
  'carboze_orders_marca_criador', 'carboze_orders_masked', 'carboze_orders_nf_autostage',
  'carboze_orders_no_downgrade', 'carboze_orders_secure', 'carboze_recorrencia_agenda',
  'carboze_valor_servico', 'change_my_password', 'chat_ack_message', 'chat_ack_reminders',
  'chat_acks', 'chat_active_users_series', 'chat_adoption_can_view', 'chat_adoption_overview',
  'chat_announcement_remind', 'chat_announcement_status', 'chat_attachments', 'chat_can_announce',
  'chat_channel_members', 'chat_channel_stats', 'chat_channels', 'chat_conversations',
  'chat_create_announcement', 'chat_create_announcement_audience', 'chat_create_group',
  'chat_delete_message', 'chat_delete_push_subscription', 'chat_departments', 'chat_directory',
  'chat_dispatch_scheduled', 'chat_edit_message', 'chat_feed_comment', 'chat_feed_comments',
  'chat_feed_create_aviso', 'chat_feed_create_kudos', 'chat_feed_create_message',
  'chat_feed_create_post', 'chat_feed_delete_post', 'chat_feed_ensure_birthdays',
  'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts', 'chat_feed_react',
  'chat_feed_reactions', 'chat_feed_visible', 'chat_get_or_create_dm', 'chat_inactive_users',
  'chat_is_admin', 'chat_is_member', 'chat_is_quiet', 'chat_join_channel', 'chat_mark_delivered',
  'chat_mark_read', 'chat_messages', 'chat_notify_on_message', 'chat_onboarding_pendencies',
  'chat_path_channel', 'chat_poll_close', 'chat_poll_create', 'chat_poll_get', 'chat_poll_vote',
  'chat_poll_votes', 'chat_polls', 'chat_presence', 'chat_presence_ping', 'chat_profiles',
  'chat_public_channels', 'chat_push_config', 'chat_push_subscriptions', 'chat_reactions',
  'chat_recent_announcements', 'chat_round_send_at', 'chat_save_push_subscription',
  'chat_scheduled_messages', 'chat_search', 'chat_set_transcription', 'chat_statuses',
  'chat_suporte_ti_post', 'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info',
  'chat_user_status', 'chat_volume_by_department', 'check_operational_capacity',
  'checklist_stage_config', 'checklist_templates', 'clients', 'colaborador_name', 'comissao_faixas',
  'commission_of_sale', 'commission_payment_guard', 'commission_payments', 'commission_percent_at',
  'commission_rates', 'commission_recalc_paid', 'commission_rules', 'commission_statement_items',
  'commission_statements', 'commission_unit_at', 'commission_unit_rates', 'complete_lead_task',
  'create_auto_op_if_needed', 'create_lead', 'create_notification_preferences',
  'create_portal_user', 'credit_transactions', 'crm_acompanhamento', 'crm_acompanhamento_repasses',
  'crm_comissao_agregado', 'crm_comissao_descarb', 'crm_comissao_descarb_base',
  'crm_comissao_descarb_detalhe', 'crm_comissao_detalhe', 'crm_comissao_rate',
  'crm_descarb_vendas_sem_os', 'crm_is_gestor', 'crm_lead_absorve_faturamento', 'crm_lead_comentar',
  'crm_lead_detalhe', 'crm_lead_migracao_funil', 'crm_lead_orcamento_vigente', 'crm_lead_orders',
  'crm_lead_orders_absorve', 'crm_leads', 'crm_list_vendedores', 'crm_metas_board',
  'crm_metas_resolvidas', 'crm_metas_resolvidas_ano', 'crm_os', 'crm_os_generate_numero',
  'crm_sales_lead_activities', 'crm_sales_lead_arquivar', 'crm_sales_lead_auto_task',
  'crm_sales_lead_deletion_log', 'crm_sales_lead_desarquivar', 'crm_sales_lead_log_stage_change',
  'crm_sales_lead_owner_log', 'crm_sales_lead_pegar', 'crm_sales_lead_repassar',
  'crm_sales_lead_transfer', 'crm_sales_leads', 'crm_stage_sla', 'crm_venda_itens', 'crm_venda_seq',
  'crm_vendas', 'crm_vendas_agregado', 'crm_vendas_generate_numero', 'crm_vendas_touch',
  'crm_vendedor_meta_default', 'crm_vendedor_metas', 'crm_vendedores_ranking', 'cron_config',
  'current_loja_is_internal', 'current_loja_uses_os', 'current_user_loja', 'current_user_posto',
  'current_user_role', 'customers', 'deactivate_loja', 'deactivate_posto', 'deactivate_rede',
  'deactivate_user', 'delete_loja', 'delete_posto', 'delete_rede', 'delete_sale', 'delete_service',
  'delete_user', 'department_functions', 'department_labels', 'department_macro_flow_mapping',
  'department_sla_config', 'department_username_sequences', 'departments', 'descarb_clients',
  'descarb_sales', 'descarb_vehicles', 'detach_os_from_service', 'discount_approval_config',
  'discount_approval_tiers', 'dono_create_posto', 'dono_get_kpis', 'dono_get_posto_stock',
  'dono_list_postos', 'dono_list_rede_commission', 'dono_list_redes',
  'dono_set_rede_commission_rate', 'ecommerce_aguardando_bling', 'ecommerce_monthly_summary',
  'ecommerce_orders', 'ecommerce_pedido_raiz', 'ecommerce_raw_summary', 'ecommerce_status_e_venda',
  'email', 'employee_finance', 'employee_finance_audit', 'employee_finance_log',
  'enforce_os_uses_os', 'entrega_cancelar', 'entrega_cancelar_por_venda', 'entrega_confirmar',
  'entrega_definir_loja', 'entrega_enfileirar', 'entrega_enfileirar_off',
  'entrega_frascos_por_unidade', 'entrega_registrar_sem_estoque', 'entrega_resolve_loja',
  'entregas_externas', 'entregas_fila', 'entregas_reagente', 'estoque_baixo', 'estoque_dias_parado',
  'estoque_limite', 'estoque_nivel', 'estornar_entregas_canceladas', 'fin_3way_summary',
  'fin_banco_conciliar', 'fin_banco_eventos', 'fin_bling1_contas_aplicar',
  'fin_bling2_baixa_config', 'fin_bling2_baixa_log', 'fin_bling_baixa_config',
  'fin_boleto_atualizar', 'fin_boleto_concluir', 'fin_boleto_email_registrar',
  'fin_boleto_nfs_do_cliente', 'fin_boleto_preparar', 'fin_boleto_reservar', 'fin_boleto_titulo',
  'fin_boletos', 'fin_cashflow_weekly', 'fin_cobranca_carteiras', 'fin_compras_alcada',
  'fin_compras_autoaprovacao', 'fin_compras_exige_app', 'fin_compras_via_funcao',
  'fin_contas_bancarias', 'fin_contas_pagar_config', 'fin_contas_pagar_log', 'fin_cotacao_escolher',
  'fin_cotacao_guarda', 'fin_nf_lancar', 'fin_oc_cancelar', 'fin_oc_gerar', 'fin_oc_guarda',
  'fin_oc_registrar_compra', 'fin_payables_aging', 'fin_payables_forecast', 'fin_payables_monthly',
  'fin_payables_on_time', 'fin_payables_status_summary', 'fin_payables_top_suppliers',
  'fin_pode_aprovar_compra', 'fin_pode_autoaprovar', 'fin_purchase_cycle_times',
  'fin_quote_savings', 'fin_rc_cancelar', 'fin_rc_comentar', 'fin_rc_decidir', 'fin_rc_enviar',
  'fin_rc_guarda', 'fin_rc_nasce', 'fin_receber_config', 'fin_receber_gerar_da_nf',
  'fin_recebimento_registrar', 'fin_receivables_aging', 'fin_receivables_on_time',
  'fin_receivables_top_customers', 'fin_so_via_funcao', 'fiscal_casar_notas', 'fiscal_casar_por_os',
  'fiscal_confirmar_sugestao', 'fiscal_document_links', 'fiscal_documents', 'fiscal_envio_da_nota',
  'fiscal_envios', 'fiscal_faturamento_licenciados', 'fiscal_fonte_adn', 'fiscal_import_documents',
  'fiscal_ingerir_adn', 'fiscal_intencoes', 'fiscal_nf_dos_servicos', 'fiscal_notas_nao_importadas',
  'fiscal_only_digits', 'fiscal_ordens', 'fiscal_pedidos', 'fiscal_placas', 'fiscal_ratear',
  'fiscal_receita_servico', 'fiscal_registrar_envio', 'fiscal_registrar_intencao',
  'fiscal_resolve_loja', 'fiscal_sincronizar_adn', 'fiscal_sincronizar_nfse', 'fiscal_somatorio',
  'fiscal_sugerir_por_placa', 'fiscal_sugestoes', 'fiscal_sync_runs', 'flow_audit_logs',
  'fn_audit_changes', 'fn_licensee_product_alert', 'foldername', 'fontes_saude',
  'forecast_snapshots', 'freight_quotes', 'function_screen_access', 'gen_temp_password',
  'generate_invite_token', 'generate_licensee_code', 'generate_lot_code', 'generate_machine_id',
  'generate_oc_number', 'generate_op_from_rv', 'generate_op_number', 'generate_order_number',
  'generate_os_from_rv', 'generate_os_number', 'generate_pdv_code', 'generate_rc_number',
  'generate_request_number', 'generate_reset_code', 'generate_temp_password', 'generate_username',
  'get_carbo_roles', 'get_carboze_order_sensitive', 'get_frentista_ranking', 'get_global_kpis',
  'get_global_licensee_ranking', 'get_global_recent_services', 'get_global_revenue_monthly',
  'get_global_revenue_weekly', 'get_last_login_summary', 'get_loja_kpis',
  'get_loja_porte_breakdown', 'get_loja_porte_timeseries', 'get_loja_services_timeseries',
  'get_loja_stock_status', 'get_mecanico_ranking', 'get_my_brand_logo', 'get_my_profile',
  'get_notification_targets', 'get_os_current_stage', 'get_posto_kpis', 'get_posto_sales_summary',
  'get_posto_sales_timeseries', 'get_posto_stock_status', 'get_price_table', 'get_scoped_ranking',
  'get_scoped_sales_timeseries', 'get_user_email_by_username', 'get_user_licensee_id',
  'get_user_pdv_id', 'governance_audit_log', 'group_call_join', 'group_call_leave',
  'group_call_state', 'guard_loja_colunas_sensiveis', 'handle_ecommerce_order_sp_stock',
  'handle_new_user', 'handle_new_user_no_leak', 'has_carbo_role', 'has_role', 'if', 'import_log',
  'import_runs', 'insumo_requirement', 'integracao_entregas_config', 'inventory_lot',
  'inventory_lot_consumption', 'investidores', 'is_admin', 'is_carbo_admin', 'is_carbo_comercial',
  'is_carbo_command', 'is_carbo_md', 'is_carbo_sales', 'is_ceo', 'is_colaborador', 'is_dono',
  'is_employee', 'is_frentista', 'is_gerente_geral', 'is_gestor', 'is_licenciado_tenant',
  'is_licensed_user', 'is_manager_of', 'is_manager_or_admin', 'is_mecanico', 'is_observador',
  'is_pdv_user', 'is_ti_head', 'jamef_cep_faixas', 'jamef_cotar', 'jamef_icms_uf',
  'jamef_parametros', 'jamef_tarifas', 'jwt', 'lead_activities', 'leads', 'leads_registra_criacao',
  'leads_summary', 'leads_touch_updated_at', 'leituras_conciliadas',
  'licensee_commission_statements', 'licensee_commissions', 'licensee_gamification',
  'licensee_product_stock', 'licensee_reagent_stock', 'licensee_requests',
  'licensee_stock_movements', 'licensee_subscriptions', 'licensee_users', 'licensee_wallets',
  'licensees', 'licensees_summary', 'list_lead_activities', 'list_leads', 'list_my_brandables',
  'list_price_history', 'list_sales', 'log_crm_sales_lead_deletion', 'log_flow_block',
  'log_governance_action', 'log_lead_contact', 'log_stage_validation', 'login_email_for',
  'loja_controla_estoque', 'loja_parada', 'lojas', 'machine_consumption_history', 'machines',
  'managed_posto_ids', 'managed_posto_ids_core', 'manager_adjust_stock', 'manages_posto',
  'manages_posto_fully', 'manages_rede', 'manages_rede_fully', 'manda_na_casa', 'mapa_conquista',
  'mapa_produto_externo', 'maquina_checks', 'maquinas', 'maquinas_limpa_local',
  'melhorenvio_conciliar_log', 'melhorenvio_envio_vigente', 'melhorenvio_envios',
  'melhorenvio_situacao', 'meta_ads_accounts', 'meta_ads_criativos', 'meta_ads_diario',
  'meta_ads_insights_daily', 'meta_ads_segmentos', 'meta_ads_sync_log', 'meta_ecommerce',
  'meu_micro_id', 'micro_cancel_order', 'micro_casas', 'micro_confirm_order', 'micro_create_order',
  'micro_create_order_com_cliente', 'micro_create_posto', 'micro_customers',
  'micro_dashboard_series', 'micro_delete_customer', 'micro_do_usuario', 'micro_get_customer',
  'micro_get_supply_settings', 'micro_posto_ids', 'micro_postos_no_escopo', 'micro_preco_de_venda',
  'micro_purchase_suggestion', 'micro_sales_by_customer', 'micro_sales_log', 'micro_save_customer',
  'micro_set_supply_settings', 'micro_stock_coverage', 'micro_team', 'mkt_activity',
  'mkt_anexo_restaurar', 'mkt_anexo_substituir', 'mkt_anexo_versoes', 'mkt_avisar_lembretes',
  'mkt_avisar_prazos', 'mkt_avisar_seguidores', 'mkt_aviso_prazo', 'mkt_board_membros',
  'mkt_boards', 'mkt_card_attachments', 'mkt_card_field_values', 'mkt_card_labels',
  'mkt_card_members', 'mkt_card_seguidores', 'mkt_card_templates', 'mkt_cards', 'mkt_cartao_mover',
  'mkt_checklist_items', 'mkt_checklists', 'mkt_comment_reacoes', 'mkt_comments',
  'mkt_custom_fields', 'mkt_e_video', 'mkt_labels', 'mkt_lista_mover', 'mkt_lista_mover_cartoes',
  'mkt_lista_seguidores', 'mkt_lists', 'mkt_notificar_mencao', 'mkt_quadro_para_excluir',
  'mkt_saved_searches', 'mkt_touch_updated_at', 'mkt_workspaces', 'ml_accounts',
  'ml_accounts_public', 'ml_conta_marcar_erro', 'ml_estoque_full', 'ml_estoque_full_tela',
  'ml_full_remessa_cancelar', 'ml_full_remessa_receber', 'ml_full_remessa_registrar',
  'ml_full_remessas', 'ml_oauth_states', 'ml_token_trocar', 'move_lead', 'mrp_bom',
  'mrp_product_hubs', 'mrp_products', 'mrp_suppliers', 'my_commission_summary', 'my_micro_ids',
  'next_username', 'nfse_imports', 'notification_log', 'notification_preferences',
  'notify_admin_users', 'notify_admins_on_bug_report', 'notify_ecommerce_disconnected',
  'notify_finance_users', 'notify_time_interno', 'notify_venda_online', 'novo_pedido',
  'nuvemshop_carrinhos', 'objects', 'observador_name', 'observadores', 'op_apply_delta',
  'op_conclude', 'op_credit_product', 'op_deduct_materials', 'op_last_moves', 'op_material_loss',
  'op_restore_materials', 'op_reverse_all', 'op_stock_ledger', 'op_suggestions',
  'op_sync_production_done', 'operational_capacity', 'ops_alerts', 'ops_checklists',
  'ops_comercial_dashboard', 'ops_production_dashboard', 'ops_shipments', 'ops_stock_min',
  'ops_transfer_confirm', 'ops_transfer_estorno', 'ops_transfer_register', 'ops_viagens',
  'order_audit_logs', 'order_status_history', 'os_advance_stage', 'os_cancel', 'os_checklists',
  'os_claim', 'os_close_with_balance', 'os_create', 'os_create_from_sale', 'os_customers',
  'os_delete', 'os_eventos', 'os_find_customer', 'os_historico', 'os_nome_autor', 'os_photos',
  'os_photos_registra_remocao', 'os_pode_editar', 'os_recalc_stage', 'os_set_number',
  'os_set_panel_analysis', 'os_set_recognition', 'os_set_vehicle', 'os_shipments',
  'os_stage_access', 'os_stage_history', 'os_stage_validations', 'os_unclaim', 'os_upsert_customer',
  'os_upsert_photo', 'os_upsert_vehicle_photo', 'os_vaga_valor', 'os_vehicle_add',
  'os_vehicle_add_many', 'os_vehicle_execute', 'os_vehicle_remove', 'os_vehicle_set',
  'os_vehicle_set_measurements', 'os_vehicle_set_panel_analysis', 'os_vehicle_set_recognition',
  'os_vehicle_set_type', 'os_vehicles', 'os_vehicles_registra', 'os_vehicles_touch_stage',
  'owned_posto_ids', 'password_reset_codes', 'password_reset_requests', 'payment_methods',
  'payt_eventos', 'pdv_product_stock', 'pdv_products', 'pdv_produto_mix',
  'pdv_replenishment_history', 'pdv_sales', 'pdv_sellers', 'pdv_stock_movements', 'pdv_users',
  'pdvs', 'pdvs_planilha_2608', 'pending_actions', 'pin_lead_activity', 'platform_commission_rates',
  'platform_connection_status', 'pos_venda_credit_stock', 'pos_venda_deduct_stock',
  'pos_venda_restore_stock', 'posto_managers', 'posto_stock', 'posto_stock_nao_negativa',
  'posto_supply_settings', 'postos', 'postos_do_portal', 'prazo_config', 'preco_efetivo_micro',
  'price_history', 'price_table', 'production_confirmation', 'production_confirmation_item',
  'production_order_material', 'production_order_moves', 'production_orders', 'products',
  'produtos_reagente', 'profiles', 'proximo_numero_pedido', 'public', 'purchase_approval_config',
  'purchase_invoices', 'purchase_orders', 'purchase_payables', 'purchase_quotes',
  'purchase_receivings', 'purchase_request_comments', 'purchase_requests', 'purge_internal_profile',
  'quality_check', 'rastreio_card', 'rastreio_envios', 'rastreio_eventos', 'rastreio_ordem_etapa',
  'rastreio_webhook_log', 'rastreio_webhook_log_limpar', 'rc_analysis', 'rc_approval_logs',
  'rc_quotations', 'rc_requests', 'reactivate_loja', 'reactivate_posto', 'reactivate_rede',
  'reactivate_user', 'reagent_movements', 'reagent_stock', 'reassign_leads',
  'recalculate_insumo_requirements', 'receivables', 'record_app_access', 'record_user_login',
  'redes', 'register_sale', 'register_service', 'register_services_lote', 'replenishment_policy',
  'replenishment_suggestion', 'role', 'rtm_abrir_visita', 'rtm_agenda', 'rtm_agenda_dia',
  'rtm_calcula_distancia', 'rtm_checklist_itens', 'rtm_config', 'rtm_distancia_m',
  'rtm_fechar_visita', 'rtm_filho_segue_a_visita', 'rtm_motivos', 'rtm_plano_e_meu',
  'rtm_visita_card', 'rtm_visita_checklist', 'rtm_visita_congela', 'rtm_visita_fotos',
  'rtm_visita_planejada', 'rtm_visita_sku', 'rtm_visitas', 'sale_items', 'sales',
  'sales_target_defaults', 'sales_targets', 'scheduled_events', 'schema_migrations', 'sem',
  'service_catalog', 'service_generate_os', 'service_loja_is_internal', 'service_orders',
  'service_photos', 'service_set_customer_type', 'service_set_panel_analysis',
  'service_update_vehicle', 'service_upsert_client', 'service_upsert_photo', 'services',
  'services_set_maquina', 'services_somatorio', 'set_brand_logo', 'set_first_access_email',
  'set_is_vendedor', 'set_lead_segment', 'set_lead_waiting', 'set_my_avatar', 'set_my_email',
  'set_my_profile', 'set_sale_customer', 'set_service_performed_at', 'set_updated_at', 'sigla_de',
  'sincronizar_entregas', 'sku', 'sku_bom', 'sku_product_mappings', 'sku_warehouse_policy',
  'stations', 'stock_coverage_for', 'stock_movements', 'stock_transfers', 'subscription_plans',
  'subscriptions', 'suggest_hub_transfer_before_op', 'suppliers', 'supply_settings',
  'suprimentos_snapshots', 'sync_department_enum', 'system_tokens', 'só', 't', 'to',
  'touch_updated_at', 'trg_carboze_stage_changed', 'trg_ecommerce_numero_da_loja',
  'trg_ecommerce_sale_notify', 'trg_finance_oc_new', 'trg_finance_rc_pending',
  'trg_mkt_board_criador_membro', 'trg_mkt_board_membro_aviso', 'trg_mkt_lista_seguidores',
  'trg_mkt_recorrencia', 'trg_mkt_seguidores_cartao', 'trg_mkt_seguidores_comentario',
  'trg_notificacao_filtro', 'trg_op_log_delete', 'trg_op_log_move', 'trg_op_stage_since',
  'trg_profiles_acesso_protegido', 'trg_recalc_on_policy_change', 'trg_sync_production_done',
  'trg_venda_manual_notify', 'uid', 'update_capacity_on_os_create', 'update_carbovapt_updated_at',
  'update_crm_leads_updated_at', 'update_descarb_sales_updated_at', 'update_lead',
  'update_mrp_bom_updated_at', 'update_ops_alerts_updated_at', 'update_pdv_product_alert',
  'update_pdv_stock_on_order_confirm', 'update_sale_quantities', 'update_service_applied_by',
  'update_service_notes', 'update_service_sold_by', 'update_updated_at_column',
  'user_access_overrides', 'user_known_devices', 'user_roles', 'username_sequences', 'users',
  'validate_op_suggestion_status', 'validate_order_point_type', 'validate_product_code',
  'validate_rc_status', 'validate_stock_movement', 'validate_stock_transfer_status',
  'vendedor_comissao', 'vendedor_estoque', 'vendedor_estoque_baixo', 'veneno', 'vindi_orders',
  'warehouse_stock', 'warehouses'
]);

-- ── O que cada app USA (código alcançável a partir do main.tsx, medido em 30/11/2026) ──
truncate public.carbo_seg_uso;
insert into public.carbo_seg_uso(app, nome) select 'admin', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'admin_get_global_kpis',
  'admin_get_licensees_kpis', 'admin_get_licensees_timeseries', 'admin_get_porte_breakdown',
  'bling2_esteira', 'bling2_nfe', 'bling_nfe', 'call_accept', 'call_cancel', 'call_decline',
  'call_end', 'call_participants', 'call_sessions', 'call_start', 'canal_metas',
  'carbo_all_profiles', 'carbo_bug_reports', 'carbo_carrinho_config', 'carbo_carrinho_pipeline',
  'carbo_carrinho_quadro', 'carbo_carrinho_respostas', 'carbo_clientes_busca',
  'carbo_decide_discount', 'carbo_decide_production', 'carbo_departments', 'carbo_distribuir_meta',
  'carbo_e_time_interno', 'carbo_ecommerce_sku_resolve', 'carbo_entrega_trato',
  'carbo_esteira_limite', 'carbo_esteira_parados', 'carbo_faixa_preco', 'carbo_fone_chave',
  'carbo_functions', 'carbo_interface_e_interna', 'carbo_itens_para_estoque', 'carbo_mapa_vendas',
  'carbo_meta_ads_painel', 'carbo_meta_ads_segmentos', 'carbo_msg_envios', 'carbo_msg_fila',
  'carbo_msg_fila_contar', 'carbo_msg_status_rank', 'carbo_msg_templates', 'carbo_nfse_visao',
  'carbo_normaliza_cidade', 'carbo_pdvs_serie_mensal', 'carbo_preco_faixa_criar',
  'carbo_produto_alias', 'carbo_produto_no_vender', 'carbo_pronta_entrega_deduzir',
  'carbo_recompra_config', 'carbo_recompra_fluxos', 'carbo_recompra_pipeline',
  'carbo_registrar_tentativa_bloqueada', 'carbo_set_product_price', 'carbo_set_segmento_pdv',
  'carbo_status_aviso', 'carbo_team_members', 'carbo_teto_atingido', 'carbo_teto_registrar',
  'carbo_usuario_bloqueio_log', 'carbo_vendas_busca', 'carbo_vendas_metrica',
  'carbo_wa_nao_contatar', 'carbo_wa_numeros', 'carboze_criar_recorrencia', 'carboze_order_cancel',
  'carboze_order_delete', 'carboze_orders', 'chat_ack_message', 'chat_acks',
  'chat_announcement_status', 'chat_attachments', 'chat_can_announce', 'chat_channel_members',
  'chat_channels', 'chat_conversations', 'chat_create_announcement',
  'chat_create_announcement_audience', 'chat_create_group', 'chat_delete_message',
  'chat_delete_push_subscription', 'chat_departments', 'chat_directory', 'chat_edit_message',
  'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso', 'chat_feed_create_kudos',
  'chat_feed_create_message', 'chat_feed_create_post', 'chat_feed_delete_post',
  'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts',
  'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_join_channel',
  'chat_mark_delivered', 'chat_mark_read', 'chat_messages', 'chat_poll_close', 'chat_poll_create',
  'chat_poll_get', 'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels',
  'chat_reactions', 'chat_recent_announcements', 'chat_save_push_subscription',
  'chat_scheduled_messages', 'chat_search', 'chat_set_transcription', 'chat_statuses',
  'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info', 'chat_user_status',
  'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_list_vendedores', 'crm_metas_board',
  'crm_metas_resolvidas_ano', 'crm_os', 'crm_sales_leads', 'crm_vendas', 'departments',
  'discount_approval_config', 'discount_approval_tiers', 'ecommerce_aguardando_bling',
  'ecommerce_orders', 'ecommerce_pedido_raiz', 'email', 'fontes_saude', 'get_global_kpis',
  'get_global_licensee_ranking', 'get_global_recent_services', 'get_price_table',
  'get_scoped_sales_timeseries', 'get_user_email_by_username', 'group_call_join',
  'group_call_leave', 'group_call_state', 'is_carbo_admin', 'is_carbo_md', 'jamef_cep_faixas',
  'lojas', 'mapa_conquista', 'meta_ads_accounts', 'meta_ads_criativos', 'meta_ads_diario',
  'meta_ads_sync_log', 'meta_ecommerce', 'mrp_bom', 'mrp_products', 'nuvemshop_carrinhos',
  'ops_stock_min', 'ops_transfer_confirm', 'order_status_history', 'os_create_from_sale',
  'os_vehicles', 'payt_eventos', 'pdvs', 'postos', 'prazo_config', 'profiles', 'public',
  'rastreio_card', 'rastreio_envios', 'record_app_access', 'redes', 'role', 'sales',
  'sales_target_defaults', 'sales_targets', 'sem', 'service_orders', 'sku', 'sku_product_mappings',
  'stock_movements', 'stock_transfers', 'suprimentos_snapshots', 'trg_ecommerce_sale_notify', 'uid',
  'users', 'vendedor_estoque', 'warehouse_stock', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'atendimento', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_esteira', 'bling2_nfe',
  'bling_nfe', 'call_accept', 'call_cancel', 'call_decline', 'call_end', 'call_participants',
  'call_sessions', 'call_start', 'carbo_all_profiles', 'carbo_atendimento_assunto_clientes',
  'carbo_atendimento_assuntos', 'carbo_atendimento_config_definir', 'carbo_atendimento_painel',
  'carbo_atendimento_pessoa', 'carbo_bug_reports', 'carbo_carrinho_config',
  'carbo_carrinho_pipeline', 'carbo_carrinho_quadro', 'carbo_carrinho_respostas',
  'carbo_clientes_busca', 'carbo_demanda_activities', 'carbo_demanda_counts', 'carbo_departments',
  'carbo_e_time_interno', 'carbo_entrega_pendencias', 'carbo_entrega_trato',
  'carbo_entrega_trato_hist', 'carbo_esteira_limite', 'carbo_esteira_parados', 'carbo_faixa_preco',
  'carbo_fone_chave', 'carbo_functions', 'carbo_interface_e_interna', 'carbo_itens_para_estoque',
  'carbo_msg_envios', 'carbo_msg_fila', 'carbo_msg_fila_contar', 'carbo_msg_status_rank',
  'carbo_msg_templates', 'carbo_posvenda', 'carbo_posvenda_caso_abrir',
  'carbo_posvenda_caso_anotar', 'carbo_posvenda_caso_atribuir', 'carbo_posvenda_caso_encerrar',
  'carbo_posvenda_caso_estado', 'carbo_posvenda_caso_hist', 'carbo_posvenda_caso_responder',
  'carbo_posvenda_caso_trato', 'carbo_posvenda_caso_voltar', 'carbo_posvenda_casos',
  'carbo_posvenda_do_cliente', 'carbo_posvenda_painel', 'carbo_posvenda_reembolso_solicitar',
  'carbo_posvenda_reembolsos', 'carbo_pronta_entrega_deduzir', 'carbo_recompra_config',
  'carbo_recompra_fluxos', 'carbo_recompra_pipeline', 'carbo_registrar_tentativa_bloqueada',
  'carbo_set_segmento_pdv', 'carbo_status_aviso', 'carbo_teto_atingido', 'carbo_teto_registrar',
  'carbo_usuario_bloqueio_log', 'carbo_vendas_busca', 'carbo_vendas_metrica', 'carbo_wa_agendadas',
  'carbo_wa_assuntos', 'carbo_wa_atendentes', 'carbo_wa_atendimento', 'carbo_wa_aviso_ciente',
  'carbo_wa_caixa', 'carbo_wa_caixa_resumo', 'carbo_wa_caixa_v2', 'carbo_wa_contatos',
  'carbo_wa_conversa_mensagens', 'carbo_wa_conversa_tag', 'carbo_wa_conversas',
  'carbo_wa_definir_responsavel', 'carbo_wa_definir_status', 'carbo_wa_mensagens',
  'carbo_wa_modelos_atendimento', 'carbo_wa_nao_contatar', 'carbo_wa_nao_contatar_desmarcar',
  'carbo_wa_nao_contatar_marcar', 'carbo_wa_nomes_por_fone', 'carbo_wa_notas',
  'carbo_wa_notificados', 'carbo_wa_notificaveis', 'carbo_wa_numeros', 'carbo_wa_pede_resposta',
  'carbo_wa_pendentes_por_numero', 'carbo_wa_reacoes', 'carbo_wa_resolvidas', 'carbo_wa_respostas',
  'carbo_wa_resumo', 'carbo_wa_tags', 'carboze_criar_recorrencia', 'carboze_order_cancel',
  'carboze_order_delete', 'carboze_orders', 'chat_ack_message', 'chat_acks',
  'chat_announcement_status', 'chat_attachments', 'chat_can_announce', 'chat_channel_members',
  'chat_channels', 'chat_conversations', 'chat_create_announcement',
  'chat_create_announcement_audience', 'chat_create_group', 'chat_delete_message',
  'chat_delete_push_subscription', 'chat_departments', 'chat_directory', 'chat_edit_message',
  'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso', 'chat_feed_create_kudos',
  'chat_feed_create_message', 'chat_feed_create_post', 'chat_feed_delete_post',
  'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts',
  'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_join_channel',
  'chat_mark_delivered', 'chat_mark_read', 'chat_messages', 'chat_poll_close', 'chat_poll_create',
  'chat_poll_get', 'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels',
  'chat_reactions', 'chat_recent_announcements', 'chat_save_push_subscription',
  'chat_scheduled_messages', 'chat_search', 'chat_set_transcription', 'chat_statuses',
  'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info', 'chat_user_status',
  'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_list_vendedores', 'crm_os', 'crm_vendas',
  'departments', 'discount_approval_config', 'discount_approval_tiers',
  'ecommerce_aguardando_bling', 'ecommerce_orders', 'email', 'fontes_saude', 'get_price_table',
  'get_user_email_by_username', 'group_call_join', 'group_call_leave', 'group_call_state',
  'is_carbo_admin', 'is_carbo_md', 'lojas', 'mrp_products', 'nuvemshop_carrinhos',
  'ops_transfer_confirm', 'order_status_history', 'os_create_from_sale', 'os_vehicles',
  'payt_eventos', 'postos', 'prazo_config', 'profiles', 'public', 'rastreio_card',
  'rastreio_envios', 'record_app_access', 'redes', 'role', 'sales', 'sem', 'service_orders',
  'stock_transfers', 'trg_ecommerce_sale_notify', 'uid', 'users', 'vendedor_estoque', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'crm', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_nfe', 'bling_nfe',
  'call_accept', 'call_cancel', 'call_decline', 'call_end', 'call_participants', 'call_sessions',
  'call_start', 'carbo_all_profiles', 'carbo_bug_reports', 'carbo_clientes_busca',
  'carbo_departments', 'carbo_faixa_preco', 'carbo_functions', 'carbo_interface_e_interna',
  'carbo_itens_para_estoque', 'carbo_pdv_pedidos', 'carbo_pdvs_painel',
  'carbo_pronta_entrega_deduzir', 'carbo_registrar_tentativa_bloqueada', 'carbo_set_segmento_pdv',
  'carbo_status_aviso', 'carbo_team_members', 'carbo_teto_atingido', 'carbo_teto_registrar',
  'carbo_usuario_bloqueio_log', 'carbo_vendas_busca', 'carbo_vendas_metrica', 'carbovapt_requests',
  'carboze_criar_recorrencia', 'carboze_order_cancel', 'carboze_order_delete', 'carboze_orders',
  'carboze_orders_masked', 'carboze_orders_nf_autostage', 'carboze_orders_secure',
  'chat_ack_message', 'chat_acks', 'chat_announcement_status', 'chat_attachments',
  'chat_can_announce', 'chat_channel_members', 'chat_channels', 'chat_conversations',
  'chat_create_announcement', 'chat_create_announcement_audience', 'chat_create_group',
  'chat_delete_message', 'chat_delete_push_subscription', 'chat_departments', 'chat_directory',
  'chat_edit_message', 'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso',
  'chat_feed_create_kudos', 'chat_feed_create_message', 'chat_feed_create_post',
  'chat_feed_delete_post', 'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list',
  'chat_feed_posts', 'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm',
  'chat_join_channel', 'chat_mark_delivered', 'chat_mark_read', 'chat_messages', 'chat_poll_close',
  'chat_poll_create', 'chat_poll_get', 'chat_poll_vote', 'chat_presence_ping', 'chat_profiles',
  'chat_public_channels', 'chat_reactions', 'chat_recent_announcements',
  'chat_save_push_subscription', 'chat_scheduled_messages', 'chat_search', 'chat_set_transcription',
  'chat_statuses', 'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info',
  'chat_user_status', 'checklist_templates', 'crm_descarb_vendas_sem_os', 'crm_lead_detalhe',
  'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_leads', 'crm_list_vendedores',
  'crm_metas_board', 'crm_metas_resolvidas_ano', 'crm_os', 'crm_sales_lead_activities',
  'crm_sales_lead_arquivar', 'crm_sales_lead_owner_log', 'crm_sales_lead_pegar',
  'crm_sales_lead_repassar', 'crm_sales_lead_transfer', 'crm_sales_leads', 'crm_vendas',
  'customers', 'departments', 'descarb_clients', 'descarb_sales', 'descarb_vehicles',
  'discount_approval_config', 'discount_approval_tiers', 'ecommerce_orders', 'email',
  'get_price_table', 'group_call_join', 'group_call_leave', 'group_call_state', 'inventory_lot',
  'is_carbo_admin', 'is_carbo_md', 'leads', 'licensee_requests', 'licensee_wallets', 'licensees',
  'licensees_summary', 'lojas', 'machines', 'mrp_products', 'ops_transfer_confirm',
  'order_status_history', 'os_create', 'os_create_from_sale', 'os_customers', 'os_find_customer',
  'os_vehicles', 'pdv_products', 'pdv_produto_mix', 'pdv_sales', 'pdv_sellers', 'pdvs', 'postos',
  'prazo_config', 'production_confirmation', 'production_orders', 'profiles', 'public',
  'purchase_invoices', 'purchase_orders', 'purchase_quotes', 'purchase_receivings',
  'purchase_requests', 'rc_requests', 'record_app_access', 'role', 'rtm_abrir_visita', 'rtm_agenda',
  'rtm_agenda_dia', 'rtm_checklist_itens', 'rtm_fechar_visita', 'rtm_motivos', 'rtm_visita_card',
  'rtm_visita_checklist', 'rtm_visita_fotos', 'rtm_visita_planejada', 'rtm_visita_sku',
  'rtm_visitas', 'sales', 'sem', 'service_catalog', 'service_orders', 'sku', 'stock_transfers',
  'subscription_plans', 'suppliers', 'trg_ecommerce_sale_notify', 'uid', 'users',
  'vendedor_estoque', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'financas', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_contacts',
  'bling2_contas_pagar', 'bling2_contas_receber', 'bling2_integration', 'bling2_nfe',
  'bling2_orders', 'bling2_pedidos_compra', 'bling2_product_variations', 'bling2_products',
  'bling2_sync_log', 'bling2_vendedores', 'bling_contacts', 'bling_contas_pagar',
  'bling_contas_receber', 'bling_integration', 'bling_nfe', 'bling_orders', 'bling_products',
  'bling_sync_log', 'call_accept', 'call_cancel', 'call_decline', 'call_end', 'call_participants',
  'call_sessions', 'call_start', 'carbo_all_profiles', 'carbo_bug_reports', 'carbo_clientes_busca',
  'carbo_config_fiscal', 'carbo_departments', 'carbo_e_time_interno', 'carbo_faixa_preco',
  'carbo_faturamento_busca', 'carbo_functions', 'carbo_interface_e_interna',
  'carbo_itens_para_estoque', 'carbo_natureza_e_bonificacao', 'carbo_nf_filial_desvincular',
  'carbo_nf_filial_sem_pedido', 'carbo_nf_filial_vincular', 'carbo_nfse_dfe',
  'carbo_nfse_emissao_preparar', 'carbo_nfse_emissao_reservar', 'carbo_nfse_emissoes',
  'carbo_nfse_saude', 'carbo_nfse_visao', 'carbo_posvenda_reembolso_devolver',
  'carbo_posvenda_reembolso_pagar', 'carbo_posvenda_reembolsos_lista',
  'carbo_pronta_entrega_deduzir', 'carbo_registrar_tentativa_bloqueada', 'carbo_set_segmento_pdv',
  'carbo_status_aviso', 'carbo_team_members', 'carbo_tem_app', 'carbo_teto_atingido',
  'carbo_teto_registrar', 'carbo_time_interno_lista', 'carbo_usuario_bloqueio_log',
  'carbo_vendas_busca', 'carbo_vendas_metrica', 'carbo_vincula_nf_filial',
  'carboze_criar_recorrencia', 'carboze_order_cancel', 'carboze_order_delete', 'carboze_orders',
  'carboze_orders_secure', 'chat_ack_message', 'chat_acks', 'chat_announcement_status',
  'chat_attachments', 'chat_can_announce', 'chat_channel_members', 'chat_channels',
  'chat_conversations', 'chat_create_announcement', 'chat_create_announcement_audience',
  'chat_create_group', 'chat_delete_message', 'chat_delete_push_subscription', 'chat_departments',
  'chat_directory', 'chat_edit_message', 'chat_feed_comment', 'chat_feed_comments',
  'chat_feed_create_aviso', 'chat_feed_create_kudos', 'chat_feed_create_message',
  'chat_feed_create_post', 'chat_feed_delete_post', 'chat_feed_ensure_birthdays',
  'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts', 'chat_feed_react',
  'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_join_channel', 'chat_mark_delivered',
  'chat_mark_read', 'chat_messages', 'chat_poll_close', 'chat_poll_create', 'chat_poll_get',
  'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels', 'chat_reactions',
  'chat_recent_announcements', 'chat_save_push_subscription', 'chat_scheduled_messages',
  'chat_search', 'chat_set_transcription', 'chat_statuses', 'chat_touch_last_seen',
  'chat_unread_counts', 'chat_user_info', 'chat_user_status', 'commission_payments',
  'commission_rules', 'commission_statement_items', 'commission_statements',
  'crm_comissao_agregado', 'crm_comissao_descarb', 'crm_comissao_descarb_detalhe',
  'crm_comissao_detalhe', 'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_list_vendedores',
  'crm_os', 'crm_vendas', 'customers', 'departments', 'discount_approval_config',
  'discount_approval_tiers', 'ecommerce_orders', 'ecommerce_status_e_venda', 'email',
  'employee_finance', 'fin_3way_summary', 'fin_bling1_contas_aplicar', 'fin_bling2_baixa_config',
  'fin_bling_baixa_config', 'fin_boleto_email_registrar', 'fin_boleto_preparar', 'fin_boletos',
  'fin_cashflow_weekly', 'fin_cobranca_carteiras', 'fin_compras_autoaprovacao',
  'fin_contas_pagar_config', 'fin_cotacao_escolher', 'fin_nf_lancar', 'fin_oc_cancelar',
  'fin_oc_gerar', 'fin_oc_registrar_compra', 'fin_payables_aging', 'fin_payables_forecast',
  'fin_payables_monthly', 'fin_payables_on_time', 'fin_payables_status_summary',
  'fin_payables_top_suppliers', 'fin_pode_autoaprovar', 'fin_purchase_cycle_times',
  'fin_quote_savings', 'fin_rc_cancelar', 'fin_rc_comentar', 'fin_rc_decidir', 'fin_rc_enviar',
  'fin_rc_guarda', 'fin_recebimento_registrar', 'fin_receivables_aging', 'fin_receivables_on_time',
  'fin_receivables_top_customers', 'flow_audit_logs', 'get_price_table', 'group_call_join',
  'group_call_leave', 'group_call_state', 'insumo_requirement', 'is_carbo_admin', 'is_carbo_md',
  'licensees', 'lojas', 'mrp_products', 'op_suggestions', 'ops_transfer_confirm',
  'order_status_history', 'os_create_from_sale', 'os_vehicles', 'payment_methods', 'prazo_config',
  'production_orders', 'products', 'profiles', 'public', 'purchase_approval_config',
  'purchase_invoices', 'purchase_orders', 'purchase_payables', 'purchase_quotes',
  'purchase_receivings', 'purchase_request_comments', 'purchase_requests', 'receivables',
  'record_app_access', 'role', 'sales', 'sem', 'service_orders', 'sku', 'sku_bom',
  'sku_warehouse_policy', 'stock_movements', 'stock_transfers', 'subscriptions', 'suppliers',
  'trg_ecommerce_sale_notify', 'uid', 'users', 'vendedor_estoque', 'warehouse_stock', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'mkt', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_esteira', 'bling2_nfe',
  'bling_nfe', 'call_accept', 'call_cancel', 'call_decline', 'call_end', 'call_participants',
  'call_sessions', 'call_start', 'carbo_all_profiles', 'carbo_bug_reports', 'carbo_carrinho_config',
  'carbo_carrinho_pipeline', 'carbo_carrinho_quadro', 'carbo_carrinho_respostas',
  'carbo_clientes_busca', 'carbo_departments', 'carbo_e_time_interno', 'carbo_entrega_trato',
  'carbo_esteira_limite', 'carbo_esteira_parados', 'carbo_faixa_preco', 'carbo_fone_chave',
  'carbo_functions', 'carbo_interface_e_interna', 'carbo_itens_para_estoque',
  'carbo_meta_ads_painel', 'carbo_meta_ads_segmentos', 'carbo_msg_envios', 'carbo_msg_fila',
  'carbo_msg_fila_contar', 'carbo_msg_status_rank', 'carbo_msg_templates',
  'carbo_pronta_entrega_deduzir', 'carbo_recompra_config', 'carbo_recompra_fluxos',
  'carbo_recompra_pipeline', 'carbo_registrar_tentativa_bloqueada', 'carbo_set_segmento_pdv',
  'carbo_status_aviso', 'carbo_team_members', 'carbo_teto_atingido', 'carbo_teto_registrar',
  'carbo_usuario_bloqueio_log', 'carbo_vendas_busca', 'carbo_vendas_metrica',
  'carbo_wa_nao_contatar', 'carbo_wa_numeros', 'carboze_criar_recorrencia', 'carboze_order_cancel',
  'carboze_order_delete', 'carboze_orders', 'chat_ack_message', 'chat_acks',
  'chat_announcement_status', 'chat_attachments', 'chat_can_announce', 'chat_channel_members',
  'chat_channels', 'chat_conversations', 'chat_create_announcement',
  'chat_create_announcement_audience', 'chat_create_group', 'chat_delete_message',
  'chat_delete_push_subscription', 'chat_departments', 'chat_directory', 'chat_edit_message',
  'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso', 'chat_feed_create_kudos',
  'chat_feed_create_message', 'chat_feed_create_post', 'chat_feed_delete_post',
  'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts',
  'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_join_channel',
  'chat_mark_delivered', 'chat_mark_read', 'chat_messages', 'chat_poll_close', 'chat_poll_create',
  'chat_poll_get', 'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels',
  'chat_reactions', 'chat_recent_announcements', 'chat_save_push_subscription',
  'chat_scheduled_messages', 'chat_search', 'chat_set_transcription', 'chat_statuses',
  'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info', 'chat_user_status',
  'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_list_vendedores', 'crm_os', 'crm_vendas',
  'departments', 'discount_approval_config', 'discount_approval_tiers',
  'ecommerce_aguardando_bling', 'ecommerce_orders', 'email', 'fontes_saude', 'get_price_table',
  'group_call_join', 'group_call_leave', 'group_call_state', 'is_carbo_admin', 'is_carbo_md',
  'lojas', 'meta_ads_accounts', 'meta_ads_criativos', 'meta_ads_diario', 'meta_ads_sync_log',
  'meta_ecommerce', 'mkt_activity', 'mkt_anexo_restaurar', 'mkt_anexo_substituir',
  'mkt_anexo_versoes', 'mkt_board_membros', 'mkt_boards', 'mkt_card_attachments',
  'mkt_card_field_values', 'mkt_card_labels', 'mkt_card_members', 'mkt_card_seguidores',
  'mkt_card_templates', 'mkt_cards', 'mkt_cartao_mover', 'mkt_checklist_items', 'mkt_checklists',
  'mkt_comment_reacoes', 'mkt_comments', 'mkt_custom_fields', 'mkt_labels', 'mkt_lista_mover',
  'mkt_lista_mover_cartoes', 'mkt_lista_seguidores', 'mkt_lists', 'mkt_notificar_mencao',
  'mkt_quadro_para_excluir', 'mkt_saved_searches', 'mkt_workspaces', 'mrp_products',
  'nuvemshop_carrinhos', 'ops_transfer_confirm', 'order_status_history', 'os_create_from_sale',
  'os_vehicles', 'payt_eventos', 'prazo_config', 'profiles', 'public', 'rastreio_card',
  'rastreio_envios', 'record_app_access', 'role', 'sales', 'sem', 'service_orders', 'sku',
  'stock_transfers', 'trg_ecommerce_sale_notify', 'trg_mkt_recorrencia', 'uid', 'users',
  'vendedor_estoque', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'ops', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_esteira', 'bling2_nfe',
  'bling_nfe', 'call_accept', 'call_cancel', 'call_decline', 'call_end', 'call_participants',
  'call_sessions', 'call_start', 'carbo_ajustar_estoque', 'carbo_all_profiles', 'carbo_bug_reports',
  'carbo_clientes_busca', 'carbo_departments', 'carbo_e_time_interno', 'carbo_estoque_ensaio',
  'carbo_estoques', 'carbo_faixa_preco', 'carbo_functions', 'carbo_interface_e_interna',
  'carbo_itens_para_estoque', 'carbo_movimento_ecommerce_card', 'carbo_pronta_entrega_deduzir',
  'carbo_registrar_tentativa_bloqueada', 'carbo_set_segmento_pdv', 'carbo_status_aviso',
  'carbo_team_members', 'carbo_teto_atingido', 'carbo_teto_registrar', 'carbo_time_interno_lista',
  'carbo_transferencias', 'carbo_usuario_bloqueio_log', 'carbo_vendas_busca',
  'carbo_vendas_metrica', 'carboze_criar_recorrencia', 'carboze_order_cancel',
  'carboze_order_delete', 'carboze_orders', 'carboze_orders_nf_autostage', 'chat_ack_message',
  'chat_acks', 'chat_announcement_status', 'chat_attachments', 'chat_can_announce',
  'chat_channel_members', 'chat_channels', 'chat_conversations', 'chat_create_announcement',
  'chat_create_announcement_audience', 'chat_create_group', 'chat_delete_message',
  'chat_delete_push_subscription', 'chat_departments', 'chat_directory', 'chat_edit_message',
  'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso', 'chat_feed_create_kudos',
  'chat_feed_create_message', 'chat_feed_create_post', 'chat_feed_delete_post',
  'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts',
  'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_join_channel',
  'chat_mark_delivered', 'chat_mark_read', 'chat_messages', 'chat_poll_close', 'chat_poll_create',
  'chat_poll_get', 'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels',
  'chat_reactions', 'chat_recent_announcements', 'chat_save_push_subscription',
  'chat_scheduled_messages', 'chat_search', 'chat_set_transcription', 'chat_statuses',
  'chat_touch_last_seen', 'chat_unread_counts', 'chat_user_info', 'chat_user_status',
  'crm_descarb_vendas_sem_os', 'crm_lead_orcamento_vigente', 'crm_lead_orders',
  'crm_list_vendedores', 'crm_os', 'crm_vendas', 'departments', 'discount_approval_config',
  'discount_approval_tiers', 'ecommerce_aguardando_bling', 'ecommerce_orders', 'email',
  'get_price_table', 'group_call_join', 'group_call_leave', 'group_call_state', 'inventory_lot',
  'is_carbo_admin', 'is_carbo_md', 'jamef_cotar', 'lojas', 'maquinas', 'ml_estoque_full',
  'ml_estoque_full_tela', 'ml_full_remessa_cancelar', 'ml_full_remessa_receber',
  'ml_full_remessa_registrar', 'ml_full_remessas', 'mrp_bom', 'mrp_product_hubs', 'mrp_products',
  'mrp_suppliers', 'op_conclude', 'op_deduct_materials', 'op_last_moves', 'op_material_loss',
  'op_reverse_all', 'ops_production_dashboard', 'ops_shipments', 'ops_stock_min',
  'ops_transfer_confirm', 'ops_transfer_estorno', 'ops_transfer_register', 'ops_viagens',
  'order_status_history', 'os_create', 'os_create_from_sale', 'os_customers', 'os_find_customer',
  'os_vehicles', 'pos_venda_deduct_stock', 'pos_venda_restore_stock', 'prazo_config',
  'production_order_moves', 'production_orders', 'products', 'profiles', 'public',
  'purchase_quotes', 'purchase_requests', 'record_app_access', 'role', 'sales', 'sem',
  'service_orders', 'sku', 'sku_bom', 'sku_product_mappings', 'stock_movements', 'stock_transfers',
  'suppliers', 'trg_ecommerce_sale_notify', 'uid', 'users', 'vendedor_estoque', 'warehouse_stock',
  'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'prevendas', unnest(array[
  'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso', 'bling2_nfe', 'bling_nfe',
  'carbo_all_profiles', 'carbo_bug_reports', 'carbo_clientes_busca', 'carbo_demanda_activities',
  'carbo_demanda_counts', 'carbo_departments', 'carbo_faixa_preco', 'carbo_functions',
  'carbo_interface_e_interna', 'carbo_itens_para_estoque', 'carbo_prevendas_repasses',
  'carbo_prevendas_vendas', 'carbo_pronta_entrega_deduzir', 'carbo_registrar_tentativa_bloqueada',
  'carbo_set_segmento_pdv', 'carbo_status_aviso', 'carbo_teto_atingido', 'carbo_teto_registrar',
  'carbo_usuario_bloqueio_log', 'carbo_vendas_busca', 'carbo_vendas_metrica', 'carbo_wa_conversas',
  'carbo_wa_numeros', 'carboze_criar_recorrencia', 'carboze_order_cancel', 'carboze_order_delete',
  'carboze_orders', 'crm_lead_detalhe', 'crm_lead_orcamento_vigente', 'crm_lead_orders',
  'crm_list_vendedores', 'crm_os', 'crm_sales_lead_activities', 'crm_sales_lead_arquivar',
  'crm_sales_lead_owner_log', 'crm_sales_lead_pegar', 'crm_sales_lead_repassar',
  'crm_sales_lead_transfer', 'crm_sales_leads', 'crm_vendas', 'discount_approval_config',
  'discount_approval_tiers', 'ecommerce_orders', 'email', 'get_price_table',
  'get_user_email_by_username', 'is_carbo_admin', 'is_carbo_md', 'leads', 'lojas', 'mrp_products',
  'ops_transfer_confirm', 'order_status_history', 'os_create_from_sale', 'os_vehicles', 'pdvs',
  'postos', 'prazo_config', 'profiles', 'public', 'record_app_access', 'role', 'sales', 'sem',
  'service_orders', 'stock_transfers', 'trg_ecommerce_sale_notify', 'uid', 'users',
  'vendedor_estoque', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'ti', unnest(array[
  'academy_acessos_fila', 'academy_curso', 'academy_decidir_acesso', 'academy_vejo_curso',
  'admin_audit_feed', 'bling2_nfe', 'bling_nfe', 'call_accept', 'call_cancel', 'call_decline',
  'call_end', 'call_participants', 'call_sessions', 'call_start', 'carbo_all_profiles',
  'carbo_aviso_venda_online_definir', 'carbo_aviso_venda_online_lista', 'carbo_bloqueados_acessos',
  'carbo_bug_reports', 'carbo_clientes_busca', 'carbo_demanda_activities', 'carbo_demanda_counts',
  'carbo_departments', 'carbo_faixa_preco', 'carbo_functions', 'carbo_interface_e_interna',
  'carbo_itens_para_estoque', 'carbo_login_bloqueado_tentativas', 'carbo_notif_config',
  'carbo_notif_definir', 'carbo_notif_painel', 'carbo_pronta_entrega_deduzir',
  'carbo_registrar_tentativa_bloqueada', 'carbo_set_segmento_pdv', 'carbo_status_aviso',
  'carbo_team_members', 'carbo_teto_atingido', 'carbo_teto_registrar', 'carbo_ti_ranking',
  'carbo_ti_time', 'carbo_usuario_bloqueio_log', 'carbo_usuarios_bloqueados', 'carbo_vendas_busca',
  'carbo_vendas_metrica', 'carboze_criar_recorrencia', 'carboze_order_cancel',
  'carboze_order_delete', 'carboze_orders', 'chat_ack_message', 'chat_acks',
  'chat_active_users_series', 'chat_adoption_overview', 'chat_announcement_status',
  'chat_attachments', 'chat_can_announce', 'chat_channel_members', 'chat_channel_stats',
  'chat_channels', 'chat_conversations', 'chat_create_announcement',
  'chat_create_announcement_audience', 'chat_create_group', 'chat_delete_message',
  'chat_delete_push_subscription', 'chat_departments', 'chat_directory', 'chat_edit_message',
  'chat_feed_comment', 'chat_feed_comments', 'chat_feed_create_aviso', 'chat_feed_create_kudos',
  'chat_feed_create_message', 'chat_feed_create_post', 'chat_feed_delete_post',
  'chat_feed_ensure_birthdays', 'chat_feed_highlights', 'chat_feed_list', 'chat_feed_posts',
  'chat_feed_react', 'chat_feed_reactions', 'chat_get_or_create_dm', 'chat_inactive_users',
  'chat_join_channel', 'chat_mark_delivered', 'chat_mark_read', 'chat_messages',
  'chat_onboarding_pendencies', 'chat_poll_close', 'chat_poll_create', 'chat_poll_get',
  'chat_poll_vote', 'chat_presence_ping', 'chat_profiles', 'chat_public_channels', 'chat_reactions',
  'chat_recent_announcements', 'chat_save_push_subscription', 'chat_scheduled_messages',
  'chat_search', 'chat_set_transcription', 'chat_statuses', 'chat_touch_last_seen',
  'chat_unread_counts', 'chat_user_info', 'chat_user_status', 'chat_volume_by_department',
  'crm_acompanhamento', 'crm_acompanhamento_repasses', 'crm_lead_comentar', 'crm_lead_detalhe',
  'crm_lead_orcamento_vigente', 'crm_lead_orders', 'crm_list_vendedores', 'crm_os',
  'crm_sales_lead_activities', 'crm_sales_leads', 'crm_stage_sla', 'crm_vendas', 'delete_user',
  'departments', 'discount_approval_config', 'discount_approval_tiers', 'ecommerce_orders', 'email',
  'employee_finance', 'get_last_login_summary', 'get_price_table', 'get_user_email_by_username',
  'group_call_join', 'group_call_leave', 'group_call_state', 'is_carbo_admin', 'is_carbo_md',
  'leads', 'lojas', 'mrp_products', 'ops_transfer_confirm', 'order_status_history',
  'os_create_from_sale', 'os_vehicles', 'pdvs', 'prazo_config', 'profiles', 'public',
  'record_app_access', 'role', 'sales', 'sem', 'service_orders', 'set_is_vendedor',
  'stock_transfers', 'trg_ecommerce_sale_notify', 'trg_notificacao_filtro', 'uid', 'user_roles',
  'users', 'vendedor_estoque', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'raiz', unnest(array[
  'ai_insights', 'apply_production_stock_movements', 'b2b_leads', 'bling_contacts',
  'bling_integration', 'bling_nfe', 'bling_orders', 'bling_products', 'bling_sync_log',
  'bonificacao_pap', 'can_os_advance', 'canal_metas', 'carbo_ecommerce_sku_resolve',
  'carbo_vendas_metrica', 'carbovapt_payments', 'carbovapt_requests', 'carboze_orders',
  'carboze_orders_masked', 'carboze_orders_secure', 'check_operational_capacity',
  'checklist_templates', 'clients', 'comissao_faixas', 'credit_transactions', 'crm_leads',
  'customers', 'department_functions', 'department_labels', 'department_sla_config', 'departments',
  'descarb_clients', 'descarb_sales', 'descarb_vehicles', 'ecommerce_monthly_summary',
  'ecommerce_orders', 'ecommerce_pedido_raiz', 'ecommerce_raw_summary', 'email', 'flow_audit_logs',
  'forecast_snapshots', 'freight_quotes', 'function_screen_access', 'generate_invite_token',
  'generate_os_number', 'get_last_login_summary', 'get_user_email_by_username',
  'insumo_requirement', 'inventory_lot', 'inventory_lot_consumption', 'investidores', 'is_admin',
  'is_ceo', 'leads', 'licensee_commission_statements', 'licensee_commissions',
  'licensee_gamification', 'licensee_product_stock', 'licensee_reagent_stock', 'licensee_requests',
  'licensee_stock_movements', 'licensee_subscriptions', 'licensee_users', 'licensee_wallets',
  'licensees', 'licensees_summary', 'log_governance_action', 'lojas', 'machine_consumption_history',
  'machines', 'maquinas', 'meta_ecommerce', 'mrp_bom', 'mrp_products', 'mrp_suppliers',
  'nfse_imports', 'notify_ecommerce_disconnected', 'op_suggestions', 'ops_alerts',
  'order_audit_logs', 'order_status_history', 'os_checklists', 'os_shipments', 'os_stage_access',
  'os_stage_history', 'pdv_product_stock', 'pdv_products', 'pdv_replenishment_history', 'pdv_sales',
  'pdv_sellers', 'pdv_stock_movements', 'pdv_users', 'pdvs', 'pending_actions',
  'platform_commission_rates', 'platform_connection_status', 'postos', 'production_confirmation',
  'production_confirmation_item', 'production_order_material', 'production_orders', 'products',
  'profiles', 'public', 'purchase_approval_config', 'purchase_invoices', 'purchase_orders',
  'purchase_payables', 'purchase_receivings', 'purchase_requests', 'quality_check', 'rc_analysis',
  'rc_approval_logs', 'rc_quotations', 'rc_requests', 'reagent_movements', 'record_user_login',
  'redes', 'role', 'sales', 'sales_target_defaults', 'sales_targets', 'scheduled_events', 'sem',
  'service_catalog', 'service_orders', 'sku', 'sku_bom', 'sku_product_mappings',
  'sku_warehouse_policy', 'stations', 'stock_movements', 'stock_transfers', 'subscription_plans',
  'suppliers', 'system_tokens', 'trg_ecommerce_sale_notify', 'user_access_overrides', 'users',
  'vendedor_comissao', 'vindi_orders', 'warehouse_stock', 'warehouses'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'lojas', unnest(array[
  'admin_adjust_posto_stock', 'admin_assign_carbo_account', 'admin_assign_posto_manager',
  'admin_attendance_coverage', 'admin_cobertura_imports', 'admin_commission_by_seller',
  'admin_commission_detail', 'admin_create_posto', 'admin_create_product', 'admin_create_rede',
  'admin_desfazer_import', 'admin_estado_entregas', 'admin_get_conversion', 'admin_get_global_kpis',
  'admin_get_posto_stock', 'admin_get_ranking', 'admin_get_supply_settings',
  'admin_historico_imports', 'admin_importar_atendimentos', 'admin_importar_produtividade',
  'admin_list_carbo_accounts', 'admin_list_carbo_people', 'admin_list_commission_rates',
  'admin_list_commission_unit_rates', 'admin_list_low_stock', 'admin_list_micro_depots',
  'admin_list_posto_managers', 'admin_list_posto_prices', 'admin_list_posto_sellers',
  'admin_list_postos', 'admin_list_rede_prices', 'admin_list_redes', 'admin_list_stock_movements',
  'admin_list_users', 'admin_listar_entregas', 'admin_multi_stock', 'admin_periodos_importados',
  'admin_purchase_suggestion', 'admin_remove_posto_manager', 'admin_reset_password',
  'admin_revoke_carbo_account', 'admin_set_commission_rate', 'admin_set_commission_unit_rate',
  'admin_set_posto_price', 'admin_set_posto_stock', 'admin_set_product_enabled',
  'admin_set_rede_price', 'admin_set_supply_settings', 'admin_stock_coverage',
  'admin_stock_movement_summary', 'admin_update_user', 'admin_vendas_importadas', 'carbo_accounts',
  'carbo_admin_name', 'carbo_bug_reports', 'carbo_comercial_name', 'carbo_departments',
  'carbo_functions', 'change_my_password', 'commission_of_sale', 'create_portal_user', 'customers',
  'deactivate_posto', 'deactivate_rede', 'deactivate_user', 'delete_posto', 'delete_rede',
  'delete_sale', 'delete_user', 'dono_create_posto', 'dono_get_kpis', 'dono_get_posto_stock',
  'dono_list_postos', 'dono_list_rede_commission', 'dono_list_redes',
  'dono_set_rede_commission_rate', 'email', 'foldername', 'get_frentista_ranking',
  'get_my_brand_logo', 'get_posto_kpis', 'get_posto_sales_summary', 'get_posto_stock_status',
  'get_scoped_ranking', 'get_scoped_sales_timeseries', 'import_log', 'is_admin', 'is_carbo_admin',
  'leads', 'list_my_brandables', 'list_sales', 'login_email_for', 'lojas', 'manager_adjust_stock',
  'manages_posto', 'my_commission_summary', 'postos', 'profiles', 'public', 'reactivate_posto',
  'reactivate_rede', 'reactivate_user', 'record_app_access', 'redes', 'register_sale', 'role',
  'sales', 'sem', 'set_brand_logo', 'set_my_avatar', 'set_my_email', 'set_my_profile',
  'set_sale_customer', 'uid', 'update_sale_quantities', 'users'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'md', unnest(array[
  'add_lead_activity', 'admin_adjust_posto_stock', 'admin_assign_carbo_account',
  'admin_create_micro_depot', 'admin_create_product', 'admin_list_carbo_accounts',
  'admin_list_carbo_people', 'admin_list_micros', 'admin_list_posto_prices',
  'admin_list_stock_movements', 'admin_micro_prices', 'admin_multi_stock', 'admin_reset_password',
  'admin_revoke_carbo_account', 'admin_set_micro_default_enabled',
  'admin_set_micro_suggested_price', 'admin_set_micro_supervisor', 'admin_set_posto_price',
  'admin_set_posto_stock', 'admin_set_posto_suggested_price', 'admin_set_product_enabled',
  'admin_stock_coverage', 'admin_stock_movement_summary', 'can_see_lead', 'carbo_bug_reports',
  'carbo_comercial_name', 'carbo_departments', 'carbo_functions', 'carbo_md_name',
  'change_my_password', 'complete_lead_task', 'create_lead', 'create_portal_user', 'customers',
  'deactivate_user', 'delete_sale', 'delete_user', 'dono_create_posto', 'dono_get_kpis',
  'dono_get_posto_stock', 'dono_list_postos', 'dono_list_redes', 'email', 'foldername',
  'get_frentista_ranking', 'get_my_brand_logo', 'get_scoped_ranking', 'get_scoped_sales_timeseries',
  'is_admin', 'is_carbo_admin', 'leads', 'list_lead_activities', 'list_leads', 'list_my_brandables',
  'list_price_history', 'log_lead_contact', 'login_email_for', 'lojas', 'managed_posto_ids',
  'managed_posto_ids_core', 'manager_adjust_stock', 'manages_posto', 'manages_posto_fully',
  'manda_na_casa', 'meu_micro_id', 'micro_cancel_order', 'micro_casas', 'micro_confirm_order',
  'micro_create_order', 'micro_create_order_com_cliente', 'micro_create_posto', 'micro_customers',
  'micro_dashboard_series', 'micro_delete_customer', 'micro_do_usuario', 'micro_get_customer',
  'micro_posto_ids', 'micro_postos_no_escopo', 'micro_purchase_suggestion',
  'micro_sales_by_customer', 'micro_sales_log', 'micro_save_customer', 'micro_stock_coverage',
  'micro_team', 'move_lead', 'pin_lead_activity', 'posto_stock', 'postos', 'preco_efetivo_micro',
  'products', 'profiles', 'public', 'reactivate_user', 'record_app_access', 'redes', 'role',
  'sales', 'sem', 'set_brand_logo', 'set_lead_segment', 'set_lead_waiting', 'set_my_avatar',
  'set_my_email', 'set_my_profile', 'stock_coverage_for', 'uid', 'update_lead'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'academy', unnest(array[
  'academy_atribuir', 'academy_casas', 'academy_certificado', 'academy_certificados',
  'academy_concluir_aula', 'academy_curso', 'academy_cursos', 'academy_decidir_acesso',
  'academy_definir_arquivo', 'academy_definir_capa', 'academy_e_carbo', 'academy_excluir_aula',
  'academy_excluir_curso', 'academy_excluir_modulo', 'academy_gestao_cursos', 'academy_manda',
  'academy_meus_acessos', 'academy_meus_cursos', 'academy_minha_casa', 'academy_mover',
  'academy_pedir_acesso', 'academy_pode_gravar', 'academy_pode_ler', 'academy_progresso_equipe',
  'academy_progresso_geral', 'academy_registrar_progresso', 'academy_salvar_aula',
  'academy_salvar_curso', 'academy_salvar_modulo', 'academy_status_curso', 'academy_vejo_curso',
  'carbo_bug_reports', 'carbo_departments', 'carbo_functions', 'carbo_interface_e_interna',
  'change_my_password', 'email', 'is_carbo_admin', 'is_carbo_md', 'login_email_for', 'lojas',
  'profiles', 'public', 'role', 'sales', 'sem', 'set_my_avatar', 'set_my_email', 'uid'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'licenciados', unnest(array[
  'adjust_stock', 'admin_adjust_stock', 'admin_create_internal_loja', 'admin_definir_local_maquina',
  'admin_delete_member', 'admin_estoque_alertas', 'admin_estoque_rede',
  'admin_get_closing_services', 'admin_get_commission', 'admin_get_licensees_kpis',
  'admin_get_licensees_timeseries', 'admin_get_loja_kpis', 'admin_get_loja_maquina_checks',
  'admin_get_loja_services_timeseries', 'admin_get_loja_stock_status', 'admin_get_mapa_maquinas',
  'admin_get_maquina_checks', 'admin_get_maquinas_overview', 'admin_get_porte_breakdown',
  'admin_get_porte_timeseries', 'admin_list_stock_movements', 'admin_multi_stock',
  'admin_register_service', 'admin_registrar_leituras', 'admin_set_carbo_share_pct',
  'admin_set_controls_stock', 'admin_set_loja_internal', 'admin_set_member_active',
  'admin_set_price', 'admin_set_uses_os', 'admin_stock_movement_summary', 'admin_update_member',
  'admin_upsert_maquina', 'app_settings', 'attach_os_to_service', 'can_use_os', 'cancel_service',
  'carbo_admin_name', 'carbo_bug_reports', 'carbo_departments', 'carbo_e_time_interno',
  'carbo_functions', 'carbo_licenciado_estoque_meu', 'carbo_licenciado_recebimentos',
  'carbo_nfse_dfe', 'carbo_nfse_saude', 'carbo_nfse_sync_log', 'carbo_nfse_visao',
  'carbo_share_pct', 'clients', 'colaborador_name', 'current_user_role', 'deactivate_loja',
  'deactivate_rede', 'delete_loja', 'delete_rede', 'delete_service', 'detach_os_from_service',
  'email', 'entrega_cancelar', 'entrega_confirmar', 'entrega_definir_loja',
  'entrega_registrar_sem_estoque', 'entregas_fila', 'fiscal_confirmar_sugestao',
  'fiscal_envio_da_nota', 'fiscal_faturamento_licenciados', 'fiscal_nf_dos_servicos',
  'fiscal_pedidos', 'fiscal_registrar_intencao', 'fiscal_sincronizar_adn', 'fiscal_somatorio',
  'fiscal_sugestoes', 'get_global_kpis', 'get_global_licensee_ranking',
  'get_global_revenue_monthly', 'get_global_revenue_weekly', 'get_loja_kpis',
  'get_loja_porte_breakdown', 'get_loja_porte_timeseries', 'get_loja_services_timeseries',
  'get_loja_stock_status', 'get_mecanico_ranking', 'get_my_profile', 'get_price_table',
  'get_user_email_by_username', 'leituras_conciliadas', 'lojas', 'maquinas', 'observador_name',
  'observadores', 'ops_transfer_confirm', 'os_advance_stage', 'os_cancel', 'os_claim',
  'os_close_with_balance', 'os_create', 'os_customers', 'os_delete', 'os_find_customer',
  'os_historico', 'os_photos', 'os_set_panel_analysis', 'os_set_recognition', 'os_set_vehicle',
  'os_unclaim', 'os_upsert_photo', 'os_upsert_vehicle_photo', 'os_vehicle_add',
  'os_vehicle_add_many', 'os_vehicle_execute', 'os_vehicle_remove', 'os_vehicle_set',
  'os_vehicle_set_measurements', 'os_vehicle_set_panel_analysis', 'os_vehicle_set_recognition',
  'os_vehicle_set_type', 'os_vehicles', 'profiles', 'public', 'reactivate_loja', 'reactivate_rede',
  'record_app_access', 'redes', 'register_service', 'register_services_lote', 'role', 'sales',
  'sem', 'service_generate_os', 'service_orders', 'service_photos', 'service_set_customer_type',
  'service_set_panel_analysis', 'service_update_vehicle', 'service_upsert_client',
  'service_upsert_photo', 'services', 'services_somatorio', 'set_service_performed_at', 'uid',
  'update_service_applied_by', 'update_service_notes', 'update_service_sold_by'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'hub', unnest(array[
  'academy_vejo_curso', 'carbo_push_teste', 'carbo_registrar_tentativa_bloqueada',
  'carbo_status_aviso', 'carbo_status_sonda', 'carbo_status_ultimo',
  'chat_delete_push_subscription', 'chat_push_subscriptions', 'chat_save_push_subscription',
  'email', 'get_user_email_by_username', 'is_carbo_admin', 'is_carbo_md', 'leads', 'lojas',
  'profiles', 'sales', 'sem', 'set_first_access_email', 'users'
]) on conflict do nothing;
insert into public.carbo_seg_uso(app, nome) select 'edge', unnest(array[
  'academy_curso', 'ai_insights', 'audit_logs', 'bling2_contacts', 'bling2_contas_espelho_log',
  'bling2_contas_nao_apaga_pagamento', 'bling2_contas_pagar', 'bling2_contas_receber',
  'bling2_esteira', 'bling2_integration', 'bling2_lojas', 'bling2_nfe', 'bling2_orders',
  'bling2_pedidos_compra', 'bling2_product_variations', 'bling2_products', 'bling2_sync_log',
  'bling2_vendedores', 'bling_contacts', 'bling_contas_espelho_log', 'bling_contas_pagar',
  'bling_contas_receber', 'bling_integration', 'bling_lojas', 'bling_lojas_pendentes', 'bling_nfe',
  'bling_orders', 'bling_products', 'bling_sync_log', 'can_deactivate_user', 'can_use_os',
  'carbo_carrinho_pipeline', 'carbo_config_fiscal', 'carbo_departments', 'carbo_e_time_interno',
  'carbo_ecommerce_sku_resolve', 'carbo_fone_chave', 'carbo_fulfill_config', 'carbo_fulfill_fila',
  'carbo_fulfill_log', 'carbo_gerar_codigos_pedido', 'carbo_interface_e_interna',
  'carbo_msg_disparo', 'carbo_msg_disparo_fila', 'carbo_msg_envios', 'carbo_msg_fila',
  'carbo_msg_status_meta', 'carbo_msg_templates', 'carbo_natureza_e_bonificacao', 'carbo_nfse_cnpj',
  'carbo_nfse_dfe', 'carbo_nfse_emissao_concluir', 'carbo_nfse_emissao_reservar',
  'carbo_nfse_gravar_lote', 'carbo_nfse_sync_log', 'carbo_nfse_ultimo_nsu', 'carbo_nfse_visao',
  'carbo_rastreio_fila', 'carbo_recompra_definir_link', 'carbo_set_segmento_pdv',
  'carbo_status_pela_plataforma', 'carbo_status_sonda', 'carbo_tem_app', 'carbo_user_roles',
  'carbo_usuario_bloqueio_log', 'carbo_vincula_nf', 'carbo_wa_agendadas', 'carbo_wa_agendadas_fila',
  'carbo_wa_assumir_ao_responder', 'carbo_wa_contatos', 'carbo_wa_conversas', 'carbo_wa_eventos',
  'carbo_wa_mensagens', 'carbo_wa_modelo_cabe', 'carbo_wa_modelo_status',
  'carbo_wa_modelos_atendimento', 'carbo_wa_modelos_meta', 'carbo_wa_modelos_meta_gravar',
  'carbo_wa_nao_contatar', 'carbo_wa_numeros', 'carbo_wa_qualidade_registrar', 'carbo_wa_reacoes',
  'carboze_orders', 'chat_presence', 'chat_push_subscriptions', 'clients', 'credit_transactions',
  'crm_leads', 'delete_user', 'department_labels', 'ecommerce_aguardando_bling', 'ecommerce_orders',
  'ecommerce_pedido_raiz', 'email', 'fin_bling2_baixa_config', 'fin_bling2_baixa_log',
  'fin_bling_baixa_config', 'fin_boleto_atualizar', 'fin_boleto_concluir',
  'fin_boleto_nfs_do_cliente', 'fin_boleto_reservar', 'fin_boleto_titulo', 'fin_boletos',
  'fin_cobranca_carteiras', 'fin_contas_pagar_config', 'fin_contas_pagar_log',
  'fiscal_envio_da_nota', 'fiscal_registrar_envio', 'flow_audit_logs', 'forecast_snapshots',
  'generate_invite_token', 'generate_op_from_rv', 'generate_reset_code', 'generate_temp_password',
  'generate_username', 'governance_audit_log', 'is_admin', 'is_carbo_admin', 'is_ceo',
  'is_employee', 'is_gestor', 'is_manager_or_admin', 'jwt', 'leads', 'licensee_gamification',
  'licensee_requests', 'licensee_subscriptions', 'licensee_users', 'licensee_wallets', 'licensees',
  'lojas', 'machines', 'manages_posto', 'melhorenvio_envio_vigente', 'melhorenvio_envios',
  'melhorenvio_situacao', 'meta_ads_accounts', 'meta_ads_criativos', 'meta_ads_insights_daily',
  'meta_ads_segmentos', 'meta_ads_sync_log', 'mkt_card_attachments', 'mkt_e_video', 'ml_accounts',
  'ml_conta_marcar_erro', 'ml_estoque_full', 'ml_oauth_states', 'ml_token_trocar', 'mrp_products',
  'next_username', 'notify_time_interno', 'nuvemshop_carrinhos', 'os_stage_history',
  'password_reset_codes', 'password_reset_requests', 'payt_eventos', 'postos', 'products',
  'profiles', 'public', 'purchase_orders', 'purchase_payables', 'rastreio_card', 'rastreio_envios',
  'rastreio_eventos', 'rastreio_webhook_log', 'rc_analysis', 'rc_quotations', 'rc_requests',
  'receivables', 'redes', 'role', 'sales', 'sem', 'service_catalog', 'service_orders', 'services',
  'sku', 'sku_product_mappings', 'subscription_plans', 'suppliers', 'system_tokens',
  'trg_ecommerce_numero_da_loja', 'uid', 'update_pdv_stock_on_order_confirm', 'user_known_devices',
  'user_roles', 'users', 'vindi_orders', 'warehouse_stock'
]) on conflict do nothing;


-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_calcular() — o grafo, o alcance de cada app e o PLANO
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_calcular()
returns jsonb
language plpgsql set search_path = public as $$
declare
  v_todas text[];
  v_res jsonb;
begin
  -- 0. Os objetos (relações e funções) dos schemas de NEGÓCIO.
  create temp table if not exists _seg_obj (tipo char(1), oid oid, nome text, schema text) on commit drop;
  truncate _seg_obj;
  insert into _seg_obj
  select 'r', c.oid, c.relname::text, n.nspname::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r','p','v','m','f')
     and n.nspname not in ('pg_catalog','information_schema','pg_toast','extensions','graphql','graphql_public',
                           'pgsodium','pgsodium_masks','vault','realtime','supabase_functions','net','cron',
                           'pgbouncer','supabase_migrations','_realtime','_analytics','auth','storage')
     and n.nspname not like 'pg\_%'
  union all
  select 'f', p.oid, p.proname::text, n.nspname::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prokind = 'f'
     and n.nspname not in ('pg_catalog','information_schema','pg_toast','extensions','graphql','graphql_public',
                           'pgsodium','pgsodium_masks','vault','realtime','supabase_functions','net','cron',
                           'pgbouncer','supabase_migrations','_realtime','_analytics','auth','storage')
     and n.nspname not like 'pg\_%'
     -- função que pertence a extensão não é nossa
     and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');
  create index if not exists _seg_obj_nome on _seg_obj (nome);

  -- 1. As arestas.
  truncate public.carbo_seg_arestas;

  -- (a) visão → o que ela lê. Visão do dono (sem security_invoker) lê as
  --     tabelas COMO DONO; materializada guarda o dado (ninguém lê a base).
  insert into public.carbo_seg_arestas
  select distinct 'r', v.oid,
         case when d.refclassid = 'pg_class'::regclass then 'r' else 'f' end,
         d.refobjid,
         case when d.refclassid = 'pg_class'::regclass
              then (v.relkind = 'm' or coalesce(array_to_string(v.reloptions, ','), '') !~* 'security_invoker=(true|on|1|yes)')
              else false end,
         'visao'
    from pg_class v
    join pg_rewrite rw on rw.ev_class = v.oid
    join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = rw.oid
   where v.relkind in ('v','m')
     and d.refobjid <> v.oid
     and d.refclassid in ('pg_class'::regclass, 'pg_proc'::regclass)
     and exists (select 1 from _seg_obj o where o.oid = v.oid and o.tipo = 'r');

  -- (b) função → o que o CORPO cita pelo nome. SECURITY DEFINER corta o
  --     caminho para tabela (lê como dono), não para função.
  insert into public.carbo_seg_arestas
  select distinct 'f', f.oid, o.tipo, o.oid, p.prosecdef, 'corpo'
    from _seg_obj f
    join pg_proc p on p.oid = f.oid
    cross join lateral (
      select distinct t from regexp_split_to_table(lower(p.prosrc), '[^a-z0-9_]+') t where length(t) > 2
    ) tk
    join _seg_obj o on o.nome = tk.t
   where f.tipo = 'f'
     and p.prolang in (select oid from pg_language where lanname in ('sql','plpgsql'))
     and o.oid <> f.oid;

  -- (c) tabela → função de GATILHO (roda para quem grava).
  insert into public.carbo_seg_arestas
  select distinct 'r', t.tgrelid, 'f', t.tgfoid, false, 'gatilho'
    from pg_trigger t
   where not t.tgisinternal
     and exists (select 1 from _seg_obj o where o.oid = t.tgrelid and o.tipo = 'r');

  -- (d) tabela → o que a REGRA (RLS) cita: ela roda como quem lê.
  insert into public.carbo_seg_arestas
  select distinct 'r', pol.polrelid, o.tipo, o.oid, false, 'regra'
    from pg_policy pol
    cross join lateral (
      select distinct t from regexp_split_to_table(lower(
        coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
        coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')), '[^a-z0-9_]+') t
    ) tk
    join _seg_obj o on o.nome = tk.t
   where o.oid <> pol.polrelid;

  -- (e) tabela → função de valor PADRÃO / CHECK (roda para quem grava).
  insert into public.carbo_seg_arestas
  select distinct 'r', x.rel, o.tipo, o.oid, false, 'padrao'
    from (
      select ad.adrelid as rel, pg_get_expr(ad.adbin, ad.adrelid) as expr from pg_attrdef ad
      union all
      select co.conrelid, pg_get_expr(co.conbin, co.conrelid) from pg_constraint co where co.contype = 'c' and co.conrelid <> 0
    ) x
    cross join lateral (select distinct t from regexp_split_to_table(lower(x.expr), '[^a-z0-9_]+') t) tk
    join _seg_obj o on o.nome = tk.t and o.tipo = 'f';

  -- 2. O alcance de cada app, até parar de crescer.
  truncate public.carbo_seg_alcance;
  insert into public.carbo_seg_alcance(app, tipo, oid, sob_dono)
  with recursive alc(app, tipo, oid, sob_dono) as (
    select distinct u.app, o.tipo, o.oid, false
      from public.carbo_seg_uso u
      join _seg_obj o on o.nome = u.nome
    union
    select a.app, e.para_tipo, e.para_oid, a.sob_dono or e.cruza_dono
      from alc a
      join public.carbo_seg_arestas e on e.de_tipo = a.tipo and e.de_oid = a.oid
  )
  select app, tipo, oid, sob_dono from alc;

  select array_agg(distinct f) into v_todas
    from public.carbo_seg_apps a, unnest(a.flags) f where not a.externo;

  -- 3. PLANO das tabelas: só as do `public` que têm regra `carbo_e_time_interno()`.
  truncate public.carbo_seg_plano_tabelas;
  insert into public.carbo_seg_plano_tabelas(tabela, apps, flags, acao, motivo)
  with alvo as (
    select c.oid, c.relname::text as tabela
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r','p') and c.relrowsecurity
       and exists (select 1 from pg_policies p
                    where p.schemaname = 'public' and p.tablename = c.relname
                      and (coalesce(p.qual,'') || coalesce(p.with_check,'')) ~ 'carbo_e_time_interno\(\)')
  ), quem as (
    select t.tabela,
           array_agg(distinct a.app order by a.app) filter (where a.app is not null) as apps,
           bool_or(ap.externo and ap.app <> 'edge') as externo
      from alvo t
      left join public.carbo_seg_alcance a on a.tipo = 'r' and a.oid = t.oid and not a.sob_dono and a.app <> 'edge'
      left join public.carbo_seg_apps ap on ap.app = a.app
     group by t.tabela
  ), fl as (
    select q.*, (select array_agg(distinct f order by f)
                   from public.carbo_seg_apps ap, unnest(ap.flags) f
                  where ap.app = any(coalesce(q.apps, '{}')) and not ap.externo) as flags
      from quem q
  )
  select tabela, apps, flags,
         case
           when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.tabela) then 'manter'
           when coalesce(externo, false)       then 'manter'
           when flags @> v_todas               then 'manter'
           else 'restringir' end,
         case
           when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.tabela) then 'fora do mapa (não nasceu de migração)'
           when coalesce(externo, false)       then 'um portal usa'
           when flags @> v_todas               then 'todos os apps usam'
           when flags is null                  then 'nenhuma tela usa: só admin e TI'
           else 'só os apps que usam' end
    from fl;
  update public.carbo_seg_plano_tabelas
     set flags = array['carbo_admin','carbo_ti']
   where acao = 'restringir' and flags is null;

  -- 4. PLANO das funções SECURITY DEFINER do `public`.
  truncate public.carbo_seg_plano_funcoes;
  insert into public.carbo_seg_plano_funcoes(fn_oid, assinatura, apps, flags, acao, motivo)
  with interna as (
    -- o que roda para TODO mundo que toca uma tabela: regra, padrão, gatilho,
    -- visão — e tudo o que essas funções chamam.
    with recursive ri(oid) as (
      select para_oid from public.carbo_seg_arestas
       where para_tipo = 'f' and origem in ('regra','padrao','gatilho','visao')
      union
      select e.para_oid from ri join public.carbo_seg_arestas e
        on e.de_tipo = 'f' and e.de_oid = ri.oid and e.para_tipo = 'f'
    ) select oid from ri
  ), fn as (
    select p.oid, p.proname::text as nome,
           p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as assinatura,
           p.prorettype, p.provariadic, p.prosrc, p.proretset,
           pg_get_function_result(p.oid) as resultado
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
       and p.proname !~ '__nucleo'
       and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
       and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  ), quem as (
    select fn.*,
           (select array_agg(distinct a.app order by a.app) from public.carbo_seg_alcance a
             where a.tipo = 'f' and a.oid = fn.oid) as apps
      from fn
  ), fl as (
    select q.*,
           (select array_agg(distinct f order by f) from public.carbo_seg_apps ap, unnest(ap.flags) f
             where ap.app = any(coalesce(q.apps,'{}')) and not ap.externo) as flags,
           (select bool_or(ap.externo) from public.carbo_seg_apps ap where ap.app = any(coalesce(q.apps,'{}'))) as externo
      from quem q
  )
  select oid, assinatura, apps, flags,
    case
      when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.nome) then 'manter'
      when not has_function_privilege('authenticated', fl.oid, 'execute') then 'manter'
      when fl.oid in (select oid from interna) then 'manter'
      when coalesce(externo, false) then 'manter'
      when fl.prosrc ~* 'carbo_tem_app|carbo_exige_app' then 'manter'
      when fl.provariadic <> 0 or fl.resultado ~* '\yany' or pg_get_function_identity_arguments(fl.oid) ~* '\yany'
        or (fl.proretset and fl.resultado = 'SETOF record') then 'manter'
      when flags is null then 'revogar'
      else 'proteger' end,
    case
      when not exists (select 1 from public.carbo_seg_conhecidos k where k.nome = fl.nome) then 'fora do mapa (não nasceu de migração)'
      when not has_function_privilege('authenticated', fl.oid, 'execute') then 'o login já não executa'
      when fl.oid in (select oid from interna) then 'usada por regra, gatilho, padrão ou visão'
      when coalesce(externo, false) then 'um portal ou edge function usa'
      when fl.prosrc ~* 'carbo_tem_app|carbo_exige_app' then 'já confere o app'
      when fl.provariadic <> 0 or fl.resultado ~* '\yany' or pg_get_function_identity_arguments(fl.oid) ~* '\yany'
        or (fl.proretset and fl.resultado = 'SETOF record') then 'assinatura que a troca automática não cobre: revisar à mão'
      when flags is null then 'nenhuma tela usa: só o servidor executa'
      else 'só os apps que usam' end
  from fl;

  select jsonb_build_object(
    'tabelas_restringir', (select count(*) from public.carbo_seg_plano_tabelas where acao = 'restringir'),
    'tabelas_manter',     (select count(*) from public.carbo_seg_plano_tabelas where acao = 'manter'),
    'funcoes_proteger',   (select count(*) from public.carbo_seg_plano_funcoes where acao = 'proteger'),
    'funcoes_revogar',    (select count(*) from public.carbo_seg_plano_funcoes where acao = 'revogar'),
    'funcoes_manter',     (select count(*) from public.carbo_seg_plano_funcoes where acao = 'manter'))
  into v_res;
  return v_res;
end $$;
revoke all on function public.carbo_seg_calcular() from public, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_aplicar(p_ensaio) — aplica o plano. Ensaio (padrão) faz tudo e
-- DESFAZ no fim: prova que cada troca funciona sem mudar nada.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_aplicar(p_ensaio boolean default true)
returns jsonb
language plpgsql set search_path = public as $$
declare
  r record;
  v_flags text;
  v_qual text; v_check text;
  v_n_regras int := 0; v_n_prot int := 0; v_n_rev int := 0;
  v_nucleo text; v_args text; v_argsdef text; v_res text; v_corpo text; v_vol text;
  v_chamada text; v_guarda text; v_acl jsonb; v_temout boolean;
begin
  -- O plano é SEMPRE recalculado aqui: plano velho aponta para oid de função
  -- que já mudou (casca, núcleo, reescrita) e protegeria a função errada.
  perform public.carbo_seg_calcular();
  begin
    -- ── tabelas: troca SÓ o pedaço `carbo_e_time_interno()` ──
    for r in
      select p.tablename, p.policyname, p.qual, p.with_check, pl.flags
        from pg_policies p
        join public.carbo_seg_plano_tabelas pl on pl.tabela = p.tablename and pl.acao = 'restringir'
       where p.schemaname = 'public'
         and (coalesce(p.qual,'') || coalesce(p.with_check,'')) ~ 'carbo_e_time_interno\(\)'
    loop
      v_flags := format('public.carbo_tem_app(%L::text[])', r.flags);
      v_qual  := regexp_replace(r.qual,       '(public\.)?carbo_e_time_interno\(\)', v_flags, 'g');
      v_check := regexp_replace(r.with_check, '(public\.)?carbo_e_time_interno\(\)', v_flags, 'g');
      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('regra', r.tablename || '.' || r.policyname,
              jsonb_build_object('tabela', r.tablename, 'regra', r.policyname, 'qual', r.qual, 'with_check', r.with_check));
      if v_qual is not null and v_check is not null then
        execute format('alter policy %I on public.%I using (%s) with check (%s)', r.policyname, r.tablename, v_qual, v_check);
      elsif v_qual is not null then
        execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, v_qual);
      else
        execute format('alter policy %I on public.%I with check (%s)', r.policyname, r.tablename, v_check);
      end if;
      v_n_regras := v_n_regras + 1;
    end loop;

    -- ── funções que só o SERVIDOR usa: tira o EXECUTE do login ──
    for r in
      select pf.fn_oid, p.proname, pg_get_function_identity_arguments(p.oid) as args, p.proacl
        from public.carbo_seg_plano_funcoes pf join pg_proc p on p.oid = pf.fn_oid
       where pf.acao = 'revogar'
    loop
      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('revogada', r.proname || '(' || r.args || ')',
              jsonb_build_object('nome', r.proname, 'args', r.args, 'acl', coalesce(r.proacl::text, '')));
      execute format('revoke execute on function public.%I(%s) from public, anon, authenticated', r.proname, r.args);
      execute format('grant execute on function public.%I(%s) to service_role', r.proname, r.args);
      v_n_rev := v_n_rev + 1;
    end loop;

    -- ── funções das telas: a original vira `<nome>__nucleo` (só o servidor
    --    executa) e no lugar dela nasce uma casca com a MESMA assinatura que
    --    confere o app e chama o núcleo. Funciona igual para sql e plpgsql, e
    --    quem chamava pelo nome (tela, outra função) passa a passar pela guarda.
    for r in
      select pf.fn_oid, pf.flags, p.*
        from public.carbo_seg_plano_funcoes pf join pg_proc p on p.oid = pf.fn_oid
       where pf.acao = 'proteger'
    loop
      v_args    := pg_get_function_identity_arguments(r.fn_oid);
      v_argsdef := pg_get_function_arguments(r.fn_oid);
      v_res     := pg_get_function_result(r.fn_oid);
      v_nucleo  := left(r.proname, 40) || '__nucleo'
                   || case when (select count(*) from pg_proc p2 where p2.pronamespace = r.pronamespace and p2.proname = r.proname) > 1
                           then '_' || r.fn_oid::text else '' end;
      v_temout  := coalesce(r.proargmodes::text[] && array['o','t','b'], false);
      v_vol     := case r.provolatile when 'v' then 'volatile' else 'stable' end;
      v_guarda  := format('public.carbo_exige_app(%L::text[])', r.flags);
      select coalesce(string_agg('$' || i, ', ' order by i), '') into v_chamada
        from generate_series(1, r.pronargs) i;

      select coalesce(jsonb_agg(jsonb_build_object('quem', case when a.grantee = 0 then 'public' else a.grantee::regrole::text end)), '[]'::jsonb)
        into v_acl
        from aclexplode(coalesce(r.proacl, acldefault('f', r.proowner))) a
       where a.privilege_type = 'EXECUTE';

      insert into public.carbo_seg_aplicado(tipo, objeto, antes)
      values ('funcao', r.proname || '(' || v_args || ')',
              jsonb_build_object('nome', r.proname, 'nucleo', v_nucleo, 'args', v_args, 'acl', v_acl));

      -- Função protegida antes e REESCRITA depois por `create or replace` (que
      -- passa por cima da casca): o núcleo velho é o código ANTIGO — sai, e a
      -- versão nova vira o núcleo.
      if exists (select 1 from pg_proc p2
                  where p2.pronamespace = r.pronamespace and p2.proname = v_nucleo
                    and pg_get_function_identity_arguments(p2.oid) = v_args) then
        execute format('drop function public.%I(%s)', v_nucleo, v_args);
      end if;
      execute format('alter function public.%I(%s) rename to %I', r.proname, v_args, v_nucleo);
      execute format('revoke all on function public.%I(%s) from public, anon, authenticated', v_nucleo, v_args);
      execute format('grant execute on function public.%I(%s) to service_role', v_nucleo, v_args);

      if r.proretset or v_temout then
        v_corpo := format('select * from public.%I(%s) where %s', v_nucleo, v_chamada, v_guarda);
      elsif r.prorettype = 'void'::regtype then
        v_corpo := format('select %s; select public.%I(%s);', v_guarda, v_nucleo, v_chamada);
      else
        v_corpo := format('select case when %s then public.%I(%s) end', v_guarda, v_nucleo, v_chamada);
      end if;

      execute format(
        'create function public.%I(%s) returns %s language sql %s security definer set search_path = public as %L',
        r.proname, v_argsdef, v_res, v_vol, v_corpo);
      execute format('revoke all on function public.%I(%s) from public, anon', r.proname, v_args);
      execute format('grant execute on function public.%I(%s) to authenticated, service_role', r.proname, v_args);
      execute format('comment on function public.%I(%s) is %L', r.proname, v_args,
        'Casca de segurança (20261208): confere o app (' || array_to_string(r.flags, ', ') || ') e chama ' || v_nucleo || '.');
      v_n_prot := v_n_prot + 1;
    end loop;

    if p_ensaio then
      raise exception '__ensaio__';
    end if;
    notify pgrst, 'reload schema';
  exception when raise_exception then
    if sqlerrm <> '__ensaio__' then raise; end if;
  end;
  return jsonb_build_object('ensaio', p_ensaio, 'regras', v_n_regras,
                            'funcoes_protegidas', v_n_prot, 'funcoes_revogadas', v_n_rev);
end $$;
revoke all on function public.carbo_seg_aplicar(boolean) from public, anon, authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- carbo_seg_desfazer() — devolve tudo ao que era, do último para o primeiro.
-- ═══════════════════════════════════════════════════════════════════════════
create or replace function public.carbo_seg_desfazer()
returns jsonb
language plpgsql set search_path = public as $$
declare
  r record; q text; v_n int := 0;
begin
  for r in select * from public.carbo_seg_aplicado where desfeito_em is null order by id desc loop
    if r.tipo = 'regra' then
      if r.antes->>'qual' is not null and r.antes->>'with_check' is not null then
        execute format('alter policy %I on public.%I using (%s) with check (%s)',
          r.antes->>'regra', r.antes->>'tabela', r.antes->>'qual', r.antes->>'with_check');
      elsif r.antes->>'qual' is not null then
        execute format('alter policy %I on public.%I using (%s)', r.antes->>'regra', r.antes->>'tabela', r.antes->>'qual');
      else
        execute format('alter policy %I on public.%I with check (%s)', r.antes->>'regra', r.antes->>'tabela', r.antes->>'with_check');
      end if;
    elsif r.tipo = 'funcao' then
      execute format('drop function if exists public.%I(%s)', r.antes->>'nome', r.antes->>'args');
      execute format('alter function public.%I(%s) rename to %I', r.antes->>'nucleo', r.antes->>'args', r.antes->>'nome');
      for q in select x->>'quem' from jsonb_array_elements(r.antes->'acl') x loop
        execute format('grant execute on function public.%I(%s) to %s', r.antes->>'nome', r.antes->>'args',
                       case when q = 'public' then 'public' else quote_ident(q) end);
      end loop;
    elsif r.tipo = 'revogada' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.antes->>'nome', r.antes->>'args');
    end if;
    update public.carbo_seg_aplicado set desfeito_em = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  notify pgrst, 'reload schema';
  return jsonb_build_object('desfeitos', v_n);
end $$;
revoke all on function public.carbo_seg_desfazer() from public, anon, authenticated;



-- ═══════════════════════════════════════════════════════════════════════════
-- Calcula o plano e ENSAIA a aplicação inteira (tudo é desfeito no fim).
-- ⚠️ Falha do ensaio NÃO derruba a migração: ela roda pela integração, sem
-- ninguém ler, e abortar aqui travaria todas as migrações seguintes. O
-- resultado (bom ou ruim) fica em `carbo_seg_ensaio` para a consulta ler.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.carbo_seg_ensaio (
  feito_em timestamptz not null default now(),
  ok       boolean not null,
  detalhe  text
);
alter table public.carbo_seg_ensaio enable row level security;
revoke all on public.carbo_seg_ensaio from anon, authenticated;

do $$
declare v_plano jsonb; v_ensaio jsonb;
begin
  v_plano  := public.carbo_seg_calcular();
  v_ensaio := public.carbo_seg_aplicar(true);
  if exists (select 1 from public.carbo_seg_aplicado) then
    raise exception 'o ensaio deixou rastro em carbo_seg_aplicado — não deveria';
  end if;
  insert into public.carbo_seg_ensaio(ok, detalhe)
  values (true, jsonb_build_object('plano', v_plano, 'ensaio', v_ensaio)::text);
exception when others then
  raise warning 'segurança: o ensaio falhou: % (%)', sqlerrm, sqlstate;
  insert into public.carbo_seg_ensaio(ok, detalhe) values (false, sqlstate || ' · ' || sqlerrm);
end $$;
