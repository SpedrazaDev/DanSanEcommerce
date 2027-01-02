import { afterEach, describe, expect, it } from "vitest"
import { openDb, orderInput, STOCK_MISMATCH, variantId, type OrderResult } from "./helpers"

const db = openDb()

/** Llama a la RPC como lo hará el servidor. */
const rpc = (sql: string, params: unknown[]) =>
  db.as("service_role", async () => (await db.one<{ r: OrderResult }>(`select ${sql} as r`, params)).r)
const create = (input: object) => rpc("create_order($1)", [input])
const fails = (sql: string, params: unknown[], message: RegExp) =>
  db.as("service_role", () => db.rejects(`select ${sql}`, params, message))
const stock = async (sku: string) => {
  const v = await db.one<{ a: number; r: number }>("select available_quantity a, reserved_quantity r from product_variants where sku = $1", [sku])
  return [v.a, v.r]
}
const outbox = async (id: string) =>
  (await db.rows<{ kind: string }>("select kind from outbox where order_id = $1 order by kind", [id])).map((r) => r.kind)
const order = (id: string) => db.one("select * from orders where id = $1", [id])
const expireNow = (id: string) => db.rows("update orders set reservation_expires_at = now() - interval '1 second' where id = $1", [id])

const dije = () => variantId(db, "DIJ-COR")
const cardOrder = async () => create(orderInput([[await dije(), 1]], 18500))
const sinpeOrder = async () => create(orderInput([[await dije(), 1]], 18500, { payment_method: "sinpe_manual" }))
const settle = (o: OrderResult, { outcome = "succeeded", amount = o.total, currency = "CRC", payment = "pay_1", event = null as string | null } = {}) =>
  rpc("settle_card_payment($1, 'onvo_pay', $2, $3, $4, $5, $6)", [o.order_id, payment, outcome, amount, currency, event])
const paidOrder = async () => {
  const o = await cardOrder()
  await settle(o)
  return o
}
const PAID_EFFECTS = ["email_payment_approved", "purchase_ga4", "purchase_meta", "push_order_paid"]

// Invariante de todo el archivo: pase lo que pase, los movimientos explican el stock.
afterEach(async () => expect(await db.rows(STOCK_MISMATCH)).toEqual([]))

