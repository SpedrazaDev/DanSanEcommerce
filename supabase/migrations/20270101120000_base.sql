-- =============================================================================
-- Dan & San — Base: permisos por defecto, administradores y ajustes
--
-- Reglas de todo el esquema:
--   * Dinero en colones enteros.
--   * RLS en todas las tablas; cada permiso se otorga de forma explícita.
--   * Nadie escribe desde el navegador. El panel escribe desde el servidor con
--     service_role, después de requireAdmin().
-- =============================================================================

-- Supabase otorga permisos automáticos a lo que se crea en `public`. Se quitan:
-- así una tabla o función nueva nace cerrada.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
-- EXECUTE para PUBLIC es un permiso global de Postgres: no admite `in schema`.
alter default privileges for role postgres revoke execute on functions from public;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Administradores: lista de correos autorizados
-- -----------------------------------------------------------------------------
create table public.admin_users (
  email      text primary key check (email = lower(btrim(email)) and email like '%_@_%'),
  user_id    uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

-- Exige sesión de Google: así nadie entra registrando con contraseña el correo
-- de un administrador.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
     and exists (
       select 1 from public.admin_users a
       where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
     );
$$;

-- -----------------------------------------------------------------------------
-- Ajustes de la tienda. Nunca secretos: esos van en variables del Worker.
-- -----------------------------------------------------------------------------
create table public.store_settings (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  value      jsonb not null,
  -- true = se puede leer con la llave pública.
  is_public  boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.store_settings enable row level security;

create trigger store_settings_set_updated_at
  before update on public.store_settings
  for each row execute function public.set_updated_at();

-- Régimen de Tributación Simplificada (spec §15.4). Se copia a cada pedido.
insert into public.store_settings (key, value) values ('tax_regime', '"simplified"');
