-- =============================================================================
-- Pedidos, inventario auditado, promociones, webhooks y efectos externos
--
-- Todo lo crítico se escribe por RPC (20270102120100_pedidos_rpc.sql). El servidor
-- puede leer estas tablas, pero no cambiar estados, montos ni stock por su cuenta.
-- =============================================================================
create type public.order_status as enum (
  'pending',              -- tarjeta: esperando el pago
  'pending_receipt',      -- SINPE: esperando el comprobante
  'pending_verification', -- SINPE: comprobante recibido, falta revisarlo en el banco
  'paid', 'preparing', 'shipped', 'delivered',
  'failed', 'expired', 'cancelled', 'refunded'
);

create type public.movement_reason as enum (
  'reserve', 'capture', 'release_ttl', 'cancel', 'return_restock',
  'admin_adjust',
  'external_sale'         -- venta por WhatsApp, descontada a mano
);

-- Plazos de la reserva, en minutos (spec §13.3). Editables en Ajustes (Fase 15).
insert into public.store_settings (key, value) values
  ('card_reservation_minutes', '20'),
  ('sinpe_reservation_minutes', '120');

-- -----------------------------------------------------------------------------
-- Promociones. No se acumulan: una de descuento y, aparte, una de envío gratis.
-- Los usos se cuentan sobre los pedidos, no con un contador que pueda desfasarse.
-- -----------------------------------------------------------------------------
create table public.promotions (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (btrim(name) <> ''),
  -- Sin código = automática.
  code                  text unique check (code ~ '^[A-Z0-9-]{3,30}$'),
  discount_type         text not null check (discount_type in ('percentage', 'fixed', 'free_shipping')),
  discount_value        integer not null default 0,
  applies_to            text not null default 'all' check (applies_to in ('all', 'products', 'categories', 'collections')),
  target_ids            uuid[] not null default '{}',
  min_subtotal          integer not null default 0 check (min_subtotal >= 0),
  starts_at             timestamptz,
  ends_at               timestamptz,
  usage_limit           integer check (usage_limit > 0),
  usage_limit_per_email integer check (usage_limit_per_email > 0),
  is_active             boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint promotions_value check (
    case discount_type
      when 'percentage' then discount_value between 1 and 100
      when 'fixed' then discount_value > 0
      else discount_value = 0
    end
  ),
  constraint promotions_dates check (ends_at > starts_at),
  constraint promotions_targets check ((applies_to = 'all') = (target_ids = '{}'))
);
alter table public.promotions enable row level security;

create trigger promotions_set_updated_at
  before update on public.promotions
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Pedidos
-- -----------------------------------------------------------------------------
-- Consecutivo de venta: se asigna al pagar. Puede saltarse números.
create sequence public.sale_number_seq;

