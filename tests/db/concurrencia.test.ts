import { Pool, type PoolClient } from "pg"
import { afterAll, beforeEach, describe, expect, it } from "vitest"
import { DB_URL, orderInput, STOCK_MISMATCH, type OrderResult } from "./helpers"

// Carreras reales: cada llamada usa su propia conexión y confirma su transacción.
const pool = new Pool({ connectionString: DB_URL, max: 45 })
const PREFIX = "carrera-"
const PRICE = 1000

type Variants = { a: string; b: string; set: string }
let v: Variants

type Call = [sql: string, params?: unknown[]]
const run = async (on: Pool | PoolClient, [sql, params = []]: Call) => (await on.query(`select ${sql} as r`, params)).rows[0].r as OrderResult
const call = (...c: Call) => run(pool, c)
const ordering = (items: [string, number][], extra = {}): Call => [
  "create_order($1)",
  [orderInput(items, items.reduce((sum, [, q]) => sum + q * PRICE, 0), extra)],
]
const create = (items: [string, number][], extra = {}) => call(...ordering(items, extra))
const stock = async (id: string) => {
  const { rows } = await pool.query("select available_quantity a, reserved_quantity r from product_variants where id = $1", [id])
  return [rows[0].a, rows[0].r]
}
const adjust = (id: string, delta: number) => call("adjust_inventory($1, $2, 'admin_adjust', 'prueba')", [id, delta])

const message = (error: unknown) => (error as Error).message

/**
 * Ejecuta todo a la vez y separa éxitos de errores. Las conexiones se abren antes:
 * si cada una se conectara sobre la marcha, las llamadas saldrían en fila.
 */
async function race(calls: (Call | ((on: PoolClient) => Promise<OrderResult>))[]) {
  const ready = await Promise.all(calls.map(async (c) => ({ c, client: await pool.connect() })))
  try {
    const results = await Promise.allSettled(ready.map(({ c, client }) => (typeof c === "function" ? c(client) : run(client, c))))
    return {
      ok: results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
      errors: results.flatMap((r) => (r.status === "rejected" ? [message(r.reason)] : [])),
    }
  } finally {
    ready.forEach(({ client }) => client.release())
  }
}

/**
 * El cruce exacto, sin depender de la suerte: `second` arranca con `first` ya
 * ejecutada pero sin confirmar, y se confirma cuando `second` está esperándola.
 */
async function overlap(first: Call, second: Call): Promise<OrderResult | string> {
  const [a, b] = [await pool.connect(), await pool.connect()]
  try {
    const { pid } = (await b.query("select pg_backend_pid() pid")).rows[0]
    await a.query("begin")
    await run(a, first)
    const pending = run(b, second).catch(message)
    let waiting = false
    for (let i = 0; i < 200 && !waiting; i++) {
      await new Promise((r) => setTimeout(r, 10))
      waiting = (await pool.query("select cardinality(pg_blocking_pids($1)) > 0 as w", [pid])).rows[0].w
    }
    await a.query("commit")
    expect(waiting, "la segunda debía esperar a la primera").toBe(true)
    return await pending
  } finally {
    await a.query("rollback")
    a.release()
    b.release()
  }
}
const times = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))

/** Borra lo creado acá. Apaga los triggers solo en esta conexión: la base es local. */
async function cleanup() {
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query("set local session_replication_role = replica")
    await client.query(`create temp table borrar on commit drop as select v.id from product_variants v join products p on p.id = v.product_id where p.slug like '${PREFIX}%'`)
    await client.query("create temp table pedidos on commit drop as select distinct order_id as id from order_items where variant_id in (select id from borrar)")
    await client.query("delete from inventory_movements where variant_id in (select id from borrar)")
    await client.query("delete from order_item_allocations where variant_id in (select id from borrar)")
    await client.query("delete from order_items where order_id in (select id from pedidos)")
    await client.query("delete from outbox where order_id in (select id from pedidos)")
    await client.query("delete from orders where id in (select id from pedidos)")
    await client.query("delete from webhook_events where event_id like 'carrera-%'")
    await client.query("delete from promotions where name = 'carrera'")
    await client.query("delete from set_components where set_variant_id in (select id from borrar)")
    await client.query("delete from product_variants where id in (select id from borrar)")
    await client.query(`delete from product_categories where product_id in (select id from products where slug like '${PREFIX}%')`)
    await client.query(`delete from products where slug like '${PREFIX}%'`)
    await client.query("commit")
  } finally {
    client.release()
  }
}

beforeEach(async () => {
  await cleanup()
  const add = async (slug: string, isSet: boolean) => {
    const { rows } = await pool.query("insert into products (name, slug, product_type, is_set) values ($1, $1, 'joyeria', $2) returning id", [PREFIX + slug, isSet])
    await pool.query("insert into product_categories (product_id, category_id, is_primary) select $1, id, true from categories where full_path = 'joyeria'", [rows[0].id])
    return (await pool.query("insert into product_variants (product_id, sku, price) values ($1, $2, $3) returning id", [rows[0].id, PREFIX + slug, PRICE])).rows[0].id as string
  }
  v = { a: await add("a", false), b: await add("b", false), set: await add("set", true) }
  await pool.query("insert into set_components (set_variant_id, component_variant_id) values ($1, $2), ($1, $3)", [v.set, v.a, v.b])
  await pool.query(`update products set status = 'active' where slug like '${PREFIX}%'`)
})

