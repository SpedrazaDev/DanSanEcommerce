-- =============================================================================
-- Operaciones de pedidos e inventario
--
-- * `security definer`: son la única vía para tocar stock y estados. Solo las
--   ejecuta service_role; las que empiezan con "_" son internas.
-- * Orden de bloqueo único: evento → pedido → variantes por id → promociones.
--   Cambiarlo puede causar deadlocks.
-- * Nunca se recorta a cero con greatest(): si una cuenta no cuadra, el CHECK
--   falla y se revierte todo.
-- * Devuelven { order_id, code, status, changed, products }. `products` son los
--   afectados, incluidos los sets que usan la pieza, para invalidar la caché.
-- =============================================================================

create function public._lock_variants(p_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.product_variants where id = any (p_ids) order by id for update;
end;
$$;

create function public._lock_order(p_order_id uuid)
returns public.orders
language plpgsql
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  return v_order;
end;
$$;

create function public._affected_products(p_variant_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', p.id,
    'slug', p.slug,
    'sold_out', not exists (
      select 1 from public.variant_availability a where a.product_id = p.id and a.available_quantity > 0
    )
  ) order by p.slug), '[]'::jsonb)
  from public.products p
  where p.id in (
    select v.product_id from public.product_variants v where v.id = any (p_variant_ids)
    union
    select s.product_id
    from public.set_components sc join public.product_variants s on s.id = sc.set_variant_id
    where sc.component_variant_id = any (p_variant_ids)
  );
$$;

create function public._order_result(p_order_id uuid, p_changed boolean, p_variant_ids uuid[] default '{}')
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id, 'code', o.code, 'status', o.status, 'total', o.total,
    'reservation_expires_at', o.reservation_expires_at,
    'changed', p_changed,
    'products', public._affected_products(p_variant_ids)
  )
  from public.orders o where o.id = p_order_id;
$$;

create function public._enqueue(p_order_id uuid, variadic p_kinds text[])
returns void
language sql
set search_path = ''
as $$
  insert into public.outbox (order_id, kind)
  select p_order_id, k from unnest(p_kinds) k
  on conflict (order_id, kind) do nothing;
$$;

-- Mueve el stock de todo lo reservado por esos pedidos y lo audita. Los signos:
--   reserva (-1, +1) · captura (0, -1) · liberación (+1, -1) · reingreso (+1, 0)
-- Bloquea las variantes de TODOS los pedidos juntas: hacerlo pedido por pedido
-- rompería el orden por id.
create function public._move_order_stock(
  p_order_ids uuid[], p_available integer, p_reserved integer, p_reason public.movement_reason, p_actor text
)
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(distinct a.variant_id), '{}') into v_ids
  from public.order_item_allocations a join public.order_items i on i.id = a.order_item_id
  where i.order_id = any (p_order_ids);

  perform public._lock_variants(v_ids);

  insert into public.inventory_movements (variant_id, order_id, delta_available, delta_reserved, reason, actor)
  select a.variant_id, i.order_id, p_available * sum(a.quantity), p_reserved * sum(a.quantity), p_reason, p_actor
  from public.order_item_allocations a join public.order_items i on i.id = a.order_item_id
  where i.order_id = any (p_order_ids)
  group by a.variant_id, i.order_id;

  update public.product_variants v
     set available_quantity = v.available_quantity + p_available * t.quantity,
         reserved_quantity = v.reserved_quantity + p_reserved * t.quantity
  from (
    select a.variant_id, sum(a.quantity)::integer as quantity
    from public.order_item_allocations a join public.order_items i on i.id = a.order_item_id
    where i.order_id = any (p_order_ids)
    group by a.variant_id
  ) t
  where v.id = t.variant_id;

  return v_ids;
end;
$$;

-- Con el pedido ya bloqueado y validado.
create function public._mark_paid(p_order_id uuid, p_actor text)
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  v_ids := public._move_order_stock(array[p_order_id], 0, -1, 'capture', p_actor);
  update public.orders
     set status = 'paid', paid_at = now(), sale_number = nextval('public.sale_number_seq'), reservation_expires_at = null
   where id = p_order_id;
  perform public._enqueue(p_order_id, 'email_payment_approved', 'push_order_paid', 'purchase_ga4', 'purchase_meta');
  return v_ids;
end;
$$;

