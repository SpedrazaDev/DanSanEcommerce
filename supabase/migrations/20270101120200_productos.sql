-- =============================================================================
-- Productos, variantes, sets, fotos, colecciones y relaciones
-- =============================================================================
create type public.product_status as enum ('draft', 'active', 'archived');

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (btrim(name) <> ''),
  -- /producto/[slug]. No cambia después de la primera publicación.
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Decide la ficha técnica y los filtros (lib/catalog/attribute-schemas.ts, Fase 4).
  product_type    text not null check (product_type in ('joyeria', 'bolso', 'zapato', 'ropa')),
  -- Un set no tiene stock propio: usa el de sus piezas (set_components).
  is_set          boolean not null default false,
  status          public.product_status not null default 'draft',
  published_at    timestamptz,
  is_featured     boolean not null default false,
  description     text not null default '',
  attributes      jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  seo_title       text,
  seo_description text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint products_id_is_set_key unique (id, is_set)
);
alter table public.products enable row level security;

create index products_active_idx on public.products (published_at desc) where status = 'active';

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Variantes: lo que se compra. Todo producto tiene al menos una.
-- -----------------------------------------------------------------------------
create table public.product_variants (
  id                 uuid primary key default gen_random_uuid(),
  product_id         uuid not null,
  -- Copia de products.is_set (la llena un trigger). Permite exigir con CHECK y
  -- claves foráneas que un set no tenga stock ni contenga otro set.
  is_set             boolean not null,
  sku                text not null unique check (btrim(sku) <> ''),
  -- {"talla": "37", "color": "Negro"}; {} si es única.
  options            jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object'),
  label              text not null default 'Única' check (btrim(label) <> ''),
  -- El precio vive solo acá. Colones enteros, precio final.
  price              integer not null check (price > 0),
  compare_at_price   integer,
  -- Solo cambian por RPC (Fase 2).
  available_quantity integer not null default 0 check (available_quantity >= 0),
  reserved_quantity  integer not null default 0 check (reserved_quantity >= 0),
  is_active          boolean not null default true,
  position           integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint product_variants_product_fkey foreign key (product_id, is_set)
    references public.products (id, is_set) on update cascade on delete cascade,
  constraint product_variants_options_key unique (product_id, options),
  constraint product_variants_id_is_set_key unique (id, is_set),
  constraint product_variants_id_product_key unique (id, product_id),
  constraint product_variants_compare_at check (compare_at_price > price),
  constraint product_variants_set_without_stock check (not is_set or (available_quantity = 0 and reserved_quantity = 0))
);
alter table public.product_variants enable row level security;

create trigger product_variants_set_updated_at
  before update on public.product_variants
  for each row execute function public.set_updated_at();

create function public.product_variants_fill_is_set()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select p.is_set into new.is_set from public.products p where p.id = new.product_id;
  if not found then
    raise exception 'product_not_found' using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger product_variants_fill_is_set
  before insert on public.product_variants
  for each row execute function public.product_variants_fill_is_set();

-- -----------------------------------------------------------------------------
-- Piezas de un set: variante con variante (p. ej. el dije + la cadena de 45 cm)
-- -----------------------------------------------------------------------------
create table public.set_components (
  set_variant_id       uuid not null,
  component_variant_id uuid not null,
  quantity             integer not null default 1 check (quantity > 0),
  position             integer not null default 0,
  set_is_set           boolean not null generated always as (true) stored,
  component_is_set     boolean not null generated always as (false) stored,
  primary key (set_variant_id, component_variant_id),
  constraint set_components_set_fkey foreign key (set_variant_id, set_is_set)
    references public.product_variants (id, is_set) on delete cascade,
  constraint set_components_component_fkey foreign key (component_variant_id, component_is_set)
    references public.product_variants (id, is_set) on delete restrict
);
alter table public.set_components enable row level security;

create index set_components_component_idx on public.set_components (component_variant_id);