describe("create_order", () => {
  it("reserva, copia los datos y devuelve los productos afectados, sets incluidos", async () => {
    const o = await create(orderInput([[await variantId(db, "CAD-VEN-45"), 2]], 31000))
    expect(o).toMatchObject({ status: "pending", total: 33500, changed: true })
    expect(o.code).toMatch(/^DS-[2-9A-HJ-NP-Z]{8}$/)
    expect(o.products).toEqual([
      expect.objectContaining({ slug: "cadena-veneciana-plata-925", sold_out: false }),
      expect.objectContaining({ slug: "set-corazon-con-cadena", sold_out: true }),
    ])
    expect(await stock("CAD-VEN-45")).toEqual([0, 2])
    expect(await db.one("select product_name, variant_label, sku, unit_price, line_total from order_items where order_id = $1", [o.order_id])).toEqual({
      product_name: "Cadena veneciana",
      variant_label: "45 cm",
      sku: "CAD-VEN-45",
      unit_price: 15500,
      line_total: 31000,
    })
    expect(await order(o.order_id)).toMatchObject({ tax_regime: "simplified", delivery_estimate: "3 a 5 días hábiles", sale_number: null })
  })

  it("aplica el plazo de cada método", async () => {
    const minutes = async (o: OrderResult) =>
      (await db.one<{ m: number }>("select round(extract(epoch from reservation_expires_at - clock_timestamp()) / 60)::int m from orders where id = $1", [o.order_id])).m
    expect(await minutes(await cardOrder())).toBe(20)
    const sinpe = await sinpeOrder()
    expect(sinpe.status).toBe("pending_receipt")
    expect(await minutes(sinpe)).toBe(120)
  })

  it("la misma clave devuelve el mismo pedido sin reservar de nuevo", async () => {
    const input = orderInput([[await dije(), 1]], 18500)
    const first = await create(input)
    expect(await create(input)).toMatchObject({ order_id: first.order_id, changed: false })
    expect(await stock("DIJ-COR")).toEqual([2, 1])
  })

  it("suma la pieza suelta con la que va dentro del set", async () => {
    // 3 dijes: 2 sueltos + 2 dentro de sets no alcanzan.
    const [piece, set] = [await dije(), await variantId(db, "SET-COR-45")]
    await fails("create_order($1)", [orderInput([[piece, 2], [set, 2]], 99000)], /insufficient_stock/)
    const o = await create(orderInput([[piece, 2], [set, 1]], 68000))
    expect(await stock("DIJ-COR")).toEqual([0, 3])
    expect(await stock("CAD-VEN-45")).toEqual([1, 1])
    expect(await stock("SET-COR-45")).toEqual([0, 0])
    await rpc("release_order($1, 'cancelled', 'prueba', 'admin')", [o.order_id])
    expect(await stock("DIJ-COR")).toEqual([3, 0])
  })

  it("libera las piezas reservadas aunque el set cambie después", async () => {
    const set = await variantId(db, "SET-COR-45")
    const o = await create(orderInput([[set, 1]], 31000))
    await db.rows("delete from set_components where set_variant_id = $1 and component_variant_id = $2", [set, await dije()])
    await rpc("release_order($1, 'cancelled', 'prueba', 'admin')", [o.order_id])
    expect(await stock("DIJ-COR")).toEqual([3, 0])
    expect(await stock("CAD-VEN-45")).toEqual([2, 0])
  })

  it("no confía en el total recibido", async () => {
    await fails("create_order($1)", [orderInput([[await dije(), 1]], 100)], /total_changed/)
    await fails("create_order($1)", [{ ...orderInput([[await dije(), 1]], 18500), expected_total: null }], /total_changed/)
    expect(await stock("DIJ-COR")).toEqual([3, 0])
  })

  it("rechaza piezas no publicadas, inexistentes o de un set incompleto", async () => {
    await fails("create_order($1)", [orderInput([[await variantId(db, "ANI-PRE"), 1]], 22000)], /item_unavailable/)
    await fails("create_order($1)", [orderInput([[crypto.randomUUID(), 1]], 1)], /item_unavailable/)
    await db.rows("update products set status = 'draft' where slug = 'dije-corazon-plata-925'")
    await fails("create_order($1)", [orderInput([[await variantId(db, "SET-COR-45"), 1]], 31000)], /item_unavailable/)
  })

  it("rechaza entradas mal formadas", async () => {
    const id = await dije()
    for (const items of [[], [[id, 0]], [[id, -1]], [[id, 100]], [[id, 1, -5]], [[id, 1], [id, 1]]] as [string, number, number?][][]) {
      await fails("create_order($1)", [orderInput(items, 18500)], /invalid_items/)
    }
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { idempotency_key: "corta" })], /idempotency_key_required/)
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { shipping_cost: -2500, expected_total: 16000 })], /invalid_shipping/)
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { customer_name: " " })], /customer_name/)
  })

  it("acepta cédula jurídica alfanumérica y exige los datos completos", async () => {
    const id = await dije()
    const o = await create(orderInput([[id, 1]], 18500, { customer_id_type: "juridica", customer_id_number: "3101A12345", customer_legal_name: "Empresa SA" }))
    expect(await order(o.order_id)).toMatchObject({ customer_id_number: "3101A12345" })
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { customer_id_number: "3101A12345" })], /orders_invoice_data/)
  })
})