create table public.orders (
  id                     uuid primary key default gen_random_uuid(),
  -- Visible para el cliente y no secuencial: "DS-7KQ2M9XA".
  code                   text not null unique,
  sale_number            bigint unique,
  status                 public.order_status not null,
  idempotency_key        text not null unique,

  payment_method         text not null check (payment_method in ('onvo_pay', 'sinpe_manual', 'sinpe_api')),
  -- Id del pago en el proveedor. Nunca datos de tarjeta.
  payment_id             text unique,
  payment_metadata       jsonb not null default '{}'::jsonb,
  -- Normalizada: mayúsculas, sin espacios ni signos.
  bank_reference         text unique check (bank_reference ~ '^[A-Z0-9]{4,40}$'),
  receipt_path           text,
  receipt_uploaded_at    timestamptz,

  subtotal               integer not null check (subtotal > 0),
  discount_total         integer not null default 0 check (discount_total >= 0),
  shipping_cost          integer not null check (shipping_cost >= 0),
  total                  integer not null check (total >= 0),
  promotion_id           uuid references public.promotions (id) on delete restrict,
  shipping_promotion_id  uuid references public.promotions (id) on delete restrict,

  customer_name          text not null check (btrim(customer_name) <> ''),
  customer_email         text not null check (customer_email = lower(btrim(customer_email)) and customer_email like '%_@_%'),
  customer_phone         text not null check (btrim(customer_phone) <> ''),
  province               text not null check (btrim(province) <> ''),
  canton                 text not null check (btrim(canton) <> ''),
  district               text not null check (btrim(district) <> ''),
  address_line           text not null check (btrim(address_line) <> ''),
  delivery_notes         text,
  shipping_method        text not null check (btrim(shipping_method) <> ''),
  -- Plazo prometido al comprar (Ley 7472).
  delivery_estimate      text not null check (btrim(delivery_estimate) <> ''),
  is_gift                boolean not null default false,
  gift_message           text check (length(gift_message) <= 300),

  -- Solo si el comprador pide respaldo para su factura electrónica de compra.
  customer_id_type       text check (customer_id_type in ('fisica', 'juridica', 'dimex', 'nite')),
  customer_id_number     text check (customer_id_number ~ '^[A-Z0-9]{6,20}$'),
  customer_legal_name    text,
  tax_regime             text not null,
  terms_version          text not null check (btrim(terms_version) <> ''),
  terms_accepted_at      timestamptz not null default now(),

  reservation_expires_at timestamptz,
  paid_at                timestamptz,
  shipped_at             timestamptz,
  delivered_at           timestamptz,
  closed_at              timestamptz,
  closed_reason          text,
  tracking_carrier       text,
  tracking_number        text,
  -- Pago recibido sobre un pedido ya liberado: se reembolsa a mano.
  late_payment_at        timestamptz,
  -- Algo del pago exige revisión humana: late_payment, amount_mismatch…
  review_reason          text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint orders_total check (total = subtotal - discount_total + shipping_cost),
  constraint orders_discount_has_promotion check (discount_total = 0 or promotion_id is not null),
  constraint orders_reservation check ((status in ('pending', 'pending_receipt')) = (reservation_expires_at is not null)),
  constraint orders_paid check (status not in ('paid', 'preparing', 'shipped', 'delivered') or (paid_at is not null and sale_number is not null)),
  constraint orders_sinpe_reference check (payment_method <> 'sinpe_manual' or paid_at is null or bank_reference is not null),
  constraint orders_receipt check (status <> 'pending_verification' or receipt_path is not null),
  constraint orders_invoice_data check (num_nulls(customer_id_type, customer_id_number, customer_legal_name) in (0, 3))
);
alter table public.orders enable row level security;

create index orders_status_idx on public.orders (status, created_at desc);
create index orders_expiry_idx on public.orders (reservation_expires_at) where reservation_expires_at is not null;
create index orders_promotion_idx on public.orders (promotion_id, customer_email) where promotion_id is not null;
create index orders_shipping_promotion_idx on public.orders (shipping_promotion_id, customer_email) where shipping_promotion_id is not null;
create index orders_email_idx on public.orders (customer_email);

create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- Máquina de estados: aplica sin importar quién escriba.
create function public.orders_validate_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_allowed public.order_status[];
begin
  if (new.code, new.payment_method, new.subtotal, new.discount_total, new.shipping_cost, new.total, new.tax_regime, new.idempotency_key)
     is distinct from
     (old.code, old.payment_method, old.subtotal, old.discount_total, old.shipping_cost, old.total, old.tax_regime, old.idempotency_key) then
    raise exception 'order_amounts_immutable';
  end if;

  if new.status <> old.status then
    v_allowed := case old.status
      when 'pending' then '{paid,failed,expired,cancelled}'
      when 'pending_receipt' then '{pending_verification,expired,cancelled}'
      when 'pending_verification' then '{paid,cancelled}'
      when 'paid' then '{preparing,refunded}'
      when 'preparing' then '{shipped,refunded}'
      when 'shipped' then '{delivered,refunded}'
      when 'delivered' then '{refunded}'
      when 'refunded' then '{}'
      -- failed, expired, cancelled: solo si entró un pago tardío.
      else case when new.late_payment_at is not null then '{refunded}' else '{}' end
    end::public.order_status[];
    if not new.status = any (v_allowed) then
      raise exception 'invalid_transition' using detail = format('%s → %s', old.status, new.status);
    end if;
  end if;
  return new;
end;
$$;

create trigger orders_validate_update
  before update on public.orders
  for each row execute function public.orders_validate_update();

create function public.reject_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'immutable_record' using detail = tg_table_name, hint = 'Este registro es histórico: no se modifica ni se borra.';
end;
$$;

