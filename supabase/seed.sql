-- Datos de prueba, SOLO para local y CI. `db push` no los envía a producción.

insert into public.categories (name, slug, status, nav_order, seo_description) values
  ('Joyería', 'joyeria', 'active', 1, 'Aretes, dijes, cadenas y sets, con envío a todo Costa Rica.'),
  ('Bolsos', 'bolsos', 'active', 2, 'Bandoleras, totes y clutch, con envío a todo Costa Rica.'),
  ('Zapatos', 'zapatos', 'active', 3, 'Zapatos con guía de tallas EU, US y centímetros.'),
  ('Ropa', 'ropa', 'draft', 4, null);

insert into public.categories (parent_id, name, slug, status, nav_order)
select c.id, v.name, v.slug, 'active', v.nav_order
from public.categories c,
  (values ('Plata 925', 'plata-925', 1), ('Aretes', 'aretes', 2), ('Dijes', 'dijes', 3), ('Cadenas', 'cadenas', 4), ('Sets', 'sets', 5))
    as v (name, slug, nav_order)
where c.full_path = 'joyeria';

insert into public.categories (name, slug, status, show_in_nav, redirect_to_id)
select 'Joyas', 'joyas', 'redirected', false, id from public.categories where full_path = 'joyeria';

insert into public.products (name, slug, product_type, is_set, is_featured, description, attributes) values
  ('Dije corazón', 'dije-corazon-plata-925', 'joyeria', false, true, 'Dije de corazón con acabado pulido.', '{"material": "Plata 925", "alto_mm": 14, "ancho_mm": 12, "incluye_cadena": false}'),
  ('Cadena veneciana', 'cadena-veneciana-plata-925', 'joyeria', false, true, 'Cadena de eslabón veneciano.', '{"material": "Plata 925", "grosor_mm": 1}'),
  ('Aretes de esmeralda', 'aretes-esmeralda-natural', 'joyeria', false, true, 'Par único con esmeraldas naturales.', '{"material": "Plata 925", "piedra": "Esmeralda", "naturaleza_piedra": "natural", "certificado": true}'),
  ('Argollas lisas', 'argollas-lisas', 'joyeria', false, false, 'Argollas livianas de uso diario.', '{"material": "Baño de oro", "diametro_mm": 20}'),
  ('Set corazón con cadena', 'set-corazon-con-cadena', 'joyeria', true, true, 'El dije corazón con su cadena de 45 cm.', '{"material": "Plata 925"}'),
  ('Bolso bandolera Lía', 'bolso-bandolera-lia', 'bolso', false, true, 'Bandolera compacta con cierre.', '{"tipo": "bandolera", "capacidad": "Teléfono de 6,7 pulgadas, billetera larga, lentes y llaves"}'),
  ('Sandalia Nora', 'sandalia-nora', 'zapato', false, false, 'Sandalia de tacón bajo.', '{"horma": "Horma fiel"}'),
  ('Anillo en preparación', 'anillo-en-preparacion', 'joyeria', false, false, '', '{}');

insert into public.product_variants (product_id, sku, options, label, price, compare_at_price, position)
select p.id, v.sku, v.options::jsonb, v.label, v.price, v.compare_at, v.position
from (values
  ('dije-corazon-plata-925', 'DIJ-COR', '{}', 'Única', 18500, null, 0),
  ('cadena-veneciana-plata-925', 'CAD-VEN-40', '{"largo": "40 cm"}', '40 cm', 14500, null, 0),
  ('cadena-veneciana-plata-925', 'CAD-VEN-45', '{"largo": "45 cm"}', '45 cm', 15500, null, 1),
  ('cadena-veneciana-plata-925', 'CAD-VEN-50', '{"largo": "50 cm"}', '50 cm', 16500, null, 2),
  ('aretes-esmeralda-natural', 'ARE-ESM', '{}', 'Única', 145000, null, 0),
  ('argollas-lisas', 'ARE-ARG', '{}', 'Única', 9500, 12000, 0),
  ('set-corazon-con-cadena', 'SET-COR-45', '{}', 'Única', 31000, 34000, 0),
  ('bolso-bandolera-lia', 'BOL-LIA-NEG', '{"color": "Negro"}', 'Negro', 42000, null, 0),
  ('bolso-bandolera-lia', 'BOL-LIA-GRI', '{"color": "Gris"}', 'Gris', 42000, null, 1),
  ('sandalia-nora', 'ZAP-NOR-36', '{"talla": "36"}', '36', 36500, null, 0),
  ('sandalia-nora', 'ZAP-NOR-37', '{"talla": "37"}', '37', 36500, null, 1),
  ('sandalia-nora', 'ZAP-NOR-38', '{"talla": "38"}', '38', 36500, null, 2),
  ('anillo-en-preparacion', 'ANI-PRE', '{"talla": "7"}', '7', 22000, null, 0)
) as v (slug, sku, options, label, price, compare_at, position)
join public.products p on p.slug = v.slug;

-- El stock entra por la misma vía que en producción: así sus movimientos cuadran.
select public.adjust_inventory(v.id, s.stock, 'admin_adjust', 'seed', 'Inventario inicial')
from (values ('DIJ-COR', 3), ('CAD-VEN-40', 4), ('CAD-VEN-45', 2), ('ARE-ESM', 1), ('ARE-ARG', 6), ('BOL-LIA-NEG', 2), ('BOL-LIA-GRI', 1), ('ZAP-NOR-36', 1), ('ZAP-NOR-37', 2), ('ANI-PRE', 1))
  as s (sku, stock)
join public.product_variants v on v.sku = s.sku;

insert into public.set_components (set_variant_id, component_variant_id, position)
select s.id, c.id, c.position
from public.product_variants s, public.product_variants c
where s.sku = 'SET-COR-45' and c.sku in ('DIJ-COR', 'CAD-VEN-45');

insert into public.product_categories (product_id, category_id, is_primary)
select p.id, c.id, v.is_primary
from (values
  ('dije-corazon-plata-925', 'joyeria/dijes', true),
  ('dije-corazon-plata-925', 'joyeria/plata-925', false),
  ('cadena-veneciana-plata-925', 'joyeria/cadenas', true),
  ('cadena-veneciana-plata-925', 'joyeria/plata-925', false),
  ('aretes-esmeralda-natural', 'joyeria/aretes', true),
  ('aretes-esmeralda-natural', 'joyeria/plata-925', false),
  ('argollas-lisas', 'joyeria/aretes', true),
  ('set-corazon-con-cadena', 'joyeria/sets', true),
  ('set-corazon-con-cadena', 'joyeria/plata-925', false),
  ('bolso-bandolera-lia', 'bolsos', true),
  ('sandalia-nora', 'zapatos', true)
) as v (slug, path, is_primary)
join public.products p on p.slug = v.slug
join public.categories c on c.full_path = v.path;

insert into public.product_relations (product_id, related_product_id, kind)
select a.id, b.id, 'complement' from public.products a, public.products b
where a.slug = 'dije-corazon-plata-925' and b.slug = 'cadena-veneciana-plata-925';

insert into public.collections (name, slug, description, is_active) values
  ('Esenciales', 'esenciales', 'Piezas de uso diario.', true),
  ('Próxima colección', 'proxima-coleccion', '', false);

insert into public.product_collections (product_id, collection_id)
select p.id, c.id from public.products p, public.collections c
where c.slug = 'esenciales' and p.slug in ('argollas-lisas', 'cadena-veneciana-plata-925');

-- Al final: publicar exige categoría principal, variantes y piezas.
update public.products set status = 'active' where slug <> 'anillo-en-preparacion';