describe("promociones", () => {
  const promo = async (fields: Record<string, unknown> = {}) => {
    const row = { name: "Promo", code: "HOLA", discount_type: "fixed", discount_value: 1000, is_active: true, ...fields }
    const keys = Object.keys(row)
    return (await db.one<{ id: string }>(`insert into promotions (${keys}) values (${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row))).id
  }
  const withPromo = async (promotion_id: string | null, extra = {}) => orderInput([[await dije(), 1, 1000]], 17500, { promotion_id, ...extra })

  it("registra el descuento con su promoción", async () => {
    const o = await create(await withPromo(await promo()))
    expect(await order(o.order_id)).toMatchObject({ subtotal: 18500, discount_total: 1000, total: 20000 })
  })

  it("rechaza un descuento sin promoción, vencida, inactiva o bajo el mínimo", async () => {
    await fails("create_order($1)", [await withPromo(null)], /promotion_invalid/)
    for (const [i, fields] of [{ is_active: false }, { ends_at: "2020-01-01" }, { starts_at: "2099-01-01" }, { min_subtotal: 18501 }].entries()) {
      await fails("create_order($1)", [await withPromo(await promo({ code: `COD-${i}`, ...fields }))], /promotion_invalid/)
    }
  })

  it("respeta el límite y devuelve el uso de un pedido que no se concretó", async () => {
    const id = await promo({ usage_limit: 1 })
    const first = await create(await withPromo(id))
    await fails("create_order($1)", [await withPromo(id, { customer_email: "otra@example.com" })], /promotion_exhausted/)
    await rpc("release_order($1, 'cancelled', 'prueba', 'admin')", [first.order_id])
    await create(await withPromo(id))
  })

  it("limita por correo, sin distinguir mayúsculas", async () => {
    const id = await promo({ usage_limit_per_email: 1 })
    await create(await withPromo(id))
    await fails("create_order($1)", [await withPromo(id, { customer_email: " Clienta@Example.com " })], /promotion_exhausted/)
    await create(await withPromo(id, { customer_email: "otra@example.com" }))
  })

  it("el envío gratis va aparte y exige envío en cero", async () => {
    const free = await promo({ code: null, discount_type: "free_shipping", discount_value: 0 })
    const id = await dije()
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { shipping_promotion_id: free })], /promotion_invalid/)
    await fails("create_order($1)", [orderInput([[id, 1]], 18500, { promotion_id: free, shipping_cost: 0, expected_total: 18500 })], /promotion_invalid/)
    const o = await create(orderInput([[id, 1]], 18500, { shipping_promotion_id: free, shipping_cost: 0, expected_total: 18500 }))
    expect(o.total).toBe(18500)
  })
})

describe("SINPE manual", () => {
  const verified = async () => {
    const o = await sinpeOrder()
    await rpc("attach_receipt($1, 'receipts/a.webp')", [o.order_id])
    return o
  }

  it("del comprobante a la aprobación", async () => {
    const o = await verified()
    expect(await order(o.order_id)).toMatchObject({ status: "pending_verification", reservation_expires_at: null })
    expect(await stock("DIJ-COR")).toEqual([2, 1])
    expect(await rpc("approve_sinpe($1, ' ab-12 34 ', 'admin@example.com')", [o.order_id])).toMatchObject({ status: "paid", changed: true })
    expect(await stock("DIJ-COR")).toEqual([2, 0])
    expect(await order(o.order_id)).toMatchObject({ bank_reference: "AB1234", sale_number: expect.any(String) })
    expect(await outbox(o.order_id)).toEqual(["email_order_received", ...PAID_EFFECTS, "push_receipt_pending"].sort())
  })

  it("aprobar dos veces no cobra dos veces", async () => {
    const o = await verified()
    await rpc("approve_sinpe($1, 'AB1234', 'a')", [o.order_id])
    expect(await rpc("approve_sinpe($1, 'ab1234', 'b')", [o.order_id])).toMatchObject({ changed: false })
    await fails("approve_sinpe($1, 'OTRA99', 'b')", [o.order_id], /invalid_transition/)
    expect(await stock("DIJ-COR")).toEqual([2, 0])
  })

  it("una referencia bancaria no sirve para dos pedidos, aunque se escriba distinto", async () => {
    const [a, b] = [await verified(), await verified()]
    await rpc("approve_sinpe($1, 'AB-1234', 'admin')", [a.order_id])
    await fails("approve_sinpe($1, 'ab 1234', 'admin')", [b.order_id], /bank_reference_used/)
    await fails("approve_sinpe($1, ' - ', 'admin')", [b.order_id], /bank_reference_invalid/)
    expect(await order(b.order_id)).toMatchObject({ status: "pending_verification", bank_reference: null })
  })

  it("rechazar devuelve la pieza, avisa y no genera una compra", async () => {
    const o = await verified()
    expect(await rpc("release_order($1, 'cancelled', 'No aparece en el banco', 'admin')", [o.order_id])).toMatchObject({ status: "cancelled" })
    expect(await stock("DIJ-COR")).toEqual([3, 0])
    expect(await outbox(o.order_id)).toEqual(["email_order_received", "email_payment_rejected", "push_receipt_pending"])
    await fails("approve_sinpe($1, 'AB1234', 'admin')", [o.order_id], /invalid_transition/)
  })

  it("no acepta comprobante fuera de plazo ni aprobar sin comprobante", async () => {
    const o = await sinpeOrder()
    await fails("approve_sinpe($1, 'AB1234', 'admin')", [o.order_id], /invalid_transition/)
    await expireNow(o.order_id)
    await fails("attach_receipt($1, 'receipts/a.webp')", [o.order_id], /reservation_expired/)
  })
})

describe("tarjeta", () => {
  it("el mismo webhook dos veces: un descuento y un solo juego de efectos", async () => {
    const o = await cardOrder()
    expect(await settle(o, { event: "evt_1" })).toMatchObject({ result: "paid", changed: true })
    expect(await settle(o, { event: "evt_1" })).toMatchObject({ result: "duplicate_event", changed: false })
    expect(await settle(o, { event: "evt_2" })).toMatchObject({ result: "already_paid", changed: false })
    expect(await stock("DIJ-COR")).toEqual([2, 0])
    expect(await outbox(o.order_id)).toEqual(PAID_EFFECTS)
  })

  it("un evento que falló a medias se procesa en el reintento", async () => {
    const o = await cardOrder()
    await db.as("service_role", () => db.rows("insert into webhook_events (provider, event_id, status, last_error) values ('onvo_pay', 'evt_1', 'failed', 'timeout')"))
    expect(await settle(o, { event: "evt_1" })).toMatchObject({ result: "paid" })
    expect(await db.one("select status, result, last_error from webhook_events")).toEqual({ status: "processed", result: "paid", last_error: null })
  })

  it("un rechazo conserva la reserva y permite reintentar", async () => {
    const o = await cardOrder()
    expect(await settle(o, { outcome: "failed" })).toMatchObject({ result: "declined", status: "pending" })
    expect(await stock("DIJ-COR")).toEqual([2, 1])
    expect(await settle(o, { payment: "pay_2" })).toMatchObject({ result: "paid" })
  })

  it.each([{ amount: 1 }, { currency: "USD" }])("no da por pagado un monto o moneda distintos: %o", async (wrong) => {
    const o = await cardOrder()
    expect(await settle(o, wrong)).toMatchObject({ result: "review", status: "pending" })
    expect(await order(o.order_id)).toMatchObject({ review_reason: "amount_mismatch", paid_at: null })
    expect(await outbox(o.order_id)).toEqual(["push_payment_review"])
  })

  it("un pago sobre un pedido vencido se marca y no toca stock ajeno", async () => {
    const o = await cardOrder()
    await expireNow(o.order_id)
    await rpc("expire_orders()", [])
    expect(await settle(o)).toMatchObject({ result: "review", status: "expired" })
    expect(await order(o.order_id)).toMatchObject({ review_reason: "late_payment", late_payment_at: expect.any(Date) })
    expect(await stock("DIJ-COR")).toEqual([3, 0])
    await fails("refund_order($1, true, 'tardío', 'admin')", [o.order_id], /nothing_to_restock/)
    expect(await rpc("refund_order($1, false, 'tardío', 'admin')", [o.order_id])).toMatchObject({ status: "refunded" })
    expect(await settle(o, { event: "evt_9" })).toMatchObject({ result: "already_refunded" })
  })

  it("avisa si llega un segundo cobro distinto", async () => {
    const o = await paidOrder()
    expect(await settle(o, { payment: "pay_2" })).toMatchObject({ result: "review" })
    expect(await order(o.order_id)).toMatchObject({ review_reason: "duplicate_payment", payment_id: "pay_1" })
  })

  it("no cobra con tarjeta un pedido SINPE", async () =>
    expect(await settle(await sinpeOrder())).toMatchObject({ result: "review", status: "pending_receipt" }))
})

describe("vencimiento", () => {
  it("libera solo lo vencido y lo audita", async () => {
    const [late, fresh] = [await sinpeOrder(), await sinpeOrder()]
    await expireNow(late.order_id)
    expect(await rpc("expire_orders()", [])).toMatchObject({ order_ids: [late.order_id] })
    expect(await stock("DIJ-COR")).toEqual([2, 1])
    expect(await order(fresh.order_id)).toMatchObject({ status: "pending_receipt" })
    expect(await db.one("select delta_available, delta_reserved, actor from inventory_movements where reason = 'release_ttl'")).toEqual({ delta_available: 1, delta_reserved: -1, actor: "cron" })
    expect(await rpc("expire_orders()", [])).toEqual({ order_ids: [], products: [] })
  })

  it("no vence un comprobante en revisión", async () => {
    const o = await sinpeOrder()
    await rpc("attach_receipt($1, 'receipts/a.webp')", [o.order_id])
    expect(await rpc("expire_orders(50, $1)", [[o.order_id]])).toMatchObject({ order_ids: [] })
  })

  it("un cobro abierto en el proveedor solo se vence pidiéndolo por id", async () => {
    const o = await cardOrder()
    await db.rows("update orders set payment_id = 'pay_1' where id = $1", [o.order_id])
    await expireNow(o.order_id)
    expect(await rpc("expire_orders()", [])).toMatchObject({ order_ids: [] })
    expect(await rpc("expire_orders(50, $1)", [[o.order_id]])).toMatchObject({ order_ids: [o.order_id] })
  })
})

describe("despacho y reembolso", () => {
  const advance = (o: OrderResult, status: string, guide: string | null = null) => rpc("advance_fulfillment($1, $2, 'Correos', $3)", [o.order_id, status, guide])

  it("avanza en orden, sin saltos", async () => {
    const o = await paidOrder()
    await fails("advance_fulfillment($1, 'shipped')", [o.order_id], /invalid_transition/)
    await advance(o, "preparing")
    await advance(o, "shipped", "RR123")
    expect(await advance(o, "shipped", "RR123")).toMatchObject({ changed: false })
    await advance(o, "delivered")
    expect(await order(o.order_id)).toMatchObject({ status: "delivered", tracking_number: "RR123", shipped_at: expect.any(Date), delivered_at: expect.any(Date) })
    await fails("release_order($1, 'cancelled', 'x', 'admin')", [o.order_id], /invalid_transition/)
  })

  it.each([
    [true, [3, 0]],
    [false, [2, 0]],
  ])("reembolso con reingreso = %s", async (restock, expected) => {
    const o = await paidOrder()
    await rpc("refund_order($1, $2, 'retracto', 'admin')", [o.order_id, restock])
    expect(await rpc("refund_order($1, $2, 'retracto', 'admin')", [o.order_id, restock])).toMatchObject({ changed: false })
    expect(await stock("DIJ-COR")).toEqual(expected)
  })

  it("no reembolsa lo que nunca se pagó", async () =>
    fails("refund_order($1, false, 'x', 'admin')", [(await cardOrder()).order_id], /invalid_transition/))
})

describe("adjust_inventory", () => {
  const adjust = async (sku: string, delta: number, reason = "admin_adjust"): Promise<[string, unknown[]]> => [
    "adjust_inventory($1, $2, $3, 'admin')",
    [await variantId(db, sku), delta, reason],
  ]

  it("aplica la diferencia y conserva lo reservado", async () => {
    await cardOrder()
    expect(await rpc(...(await adjust("DIJ-COR", 5)))).toMatchObject({ available_quantity: 7, reserved_quantity: 1 })
    expect(await rpc(...(await adjust("DIJ-COR", -7, "external_sale")))).toMatchObject({ available_quantity: 0, reserved_quantity: 1 })
    await fails(...(await adjust("DIJ-COR", -1)), /insufficient_stock/)
  })

  it("rechaza sets y motivos que no son manuales", async () => {
    await fails(...(await adjust("SET-COR-45", 1)), /set_without_stock/)
    await fails(...(await adjust("DIJ-COR", 0)), /invalid_adjustment/)
    await fails(...(await adjust("DIJ-COR", 1, "capture")), /invalid_adjustment/)
    await fails(...(await adjust("DIJ-COR", 1, "external_sale")), /invalid_adjustment/)
  })
})

describe("registros inmutables", () => {
  it("ni el dueño de la base modifica movimientos, líneas ni montos", async () => {
    const o = await paidOrder()
    for (const table of ["inventory_movements", "order_items", "order_item_allocations"]) {
      await db.rejects(`delete from ${table}`, [], /immutable_record/)
      await db.rejects(`truncate ${table} cascade`, [], /immutable_record/)
    }
    await db.rejects("update inventory_movements set delta_available = 9", [], /immutable_record/)
    await db.rejects("update order_items set unit_price = 1", [], /immutable_record/)
    await db.rejects("delete from orders", [], /immutable_record/)
    await db.rejects("update orders set subtotal = 1, total = 2501 where id = $1", [o.order_id], /order_amounts_immutable/)
    await db.rejects("update orders set status = 'delivered' where id = $1", [o.order_id], /invalid_transition/)
  })

  it("editar el catálogo no altera un pedido anterior", async () => {
    const o = await paidOrder()
    await db.rows("update products set name = 'Otro nombre' where slug = 'dije-corazon-plata-925'")
    await db.rows("update product_variants set price = 1, sku = 'OTRO' where sku = 'DIJ-COR'")
    expect(await db.one("select product_name, sku, unit_price from order_items where order_id = $1", [o.order_id])).toEqual({
      product_name: "Dije corazón",
      sku: "DIJ-COR",
      unit_price: 18500,
    })
    await db.rows("update product_variants set sku = 'DIJ-COR' where sku = 'OTRO'")
  })
})
