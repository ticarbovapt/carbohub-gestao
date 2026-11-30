-- Substitui o mapa real pelo mapa do TESTE
truncate public.carbo_seg_conhecidos;
insert into public.carbo_seg_conhecidos select unnest(array['t_fin','t_todos','t_ninguem','t_portal','t_base','t_lida_por_fn','t_trig','t_log',
  'v_base','f_inv_le','fin_resumo','crm_json','crm_void','fin_out','fin_sobrecarga','so_servidor','na_regra','do_portal','ja_confere','chama_outra']);
truncate public.carbo_seg_uso;
insert into public.carbo_seg_uso values
 ('financas','t_fin'),('financas','fin_resumo'),('financas','fin_out'),('financas','fin_sobrecarga'),
 ('crm','crm_json'),('crm','crm_void'),('crm','ja_confere'),('crm','chama_outra'),
 ('ops','v_base'),('mkt','f_inv_le'),('atendimento','t_trig'),('lojas','t_portal'),('lojas','do_portal'),
 ('admin','t_todos'),('atendimento','t_todos'),('crm','t_todos'),('financas','t_todos'),('mkt','t_todos'),('ops','t_todos'),('prevendas','t_todos'),('ti','t_todos'),('raiz','t_todos');