afterAll(async () => {
  await cleanup()
  await pool.end()
})

const consistent = async () => expect((await pool.query(STOCK_MISMATCH)).rows).toEqual([])

describe("última unidad", () => {
  it("20 compras simultáneas: una sola lo logra", async () => {
    await adjust(v.a, 1)
    const { ok, errors } = await race(times(20, () => ordering([[v.a, 1]])))
    expect(ok).toHaveLength(1)
    expect(errors).toEqual(times(19, () => "insufficient_stock"))
    expect(await stock(v.a)).toEqual([0, 1])
    await consistent()
  })

  it("el set contra su pieza suelta: una sola compra", async () => {
    await adjust(v.a, 1)
    await adjust(v.b, 10)
    const { ok, errors } = await race(times(20, (i) => ordering([[i % 2 ? v.set : v.a, 1]])))
    expect(ok).toHaveLength(1)
    expect(new Set(errors)).toEqual(new Set(["insufficient_stock"]))
    await consistent()
  })

  it("doble clic: las 10 llamadas reciben el mismo pedido", async () => {
    await adjust(v.a, 5)
    const idempotency_key = crypto.randomUUID()
    const { ok } = await race(times(10, () => ordering([[v.a, 1]], { idempotency_key })))
    expect(ok).toHaveLength(10)
    expect(new Set(ok.map((o) => o.order_id)).size).toBe(1)
    expect(ok.filter((o) => o.changed)).toHaveLength(1)
    expect(await stock(v.a)).toEqual([4, 1])
  })
})

describe("sin deadlocks", () => {
  it("carritos con las mismas piezas en orden inverso", async () => {
    await adjust(v.a, 40)
    await adjust(v.b, 40)
    const { ok, errors } = await race(times(40, (i) => ordering(i % 2 ? [[v.a, 1], [v.b, 1]] : [[v.b, 1], [v.a, 1]])))
    expect(errors).toEqual([])
    expect(ok).toHaveLength(40)
    await consistent()
  })

  it("compras, vencimientos, ajustes y cancelaciones a la vez", async () => {
    await adjust(v.a, 60)
    await adjust(v.b, 60)
    const expiring = await Promise.all(times(20, (i) => create([[i % 2 ? v.a : v.b, 1]])))
    const cancelling = await Promise.all(times(10, () => create([[v.set, 1]])))
    await pool.query("update orders set reservation_expires_at = now() - interval '1 minute' where id = any ($1)", [expiring.map((o) => o.order_id)])
    const { errors } = await race([
      ...times(15, (i) => ordering(i % 2 ? [[v.b, 1], [v.set, 1]] : [[v.set, 1], [v.a, 1]])),
      ...times(6, (): Call => ["expire_orders(7)"]),
      ...times(6, (i): Call => ["adjust_inventory($1, 1, 'admin_adjust', 'prueba')", [i % 2 ? v.a : v.b]]),
      ...cancelling.map((o): Call => ["release_order($1, 'cancelled', 'x', 'admin')", [o.order_id]]),
    ])
    expect(errors).toEqual([])
    await call("expire_orders(200)")
    const { rows } = await pool.query("select distinct status from orders where id = any ($1)", [expiring.map((o) => o.order_id)])
    expect(rows).toEqual([{ status: "expired" }])
    await consistent()
  })
})