create function public._new_order_code()
returns text
language plpgsql
set search_path = ''
as $$
declare
  -- 32 símbolos, sin I, O, 0 ni 1: se dictan sin confundirse.
  c_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code text;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    -- Bytes 9 a 15: los anteriores incluyen los bits fijos del UUID.
    select 'DS-' || string_agg(substr(c_alphabet, get_byte(v_bytes, b) % 32 + 1, 1), '') into v_code
    from unnest(array[0, 9, 10, 11, 12, 13, 14, 15]) b;
    exit when not exists (select 1 from public.orders where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- -----------------------------------------------------------------------------
-- Crear el pedido y reservar sus piezas
--
-- El servidor envía variantes, cantidades, descuentos y envío ya calculados. El
-- precio se lee acá, con la fila bloqueada. Si el total no coincide con el que
-- vio el cliente (`expected_total`), no se reserva nada.
-- -----------------------------------------------------------------------------
create function public.create_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key       text := btrim(coalesce(p_order ->> 'idempotency_key', ''));
  v_items     jsonb := coalesce(p_order -> 'items', '[]'::jsonb);
  v_method    text := p_order ->> 'payment_method';
  v_email     text := lower(btrim(p_order ->> 'customer_email'));
  v_shipping  integer := (p_order ->> 'shipping_cost')::integer;
  v_promo     uuid := (p_order ->> 'promotion_id')::uuid;
  v_ship_promo uuid := (p_order ->> 'shipping_promotion_id')::uuid;
  v_order_id  uuid;
  v_needs     jsonb;
  v_ids       uuid[];
  v_bad       jsonb;
  v_subtotal  bigint;
  v_discount  bigint;
  v_total     bigint;
  v_minutes   integer;
  v_rule      public.promotions;
  v_used      bigint;
  v_used_by   bigint;
begin
  if length(v_key) < 16 then
    raise exception 'idempotency_key_required';
  end if;
  -- Doble clic: el segundo espera al primero y recibe el mismo pedido.
  perform pg_advisory_xact_lock(hashtextextended('order:' || v_key, 0));
  select id into v_order_id from public.orders where idempotency_key = v_key;
  if found then
    return public._order_result(v_order_id, false);
  end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) not between 1 and 50 then
    raise exception 'invalid_items';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(v_items) as i (variant_id uuid, quantity integer, discount_amount integer)
    where i.variant_id is null or i.quantity is null or i.quantity not between 1 and 99 or coalesce(i.discount_amount, 0) < 0
  ) or (select count(*) <> count(distinct i.variant_id) from jsonb_to_recordset(v_items) as i (variant_id uuid)) then
    raise exception 'invalid_items';
  end if;

  -- Piezas físicas de cada línea. El mismo dije puede venir suelto y en un set.
  select coalesce(jsonb_agg(jsonb_build_object('line', n.line, 'variant_id', n.variant_id, 'quantity', n.quantity)), '[]'::jsonb)
    into v_needs
  from (
    select i.variant_id as line, i.variant_id, i.quantity
    from jsonb_to_recordset(v_items) as i (variant_id uuid, quantity integer)
    join public.product_variants v on v.id = i.variant_id and not v.is_set
    union all
    select i.variant_id, sc.component_variant_id, i.quantity * sc.quantity
    from jsonb_to_recordset(v_items) as i (variant_id uuid, quantity integer)
    join public.set_components sc on sc.set_variant_id = i.variant_id
  ) n;

  select array_agg(distinct t.id) into v_ids
  from (
    select i.variant_id as id from jsonb_to_recordset(v_items) as i (variant_id uuid)
    union
    select n.variant_id from jsonb_to_recordset(v_needs) as n (variant_id uuid)
  ) t;
  perform public._lock_variants(v_ids);

  -- Desde acá los datos de las variantes no cambian hasta terminar.
  select jsonb_agg(t.id) into v_bad
  from unnest(v_ids) as t (id)
  where not exists (
      select 1 from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = t.id and v.is_active and p.status = 'active'
    );
  if v_bad is null then
    select jsonb_agg(i.variant_id) into v_bad
    from jsonb_to_recordset(v_items) as i (variant_id uuid)
    where not exists (select 1 from jsonb_to_recordset(v_needs) as n (line uuid) where n.line = i.variant_id);
  end if;
  if v_bad is not null then
    raise exception 'item_unavailable' using detail = v_bad::text;
  end if;

  select jsonb_agg(v.id) into v_bad
  from (
    select n.variant_id, sum(n.quantity) as quantity
    from jsonb_to_recordset(v_needs) as n (variant_id uuid, quantity integer) group by n.variant_id
  ) t
  join public.product_variants v on v.id = t.variant_id
  where v.available_quantity < t.quantity;
  if v_bad is not null then
    raise exception 'insufficient_stock' using detail = v_bad::text;
  end if;

  select sum(v.price::bigint * i.quantity), sum(coalesce(i.discount_amount, 0)) into v_subtotal, v_discount
  from jsonb_to_recordset(v_items) as i (variant_id uuid, quantity integer, discount_amount integer)
  join public.product_variants v on v.id = i.variant_id;
  if v_shipping is null or v_shipping < 0 then
    raise exception 'invalid_shipping';
  end if;
  v_total := v_subtotal - v_discount + v_shipping;
  if v_total is distinct from (p_order ->> 'expected_total')::bigint then
    raise exception 'total_changed' using detail = jsonb_build_object('total', v_total)::text;
  end if;

  if v_discount > 0 and v_promo is null then
    raise exception 'promotion_invalid';
  end if;
  perform 1 from public.promotions where id in (v_promo, v_ship_promo) order by id for update;
  foreach v_rule.id in array array_remove(array[v_promo, v_ship_promo], null) loop
    select * into v_rule from public.promotions where id = v_rule.id;
    if not found
       or not v_rule.is_active
       or clock_timestamp() < coalesce(v_rule.starts_at, '-infinity')
       or clock_timestamp() >= coalesce(v_rule.ends_at, 'infinity')
       or v_subtotal < v_rule.min_subtotal
       or (v_rule.id = v_promo) = (v_rule.discount_type = 'free_shipping')
       or (v_rule.discount_type = 'free_shipping' and v_shipping <> 0) then
      raise exception 'promotion_invalid';
    end if;
    -- Un pedido que no se concretó devuelve su uso.
    select count(*), count(*) filter (where o.customer_email = v_email) into v_used, v_used_by
    from public.orders o
    where v_rule.id in (o.promotion_id, o.shipping_promotion_id) and o.status not in ('failed', 'expired', 'cancelled');
    if v_used >= v_rule.usage_limit or v_used_by >= v_rule.usage_limit_per_email then
      raise exception 'promotion_exhausted';
    end if;
  end loop;

  select (s.value #>> '{}')::integer into strict v_minutes from public.store_settings s
  where s.key = case when v_method = 'sinpe_manual' then 'sinpe_reservation_minutes' else 'card_reservation_minutes' end;

  insert into public.orders (
    code, status, idempotency_key, payment_method, subtotal, discount_total, shipping_cost, total,
    promotion_id, shipping_promotion_id, customer_name, customer_email, customer_phone,
    province, canton, district, address_line, delivery_notes, shipping_method, delivery_estimate,
    is_gift, gift_message, customer_id_type, customer_id_number, customer_legal_name,
    tax_regime, terms_version, reservation_expires_at
  )
  values (
    public._new_order_code(),
    case when v_method = 'sinpe_manual' then 'pending_receipt' else 'pending' end::public.order_status,
    v_key, v_method, v_subtotal, v_discount, v_shipping, v_total,
    v_promo, v_ship_promo, btrim(p_order ->> 'customer_name'), v_email, btrim(p_order ->> 'customer_phone'),
    btrim(p_order ->> 'province'), btrim(p_order ->> 'canton'), btrim(p_order ->> 'district'),
    btrim(p_order ->> 'address_line'), nullif(btrim(p_order ->> 'delivery_notes'), ''),
    p_order ->> 'shipping_method', p_order ->> 'delivery_estimate',
    coalesce((p_order ->> 'is_gift')::boolean, false), nullif(btrim(p_order ->> 'gift_message'), ''),
    p_order ->> 'customer_id_type', p_order ->> 'customer_id_number', p_order ->> 'customer_legal_name',
    (select s.value #>> '{}' from public.store_settings s where s.key = 'tax_regime'),
    p_order ->> 'terms_version', clock_timestamp() + make_interval(mins => v_minutes)
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, product_id, variant_id, product_name, variant_label, sku, image_key, quantity, unit_price, discount_amount, position
  )
  select
    v_order_id, p.id, v.id, p.name, v.label, v.sku,
    (select m.storage_key from public.product_media m
      where m.product_id = p.id and (m.variant_id = v.id or m.variant_id is null)
      order by (m.variant_id is null), m.position, m.id limit 1),
    (i.item ->> 'quantity')::integer, v.price, coalesce((i.item ->> 'discount_amount')::integer, 0), i.position
  from jsonb_array_elements(v_items) with ordinality as i (item, position)
  join public.product_variants v on v.id = (i.item ->> 'variant_id')::uuid
  join public.products p on p.id = v.product_id;

  insert into public.order_item_allocations (order_item_id, variant_id, quantity)
  select oi.id, n.variant_id, n.quantity
  from jsonb_to_recordset(v_needs) as n (line uuid, variant_id uuid, quantity integer)
  join public.order_items oi on oi.order_id = v_order_id and oi.variant_id = n.line;

  v_ids := public._move_order_stock(array[v_order_id], -1, 1, 'reserve', 'checkout');
  -- Con tarjeta, el primer correo sale al confirmarse el pago.
  if v_method = 'sinpe_manual' then
    perform public._enqueue(v_order_id, 'email_order_received');
  end if;
  return public._order_result(v_order_id, true, v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- SINPE manual
-- -----------------------------------------------------------------------------
create function public.attach_receipt(p_order_id uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders := public._lock_order(p_order_id);
begin
  if v_order.status = 'pending_verification' and v_order.receipt_path = p_path then
    return public._order_result(p_order_id, false);
  end if;
  if v_order.status = 'expired'
     or (v_order.status = 'pending_receipt' and v_order.reservation_expires_at <= clock_timestamp()) then
    raise exception 'reservation_expired';
  end if;
  if v_order.status <> 'pending_receipt' then
    raise exception 'invalid_transition' using detail = v_order.status::text;
  end if;

  -- Ya no vence sola: queda retenida hasta que alguien la revise.
  update public.orders
     set status = 'pending_verification', receipt_path = nullif(btrim(p_path), ''), receipt_uploaded_at = now(), reservation_expires_at = null
   where id = p_order_id;
  perform public._enqueue(p_order_id, 'push_receipt_pending');
  return public._order_result(p_order_id, true);
end;
$$;

create function public.approve_sinpe(p_order_id uuid, p_bank_reference text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order     public.orders := public._lock_order(p_order_id);
  v_reference text := upper(regexp_replace(coalesce(p_bank_reference, ''), '[^A-Za-z0-9]', '', 'g'));
  v_ids       uuid[];
begin
  if v_reference !~ '^[A-Z0-9]{4,40}$' then
    raise exception 'bank_reference_invalid';
  end if;
  -- Dos administradores a la vez: el segundo no aprueba de nuevo.
  if v_order.paid_at is not null and v_order.bank_reference = v_reference then
    return public._order_result(p_order_id, false);
  end if;
  if v_order.status <> 'pending_verification' then
    raise exception 'invalid_transition' using detail = v_order.status::text;
  end if;

  begin
    update public.orders set bank_reference = v_reference where id = p_order_id;
  exception when unique_violation then
    raise exception 'bank_reference_used';
  end;
  -- En dos pasos: anidada, _order_result leería el pedido como estaba antes.
  v_ids := public._mark_paid(p_order_id, p_actor);
  return public._order_result(p_order_id, true, v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- Tarjeta. La llaman el webhook (con p_event_id) y el cron que consulta pagos
-- pendientes (sin él). Devuelve además `result`.
-- -----------------------------------------------------------------------------
create function public.settle_card_payment(
  p_order_id uuid, p_provider text, p_payment_id text, p_outcome text, p_amount integer, p_currency text,
  p_event_id text default null, p_event_type text default null, p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order  public.orders;
  v_event  public.webhook_events;
  v_ids    uuid[] := '{}';
  v_result text;
  v_review text;
begin
  if p_outcome not in ('succeeded', 'failed') or coalesce(btrim(p_payment_id), '') = '' then
    raise exception 'invalid_payment';
  end if;

  if p_event_id is not null then
    insert into public.webhook_events (provider, event_id, event_type, payload)
    values (p_provider, p_event_id, p_event_type, p_payload)
    on conflict (provider, event_id) do nothing;
    select * into v_event from public.webhook_events where provider = p_provider and event_id = p_event_id for update;
    if v_event.status = 'processed' then
      return public._order_result(p_order_id, false) || jsonb_build_object('result', 'duplicate_event');
    end if;
  end if;

  v_order := public._lock_order(p_order_id);

  if v_order.payment_method <> p_provider then
    v_result := 'review';
    v_review := 'unexpected_payment';
  elsif p_outcome = 'failed' then
    -- Un rechazo no libera: el cliente puede reintentar con otra tarjeta hasta que venza.
    v_result := 'declined';
    if v_order.status = 'pending' then
      update public.orders
         set payment_metadata = payment_metadata || jsonb_build_object('last_decline_at', now())
       where id = p_order_id;
    end if;
  elsif v_order.status = 'refunded' and v_order.paid_at is null then
    -- Pago tardío que ya se devolvió.
    v_result := 'already_refunded';
  elsif v_order.paid_at is not null then
    if v_order.payment_id = p_payment_id then
      v_result := 'already_paid';
    else
      v_result := 'review';
      v_review := 'duplicate_payment';
    end if;
  elsif p_amount is distinct from v_order.total or p_currency is distinct from 'CRC' then
    v_result := 'review';
    v_review := 'amount_mismatch';
  elsif v_order.status = 'pending' then
    -- Aunque el plazo haya pasado: si el cron no liberó, las piezas siguen reservadas.
    update public.orders set payment_id = p_payment_id where id = p_order_id;
    v_ids := public._mark_paid(p_order_id, p_provider);
    v_result := 'paid';
  else
    v_result := 'review';
    v_review := 'late_payment';
  end if;

  if v_review is not null then
    update public.orders
       set review_reason = v_review,
           late_payment_at = case when v_review = 'late_payment' then coalesce(late_payment_at, now()) else late_payment_at end,
           payment_metadata = payment_metadata || jsonb_build_object(
             'review', jsonb_build_object('payment_id', p_payment_id, 'amount', p_amount, 'currency', p_currency))
     where id = p_order_id;
    perform public._enqueue(p_order_id, 'push_payment_review');
  end if;

  if p_event_id is not null then
    update public.webhook_events
       set status = 'processed', processed_at = now(), result = v_result, last_error = null
     where provider = p_provider and event_id = p_event_id;
  end if;
  return public._order_result(p_order_id, v_result = 'paid', v_ids) || jsonb_build_object('result', v_result);
end;
$$;

-- -----------------------------------------------------------------------------
-- Liberar: rechazo de SINPE, cancelación o fallo definitivo, antes de pagarse
-- -----------------------------------------------------------------------------
create function public.release_order(p_order_id uuid, p_status public.order_status, p_reason text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders := public._lock_order(p_order_id);
  v_ids   uuid[];
begin
  if p_status not in ('cancelled', 'failed') then
    raise exception 'invalid_transition' using detail = p_status::text;
  end if;
  if v_order.status = p_status then
    return public._order_result(p_order_id, false);
  end if;
  if v_order.status not in ('pending', 'pending_receipt', 'pending_verification') then
    raise exception 'invalid_transition' using detail = format('%s → %s', v_order.status, p_status);
  end if;

  v_ids := public._move_order_stock(array[p_order_id], 1, -1, 'cancel', p_actor);
  update public.orders
     set status = p_status, closed_at = now(), closed_reason = p_reason, reservation_expires_at = null
   where id = p_order_id;
  if v_order.status = 'pending_verification' then
    perform public._enqueue(p_order_id, 'email_payment_rejected');
  end if;
  return public._order_result(p_order_id, true, v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- Vencer reservas (cron). Salta los pedidos que otro proceso está usando.
--
-- Sin p_order_ids omite los que ya tienen un cobro abierto en el proveedor
-- (payment_id): primero hay que cancelarlo allá y después pedirlos por id.
-- -----------------------------------------------------------------------------
create function public.expire_orders(p_limit integer default 50, p_order_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders uuid[];
  v_ids    uuid[];
begin
  select coalesce(array_agg(t.id), '{}') into v_orders
  from (
    select o.id from public.orders o
    where o.reservation_expires_at <= clock_timestamp()
      and case when p_order_ids is null then o.payment_id is null else o.id = any (p_order_ids) end
    order by o.reservation_expires_at
    limit least(greatest(p_limit, 1), 200)
    for update skip locked
  ) t;
  if v_orders = '{}' then
    return jsonb_build_object('order_ids', '[]'::jsonb, 'products', '[]'::jsonb);
  end if;

  v_ids := public._move_order_stock(v_orders, 1, -1, 'release_ttl', 'cron');
  update public.orders
     set status = 'expired', closed_at = now(), closed_reason = 'ttl', reservation_expires_at = null
   where id = any (v_orders);
  return jsonb_build_object('order_ids', to_jsonb(v_orders), 'products', public._affected_products(v_ids));
end;
$$;

-- -----------------------------------------------------------------------------
-- Ajuste manual: siempre una diferencia, nunca un valor absoluto. No toca lo
-- reservado.
-- -----------------------------------------------------------------------------
create function public.adjust_inventory(
  p_variant_id uuid, p_delta integer, p_reason public.movement_reason, p_actor text, p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant public.product_variants;
begin
  if p_reason not in ('admin_adjust', 'external_sale', 'return_restock')
     or coalesce(p_delta, 0) = 0
     or (p_reason = 'external_sale' and p_delta > 0)
     or (p_reason = 'return_restock' and p_delta < 0) then
    raise exception 'invalid_adjustment';
  end if;
  perform public._lock_variants(array[p_variant_id]);
  select * into v_variant from public.product_variants where id = p_variant_id;
  if not found then
    raise exception 'variant_not_found';
  end if;
  if v_variant.is_set then
    raise exception 'set_without_stock' using hint = 'Ajuste las piezas del set.';
  end if;
  if v_variant.available_quantity + p_delta < 0 then
    raise exception 'insufficient_stock'
      using detail = jsonb_build_object('available', v_variant.available_quantity, 'reserved', v_variant.reserved_quantity)::text;
  end if;

  update public.product_variants set available_quantity = available_quantity + p_delta
   where id = p_variant_id returning * into v_variant;
  insert into public.inventory_movements (variant_id, delta_available, delta_reserved, reason, actor, note)
  values (p_variant_id, p_delta, 0, p_reason, p_actor, nullif(btrim(p_note), ''));
  return jsonb_build_object(
    'available_quantity', v_variant.available_quantity,
    'reserved_quantity', v_variant.reserved_quantity,
    'products', public._affected_products(array[p_variant_id])
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Preparar, enviar y entregar
-- -----------------------------------------------------------------------------
create function public.advance_fulfillment(
  p_order_id uuid, p_status public.order_status, p_carrier text default null, p_tracking_number text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders := public._lock_order(p_order_id);
begin
  if p_status not in ('preparing', 'shipped', 'delivered') then
    raise exception 'invalid_transition' using detail = p_status::text;
  end if;
  if v_order.status = p_status then
    return public._order_result(p_order_id, false);
  end if;
  -- orders_validate_update rechaza cualquier salto.
  update public.orders
     set status = p_status,
         shipped_at = case when p_status = 'shipped' then now() else shipped_at end,
         delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
         tracking_carrier = coalesce(nullif(btrim(p_carrier), ''), tracking_carrier),
         tracking_number = coalesce(nullif(btrim(p_tracking_number), ''), tracking_number)
   where id = p_order_id;
  if p_status = 'shipped' then
    perform public._enqueue(p_order_id, 'email_order_shipped');
  end if;
  return public._order_result(p_order_id, true);
end;
$$;

-- -----------------------------------------------------------------------------
-- Registrar un reembolso ya hecho. `p_restock` = las piezas vuelven a la venta.
-- -----------------------------------------------------------------------------
create function public.refund_order(p_order_id uuid, p_restock boolean, p_reason text, p_actor text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders := public._lock_order(p_order_id);
  v_ids   uuid[] := '{}';
begin
  if v_order.status = 'refunded' then
    return public._order_result(p_order_id, false);
  end if;
  -- Un pago tardío nunca retiró piezas: no hay nada que devolver.
  if p_restock and v_order.paid_at is null then
    raise exception 'nothing_to_restock';
  end if;
  if p_restock then
    v_ids := public._move_order_stock(array[p_order_id], 1, 0, 'return_restock', p_actor);
  end if;
  update public.orders
     set status = 'refunded', closed_at = now(), closed_reason = p_reason, review_reason = null
   where id = p_order_id;
  perform public._enqueue(p_order_id, 'email_order_refunded');
  return public._order_result(p_order_id, true, v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- Ejecutables solo desde el servidor
-- -----------------------------------------------------------------------------
revoke all on all functions in schema public from public;
grant execute on function
  public.create_order(jsonb),
  public.attach_receipt(uuid, text),
  public.approve_sinpe(uuid, text, text),
  public.settle_card_payment(uuid, text, text, text, integer, text, text, text, jsonb),
  public.release_order(uuid, public.order_status, text, text),
  public.expire_orders(integer, uuid[]),
  public.adjust_inventory(uuid, integer, public.movement_reason, text, text),
  public.advance_fulfillment(uuid, public.order_status, text, text),
  public.refund_order(uuid, boolean, text, text)
to service_role;