-- Copia de lo comprado: editar el catálogo no altera pedidos anteriores.
create table public.order_items (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders (id) on delete restrict,
  product_id      uuid not null references public.products (id) on delete restrict,
  variant_id      uuid not null references public.product_variants (id) on delete restrict,
  product_name    text not null,
  variant_label   text not null,
  sku             text not null,
  image_key       text,
  quantity        integer not null check (quantity > 0),
  unit_price      integer not null check (unit_price > 0),
  discount_amount integer not null default 0,
  line_total      integer not null generated always as (unit_price * quantity - discount_amount) stored,
  position        integer not null,
  unique (order_id, variant_id),
  constraint order_items_discount check (discount_amount between 0 and unit_price * quantity)
);
alter table public.order_items enable row level security;
create index order_items_variant_idx on public.order_items (variant_id);
create index order_items_product_idx on public.order_items (product_id);

-- Qué piezas físicas se reservaron. Liberar usa esto y no la composición actual
-- del set, que pudo cambiar después de la compra.
create table public.order_item_allocations (
  order_item_id uuid not null references public.order_items (id) on delete restrict,
  variant_id    uuid not null references public.product_variants (id) on delete restrict,
  quantity      integer not null check (quantity > 0),
  primary key (order_item_id, variant_id)
);
alter table public.order_item_allocations enable row level security;
create index order_item_allocations_variant_idx on public.order_item_allocations (variant_id);

-- -----------------------------------------------------------------------------
-- Movimientos de inventario. Su suma por variante siempre es igual al stock.
-- -----------------------------------------------------------------------------
create table public.inventory_movements (
  id              bigint generated always as identity primary key,
  variant_id      uuid not null references public.product_variants (id) on delete restrict,
  order_id        uuid references public.orders (id) on delete restrict,
  delta_available integer not null,
  delta_reserved  integer not null,
  reason          public.movement_reason not null,
  actor           text not null check (btrim(actor) <> ''),
  note            text,
  created_at      timestamptz not null default now(),
  constraint inventory_movements_not_empty check (delta_available <> 0 or delta_reserved <> 0)
);
alter table public.inventory_movements enable row level security;
create index inventory_movements_variant_idx on public.inventory_movements (variant_id, id desc);
create index inventory_movements_order_idx on public.inventory_movements (order_id) where order_id is not null;

create trigger order_items_immutable before update or delete on public.order_items
  for each row execute function public.reject_change();
create trigger order_item_allocations_immutable before update or delete on public.order_item_allocations
  for each row execute function public.reject_change();
create trigger inventory_movements_immutable before update or delete on public.inventory_movements
  for each row execute function public.reject_change();
create trigger orders_no_delete before delete on public.orders
  for each row execute function public.reject_change();
create trigger order_items_no_truncate before truncate on public.order_items
  for each statement execute function public.reject_change();
create trigger order_item_allocations_no_truncate before truncate on public.order_item_allocations
  for each statement execute function public.reject_change();
create trigger inventory_movements_no_truncate before truncate on public.inventory_movements
  for each statement execute function public.reject_change();

-- -----------------------------------------------------------------------------
-- Webhooks recibidos. Solo se omite un evento que quedó `processed`.
-- -----------------------------------------------------------------------------
create table public.webhook_events (
  provider     text not null,
  event_id     text not null check (btrim(event_id) <> ''),
  event_type   text,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'received' check (status in ('received', 'processed', 'failed')),
  result       text,
  last_error   text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  primary key (provider, event_id),
  constraint webhook_events_processed check ((status = 'processed') = (processed_at is not null))
);
alter table public.webhook_events enable row level security;

-- -----------------------------------------------------------------------------
-- Efectos externos (correo, push, conversiones). Se escriben en la misma
-- transacción que el cambio de estado y una sola vez por pedido y tipo.
-- -----------------------------------------------------------------------------
create table public.outbox (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders (id) on delete restrict,
  kind         text not null check (kind ~ '^(email|push|purchase)_[a-z0-9_]+$'),
  attempts     integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  unique (order_id, kind)
);
alter table public.outbox enable row level security;
create index outbox_pending_idx on public.outbox (available_at) where processed_at is null;

-- -----------------------------------------------------------------------------
-- Permisos. Nada para el público: el cliente ve su pedido a través del servidor.
-- -----------------------------------------------------------------------------
grant select on public.orders, public.order_items, public.order_item_allocations, public.inventory_movements to service_role;
grant select, insert, update, delete on public.promotions to service_role;
grant select, insert, update (status, last_error) on public.webhook_events to service_role;
grant select, update (attempts, available_at, processed_at, last_error) on public.outbox to service_role;
