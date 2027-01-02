import { Client } from "pg"
import { afterAll, beforeAll, beforeEach, afterEach, expect } from "vitest"

export const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
// Las pruebas escriben: nunca contra una base que no sea local.
if (!["127.0.0.1", "localhost"].includes(new URL(DB_URL).hostname)) throw new Error("test:db solo corre contra una base local")

export type Role = "anon" | "authenticated" | "service_role"

/** Conexión del archivo. Cada prueba corre en una transacción que se descarta. */
export function openDb() {
  const client = new Client({ connectionString: DB_URL })
  beforeAll(() => client.connect())
  afterAll(() => client.end())
  beforeEach(async () => void (await client.query("begin")))
  afterEach(async () => void (await client.query("rollback")))

  const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await client.query(sql, params)).rows as T[]

  return {
    rows,
    one: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      const result = await rows<T>(sql, params)
      expect(result, sql).toHaveLength(1)
      return result[0] as T
    },
    /** La sentencia debe fallar con ese mensaje; la transacción sigue usable. */
    rejects: async (sql: string, params: unknown[], message: RegExp) => {
      await client.query("savepoint intento")
      await expect(client.query(sql, params), sql).rejects.toThrow(message)
      await client.query("rollback to savepoint intento")
    },
    /** Ejecuta como lo haría la API con ese rol y esa sesión. */
    as: async <T>(role: Role, run: () => Promise<T>, claims: object = {}) => {
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role, ...claims })])
      await client.query(`set local role ${role}`)
      try {
        return await run()
      } finally {
        await client.query("reset role")
      }
    },
  }
}

export type Db = ReturnType<typeof openDb>

export const categoryId = async (db: Db, path: string) =>
  (await db.one<{ id: string }>("select id from categories where full_path = $1", [path])).id

export const variantId = async (db: Db, sku: string) =>
  (await db.one<{ id: string }>("select id from product_variants where sku = $1", [sku])).id

export async function addCategory(db: Db, slug: string, parent: string | null = null, status = "active") {
  const { id } = await db.one<{ id: string }>(
    "insert into categories (name, slug, parent_id, status) values ($1, $1, $2, $3) returning id",
    [slug, parent, status],
  )
  return id
}

export async function addProduct(db: Db, slug: string, { isSet = false, variant = true } = {}) {
  const { id } = await db.one<{ id: string }>(
    "insert into products (name, slug, product_type, is_set) values ($1, $1, 'joyeria', $2) returning id",
    [slug, isSet],
  )
  if (variant) await db.rows("insert into product_variants (product_id, sku, price) values ($1, $2, 1000)", [id, slug])
  return id
}

/** Pedido mínimo válido. `items`: [variantId, cantidad, descuento?]. */
export const orderInput = (items: [string, number, number?][], total: number, extra: Record<string, unknown> = {}) => ({
  idempotency_key: crypto.randomUUID(),
  payment_method: "onvo_pay",
  items: items.map(([variant_id, quantity, discount_amount = 0]) => ({ variant_id, quantity, discount_amount })),
  shipping_cost: 2500,
  expected_total: total + 2500,
  customer_name: "Clienta de Prueba",
  customer_email: "clienta@example.com",
  customer_phone: "8888-0000",
  province: "San José",
  canton: "Central",
  district: "Carmen",
  address_line: "100 m norte del parque",
  shipping_method: "correos",
  delivery_estimate: "3 a 5 días hábiles",
  terms_version: "2027-01",
  ...extra,
})

export type OrderResult = {
  order_id: string
  code: string
  status: string
  total: number
  reservation_expires_at: string | null
  changed: boolean
  result?: string
  products: { slug: string; sold_out: boolean }[]
}

/** Variantes cuyo stock no coincide con la suma de sus movimientos. Siempre vacío. */
export const STOCK_MISMATCH = `
  select v.sku from product_variants v left join inventory_movements m on m.variant_id = v.id
  group by v.id
  having v.available_quantity <> coalesce(sum(m.delta_available), 0) or v.reserved_quantity <> coalesce(sum(m.delta_reserved), 0)`
