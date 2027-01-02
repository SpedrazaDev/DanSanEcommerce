-- =============================================================================
-- Categorías: árbol de hasta 3 niveles que nunca se borra, cambia de estado
-- =============================================================================
create type public.category_status as enum ('draft', 'active', 'paused', 'redirected', 'archived');

create table public.categories (
  id              uuid primary key default gen_random_uuid(),
  parent_id       uuid references public.categories (id) on delete restrict,
  name            text not null check (btrim(name) <> ''),
  slug            text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Calculados por trigger: "joyeria/aretes" y 2.
  full_path       text not null unique,
  depth           smallint not null,
  status          public.category_status not null default 'draft',
  -- Destino por id y no por texto: renombrar el destino no rompe la redirección.
  redirect_to_id  uuid references public.categories (id) on delete restrict,
  show_in_nav     boolean not null default true,
  nav_order       integer not null default 0,
  is_indexable    boolean not null default true,
  seo_title       text,
  seo_description text,
  seo_intro       text,
  og_image_key    text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint categories_max_depth check (depth between 1 and 3),
  constraint categories_redirect_target check ((status = 'redirected') = (redirect_to_id is not null)),
  -- Rutas propias de la tienda. Solo chocan en el primer nivel.
  constraint categories_reserved_slug check (
    parent_id is not null or slug not in (
      'producto', 'carrito', 'checkout', 'pedido', 'admin', 'api', 'buscar', 'ofertas', 'legal',
      'reclamos', 'feeds', 'img', 'dev', 'brand', 'newsletter'
    )
  )
);
alter table public.categories enable row level security;

create index categories_parent_id_idx on public.categories (parent_id);
create index categories_redirect_to_id_idx on public.categories (redirect_to_id) where redirect_to_id is not null;
create index categories_nav_idx on public.categories (nav_order) where status = 'active' and show_in_nav;

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- ¿Responde 200 al público?
create function public.is_category_visible(p_status public.category_status)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_status in ('active', 'paused') $$;

-- Calcula la ruta y cuida que el árbol siga siendo válido.
create function public.categories_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent public.categories;
  v_target public.category_status;
begin
  -- Un cambio del árbol a la vez: dos movimientos simultáneos podrían formar un
  -- ciclo que ninguno de los dos ve.
  perform pg_advisory_xact_lock(hashtext('public.categories'));

  if new.parent_id is null then
    new.full_path := new.slug;
    new.depth := 1;
  else
    if exists (
      with recursive ancestors as (
        select c.id, c.parent_id from public.categories c where c.id = new.parent_id
        union
        select c.id, c.parent_id from public.categories c join ancestors a on c.id = a.parent_id
      )
      select 1 from ancestors where id = new.id
    ) or new.parent_id = new.id then
      raise exception 'category_cycle' using hint = 'Una categoría no puede quedar dentro de sí misma.';
    end if;

    select * into v_parent from public.categories where id = new.parent_id;
    if not found then
      raise exception 'category_parent_not_found' using errcode = 'foreign_key_violation';
    end if;
    new.full_path := v_parent.full_path || '/' || new.slug;
    new.depth := v_parent.depth + 1;

    if public.is_category_visible(new.status) and not public.is_category_visible(v_parent.status) then
      raise exception 'category_parent_hidden' using hint = 'Publique primero la categoría superior.';
    end if;
  end if;

  if tg_op = 'UPDATE'
     and public.is_category_visible(old.status) and not public.is_category_visible(new.status)
     and exists (
       select 1 from public.categories c where c.parent_id = new.id and public.is_category_visible(c.status)
     ) then
    raise exception 'category_has_visible_children' using hint = 'Oculte o mueva primero sus subcategorías.';
  end if;

  if new.redirect_to_id is not null then
    if new.redirect_to_id = new.id or exists (
      with recursive hops as (
        select c.id, c.redirect_to_id from public.categories c where c.id = new.redirect_to_id
        union
        select c.id, c.redirect_to_id from public.categories c join hops h on c.id = h.redirect_to_id
      )
      select 1 from hops where id = new.id
    ) then
      raise exception 'category_redirect_cycle' using hint = 'La redirección vuelve a la misma categoría.';
    end if;

    with recursive hops as (
      select c.id, c.redirect_to_id, c.status from public.categories c where c.id = new.redirect_to_id
      union
      select c.id, c.redirect_to_id, c.status from public.categories c join hops h on c.id = h.redirect_to_id
    )
    select h.status into v_target from hops h where h.redirect_to_id is null;
    if v_target is not null and not public.is_category_visible(v_target) then
      raise exception 'category_redirect_hidden' using hint = 'El destino debe estar activo o en pausa.';
    end if;
  end if;

  return new;
end;
$$;

create trigger categories_validate
  before insert or update on public.categories
  for each row execute function public.categories_validate();

-- Al mover o renombrar, sus hijas recalculan la ruta (y estas, las suyas).
create function public.categories_update_children()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.categories set slug = slug where parent_id = new.id;
  return null;
end;
$$;

create trigger categories_update_children
  after update on public.categories
  for each row when (old.full_path is distinct from new.full_path)
  execute function public.categories_update_children();

create function public.categories_block_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'category_delete_blocked'
    using hint = 'Las categorías no se borran: cambie su estado a archived o redirected.';
end;
$$;

create trigger categories_block_delete
  before delete on public.categories
  for each row execute function public.categories_block_delete();

-- -----------------------------------------------------------------------------
-- Qué debe responder una URL de categoría. Lee también lo que RLS oculta, por eso
-- devuelve solo estado y destino:
--   active | paused → 200 · redirected → 308 a target_path, ya sin cadenas
--   archived → 404 con enlaces útiles · sin filas → 404 (inexistente o borrador)
-- -----------------------------------------------------------------------------
create function public.resolve_category_path(p_path text)
returns table (status public.category_status, target_path text)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive hops as (
    select c.id, c.status, c.full_path, c.redirect_to_id, 0 as hop
    from public.categories c
    where c.full_path = btrim(p_path, '/')
    union all
    select c.id, c.status, c.full_path, c.redirect_to_id, h.hop + 1
    from public.categories c join hops h on c.id = h.redirect_to_id
    where h.hop < 20
  ),
  first_hop as (select h.* from hops h where h.hop = 0),
  last_hop as (select h.* from hops h order by h.hop desc limit 1)
  select
    case
      when f.status <> 'redirected' then f.status
      when public.is_category_visible(l.status) then 'redirected'::public.category_status
      -- El destino se ocultó después: no se redirige hacia un 404.
      else 'archived'::public.category_status
    end,
    case when f.status = 'redirected' and public.is_category_visible(l.status) then l.full_path end
  from first_hop f cross join last_hop l
  where f.status <> 'draft';
$$;