-- -----------------------------------------------------------------------------
-- Categorías del producto: varias, con una principal (migas de pan)
-- -----------------------------------------------------------------------------
create table public.product_categories (
  product_id  uuid not null references public.products (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  is_primary  boolean not null default false,
  primary key (product_id, category_id)
);
alter table public.product_categories enable row level security;

create unique index product_categories_one_primary_idx on public.product_categories (product_id) where is_primary;
create index product_categories_category_idx on public.product_categories (category_id);

-- -----------------------------------------------------------------------------
-- Publicación
-- -----------------------------------------------------------------------------
create function public.products_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.published_at is not null then
    if new.slug <> old.slug then
      raise exception 'product_slug_immutable' using hint = 'La URL de un producto ya publicado no cambia.';
    end if;
    new.published_at := old.published_at;
  end if;

  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active' or old.is_set <> new.is_set) then
    if not exists (select 1 from public.product_categories pc where pc.product_id = new.id and pc.is_primary) then
      raise exception 'product_without_primary_category' using hint = 'Elija la categoría principal antes de publicar.';
    end if;
    if not exists (select 1 from public.product_variants v where v.product_id = new.id and v.is_active) then
      raise exception 'product_without_variants' using hint = 'Agregue al menos una variante activa antes de publicar.';
    end if;
    if new.is_set and exists (
      select 1 from public.product_variants v
      where v.product_id = new.id and v.is_active
        and not exists (select 1 from public.set_components sc where sc.set_variant_id = v.id)
    ) then
      raise exception 'set_without_components' using hint = 'Indique qué piezas incluye el set.';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end;
$$;

create trigger products_validate
  before insert or update on public.products
  for each row execute function public.products_validate();

-- Un borrador se puede borrar; lo que ya tuvo URL pública, solo archivar.
create function public.products_block_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.published_at is not null then
    raise exception 'product_delete_blocked' using hint = 'Archive el producto en lugar de borrarlo.';
  end if;
  return old;
end;
$$;

create trigger products_block_delete
  before delete on public.products
  for each row execute function public.products_block_delete();

-- -----------------------------------------------------------------------------
-- Fotos (R2). La primera por `position` es la portada.
-- -----------------------------------------------------------------------------
create table public.product_media (
  id          uuid primary key default gen_random_uuid(),
  product_id  uuid not null references public.products (id) on delete cascade,
  -- Foto propia de una variante (p. ej. un color) del mismo producto.
  variant_id  uuid,
  -- Video: Fase 2 del negocio.
  kind        text not null default 'image' check (kind in ('image')),
  storage_key text not null check (btrim(storage_key) <> ''),
  alt         text not null check (btrim(alt) <> ''),
  width       integer not null check (width > 0),
  height      integer not null check (height > 0),
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint product_media_variant_fkey foreign key (variant_id, product_id)
    references public.product_variants (id, product_id) on delete set null (variant_id)
);
alter table public.product_media enable row level security;

create index product_media_product_idx on public.product_media (product_id, position);
create index product_media_variant_idx on public.product_media (variant_id) where variant_id is not null;

-- -----------------------------------------------------------------------------
-- Colecciones y productos relacionados
-- -----------------------------------------------------------------------------
create table public.collections (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '',
  is_active   boolean not null default false,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.collections enable row level security;

create trigger collections_set_updated_at
  before update on public.collections
  for each row execute function public.set_updated_at();

create table public.product_collections (
  product_id    uuid not null references public.products (id) on delete cascade,
  collection_id uuid not null references public.collections (id) on delete cascade,
  position      integer not null default 0,
  primary key (product_id, collection_id)
);
alter table public.product_collections enable row level security;

create index product_collections_collection_idx on public.product_collections (collection_id, position);

create table public.product_relations (
  product_id         uuid not null references public.products (id) on delete cascade,
  related_product_id uuid not null references public.products (id) on delete cascade,
  -- manual = recomendación elegida a mano; complement = dije → cadena compatible.
  kind               text not null check (kind in ('manual', 'complement')),
  position           integer not null default 0,
  primary key (product_id, related_product_id, kind),
  constraint product_relations_not_self check (product_id <> related_product_id)
);
alter table public.product_relations enable row level security;

create index product_relations_related_idx on public.product_relations (related_product_id);

-- -----------------------------------------------------------------------------
-- Disponibilidad pública, única fuente para la tienda.
--
-- Corre con los permisos de su dueño a propósito: con los del visitante, RLS
-- escondería una pieza en borrador y el set parecería disponible. Por eso filtra
-- acá mismo lo publicado y no expone nada más que la cantidad.
-- -----------------------------------------------------------------------------
create view public.variant_availability
with (security_invoker = false, security_barrier = true)
as
select
  v.id as variant_id,
  v.product_id,
  v.is_set,
  case
    when not v.is_set then v.available_quantity
    else coalesce((
      select min(case when cp.status = 'active' and c.is_active then c.available_quantity / sc.quantity else 0 end)
      from public.set_components sc
      join public.product_variants c on c.id = sc.component_variant_id
      join public.products cp on cp.id = c.product_id
      where sc.set_variant_id = v.id
    ), 0)
  end as available_quantity
from public.product_variants v
join public.products p on p.id = v.product_id
where p.status = 'active' and v.is_active;
