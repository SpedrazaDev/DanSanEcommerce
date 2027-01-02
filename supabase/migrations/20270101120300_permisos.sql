-- =============================================================================
-- Permisos. Dos capas: GRANT decide tablas y columnas; RLS decide filas.
-- =============================================================================

-- Por si el proyecto ya otorgó permisos automáticos al crear las tablas.
revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Público (con o sin sesión): solo lectura de lo publicado
-- -----------------------------------------------------------------------------
grant select on
  public.categories, public.products, public.set_components, public.product_categories,
  public.product_media, public.collections, public.product_collections, public.product_relations,
  public.variant_availability
to anon, authenticated;

-- Sin las cantidades: la disponibilidad se lee en variant_availability, que
-- también resuelve los sets.
grant select (id, product_id, is_set, sku, options, label, price, compare_at_price, is_active, position)
  on public.product_variants to anon, authenticated;

grant select (key, value, is_public) on public.store_settings to anon, authenticated;

grant execute on function public.is_category_visible(public.category_status) to anon, authenticated, service_role;
grant execute on function public.resolve_category_path(text) to anon, authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

create policy "público: categorías visibles" on public.categories
  for select to anon, authenticated using (public.is_category_visible(status));

create policy "público: productos activos" on public.products
  for select to anon, authenticated using (status = 'active');

create policy "público: variantes activas" on public.product_variants
  for select to anon, authenticated
  using (is_active and exists (select 1 from public.products p where p.id = product_id and p.status = 'active'));

create policy "público: piezas de sets activos" on public.set_components
  for select to anon, authenticated
  using (
    exists (select 1 from public.product_variants v where v.id = set_variant_id)
    and exists (select 1 from public.product_variants v where v.id = component_variant_id)
  );

create policy "público: de productos y categorías visibles" on public.product_categories
  for select to anon, authenticated
  using (
    exists (select 1 from public.products p where p.id = product_id and p.status = 'active')
    and exists (select 1 from public.categories c where c.id = category_id and public.is_category_visible(c.status))
  );

create policy "público: fotos de productos activos" on public.product_media
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.status = 'active'));

create policy "público: colecciones activas" on public.collections
  for select to anon, authenticated using (is_active);

create policy "público: de colecciones y productos activos" on public.product_collections
  for select to anon, authenticated
  using (
    exists (select 1 from public.products p where p.id = product_id and p.status = 'active')
    and exists (select 1 from public.collections c where c.id = collection_id and c.is_active)
  );

create policy "público: relaciones entre productos activos" on public.product_relations
  for select to anon, authenticated
  using (
    exists (select 1 from public.products p where p.id = product_id and p.status = 'active')
    and exists (select 1 from public.products p where p.id = related_product_id and p.status = 'active')
  );

create policy "público: ajustes públicos" on public.store_settings
  for select to anon, authenticated using (is_public);

-- admin_users no lleva política ni GRANT para el público: nadie la lee.

-- -----------------------------------------------------------------------------
-- Servidor (service_role): omite RLS, pero no los GRANT
-- -----------------------------------------------------------------------------
grant select, insert, update, delete on
  public.admin_users, public.store_settings, public.products, public.set_components,
  public.product_categories, public.product_media, public.collections, public.product_collections,
  public.product_relations
to service_role;

grant select, insert, update on public.categories to service_role;
grant select on public.variant_availability to service_role;

-- El stock queda fuera: solo lo cambian las RPC de la Fase 2.
grant select, delete on public.product_variants to service_role;
grant insert (id, product_id, sku, options, label, price, compare_at_price, is_active, position)
  on public.product_variants to service_role;
grant update (sku, options, label, price, compare_at_price, is_active, position)
  on public.product_variants to service_role;