describe("un solo ganador", () => {
  const sinpe = async () => {
    await adjust(v.a, 1)
    return create([[v.a, 1]], { payment_method: "sinpe_manual" })
  }

  it("comprobante contra vencimiento", async () => {
    // El plazo vence justo durante la carrera.
    for (let round = 0; round < 8; round++) {
      const o = await sinpe()
      await pool.query("update orders set reservation_expires_at = clock_timestamp() + interval '15 milliseconds' where id = $1", [o.order_id])
      await race([
        ...times(4, (i) => async (on: PoolClient) => {
          await new Promise((r) => setTimeout(r, 5 * i))
          return run(on, ["attach_receipt($1, 'receipts/a.webp')", [o.order_id]])
        }),
        ...times(4, (i) => async (on: PoolClient) => {
          await new Promise((r) => setTimeout(r, 7 * i))
          return run(on, ["expire_orders(50, $1)", [[o.order_id]]])
        }),
      ])
      await new Promise((r) => setTimeout(r, 20))
      await call("expire_orders(50, $1)", [[o.order_id]])
      const { status } = (await pool.query("select status from orders where id = $1", [o.order_id])).rows[0]
      const [, reserved] = await stock(v.a)
      expect([status, reserved]).toEqual(status === "expired" ? ["expired", 0] : ["pending_verification", 1])
      if (status !== "expired") await call("release_order($1, 'cancelled', 'x', 'admin')", [o.order_id])
      await consistent()
    }
  })

  it("dos administradores aprueban y otro rechaza", async () => {
    const o = await sinpe()
    await call("attach_receipt($1, 'receipts/a.webp')", [o.order_id])
    const { ok } = await race([
      ["approve_sinpe($1, 'CARRERA1', 'uno')", [o.order_id]],
      ["approve_sinpe($1, 'CARRERA1', 'dos')", [o.order_id]],
      ["release_order($1, 'cancelled', 'x', 'tres')", [o.order_id]],
    ])
    expect(ok.filter((r) => r.changed)).toHaveLength(1)
    expect((await stock(v.a))[1]).toBe(0)
    await consistent()
  })

  it("el mismo webhook 10 veces a la vez: un solo pago", async () => {
    await adjust(v.a, 1)
    const o = await create([[v.a, 1]])
    const { ok, errors } = await race(
      times(10, (): Call => ["settle_card_payment($1, 'onvo_pay', $2, 'succeeded', $3, 'CRC', 'carrera-evt')", [o.order_id, `carrera-${o.code}`, o.total]]),
    )
    expect(errors).toEqual([])
    expect(ok.filter((r) => r.result === "paid")).toHaveLength(1)
    expect(await stock(v.a)).toEqual([0, 0])
    const { rows } = await pool.query("select count(*)::int n from outbox where order_id = $1 and kind = 'purchase_meta'", [o.order_id])
    expect(rows[0].n).toBe(1)
    await consistent()
  })

  it("el último uso de una promoción", async () => {
    await adjust(v.a, 20)
    const { rows } = await pool.query("insert into promotions (name, discount_type, discount_value, usage_limit, is_active) values ('carrera', 'fixed', 100, 1, true) returning id")
    const { ok, errors } = await race(times(10, (i) => ordering([[v.a, 1]], { promotion_id: rows[0].id, customer_email: `c${i}@example.com` })))
    expect(ok).toHaveLength(1)
    expect(new Set(errors)).toEqual(new Set(["promotion_exhausted"]))
    expect(await stock(v.a)).toEqual([19, 1])
    await consistent()
  })
})

describe("cruce exacto: la segunda espera y decide con datos frescos", () => {
  it("dos compras de la última pieza", async () => {
    await adjust(v.a, 1)
    expect(await overlap(ordering([[v.a, 1]]), ordering([[v.a, 1]]))).toBe("insufficient_stock")
    expect(await stock(v.a)).toEqual([0, 1])
    await consistent()
  })

  it("el set mientras se compra su pieza", async () => {
    await adjust(v.a, 1)
    await adjust(v.b, 1)
    expect(await overlap(ordering([[v.a, 1]]), ordering([[v.set, 1]]))).toBe("insufficient_stock")
    expect(await stock(v.b)).toEqual([1, 0])
  })

  it("el segundo clic recibe el pedido del primero", async () => {
    await adjust(v.a, 5)
    const same = ordering([[v.a, 1]])
    expect(await overlap(same, same)).toMatchObject({ changed: false, status: "pending" })
    expect(await stock(v.a)).toEqual([4, 1])
  })

  it("aprobar lo que otro administrador está aprobando o rechazando", async () => {
    await adjust(v.a, 2)
    const verified = async () => {
      const o = await create([[v.a, 1]], { payment_method: "sinpe_manual" })
      await call("attach_receipt($1, 'receipts/a.webp')", [o.order_id])
      return o.order_id
    }
    const approve = (id: string, reference: string): Call => ["approve_sinpe($1, $2, 'admin')", [id, reference]]
    const first = await verified()
    expect(await overlap(approve(first, "CARRERA1"), approve(first, "CARRERA1"))).toMatchObject({ changed: false, status: "paid" })
    const second = await verified()
    expect(await overlap(["release_order($1, 'cancelled', 'x', 'admin')", [second]], approve(second, "CARRERA2"))).toBe("invalid_transition")
    expect(await stock(v.a)).toEqual([1, 0])
    await consistent()
  })

  it("la misma referencia bancaria en dos pedidos", async () => {
    await adjust(v.a, 2)
    const ids = await Promise.all(times(2, async () => (await create([[v.a, 1]], { payment_method: "sinpe_manual" })).order_id))
    for (const id of ids) await call("attach_receipt($1, 'receipts/a.webp')", [id])
    const approve = (id?: string): Call => ["approve_sinpe($1, 'CARRERA1', 'admin')", [id]]
    expect(await overlap(approve(ids[0]), approve(ids[1]))).toBe("bank_reference_used")
  })

  it("el pago llega mientras se cancela: queda en revisión, no se pierde", async () => {
    await adjust(v.a, 1)
    const o = await create([[v.a, 1]])
    const settle: Call = ["settle_card_payment($1, 'onvo_pay', $2, 'succeeded', $3, 'CRC', 'carrera-evt')", [o.order_id, `carrera-${o.code}`, o.total]]
    expect(await overlap(["release_order($1, 'cancelled', 'x', 'admin')", [o.order_id]], settle)).toMatchObject({ result: "review", status: "cancelled" })
    expect(await stock(v.a)).toEqual([1, 0])
    await consistent()
  })
})
