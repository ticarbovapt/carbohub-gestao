-- ═══════════════════════════════════════════════════════════════════════════
-- NF de compra (fornecedor): o bucket `purchase-invoices` vira PRIVADO.
--
-- Nasceu público (20260712080003) para o `getPublicUrl` funcionar: a URL da NF
-- de fornecedor abria SEM LOGIN, para quem a tivesse. E a leitura pelo login
-- era de qualquer autenticado — inclusive lojista e licenciado, que usam a
-- MESMA `profiles`.
--
-- Hoje: privado, e ler/gravar só quem tem o app Finanças (ou é admin, pela
-- `carbo_tem_app`). O Finanças passou a pedir URL ASSINADA no clique
-- (`InvoicesList.tsx`), tirando o caminho da URL antiga que `file_url` guarda —
-- as NFs já lançadas continuam abrindo.
-- ⚠️ Front no ar antes desta migração: o link assinado funciona com o bucket
-- público também; nada quebra em nenhuma ordem.
-- ═══════════════════════════════════════════════════════════════════════════

update storage.buckets set public = false where id = 'purchase-invoices';

drop policy if exists "purchase_invoices_read" on storage.objects;
create policy "purchase_invoices_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'purchase-invoices'
         and (select public.carbo_tem_app(array['carbo_financas'])));

drop policy if exists "purchase_invoices_write" on storage.objects;
create policy "purchase_invoices_write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'purchase-invoices'
              and (select public.carbo_tem_app(array['carbo_financas'])));

drop policy if exists "purchase_invoices_update" on storage.objects;
create policy "purchase_invoices_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'purchase-invoices'
         and (select public.carbo_tem_app(array['carbo_financas'])));
