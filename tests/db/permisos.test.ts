import { describe, expect, it } from "vitest"
import { openDb, variantId, type Role } from "./helpers"

const db = openDb()
const PUBLIC_ROLES: Role[] = ["anon", "authenticated"]

/** Todo lo que el público puede leer. Agregar algo acá es una decisión consciente. */
const PUBLIC_TABLES = [
  "categories",
  "collections",
  "product_categories",
  "product_collections",
  "product_media",
  "product_relations",
  "products",
  "set_components",
  "variant_availability",
]
const PUBLIC_COLUMNS = {
  product_variants: ["compare_at_price", "id", "is_active", "is_set", "label", "options", "position", "price", "product_id", "sku"],
  store_settings: ["is_public", "key", "value"],
}
const PUBLIC_FUNCTIONS = { anon: ["is_category_visible", "resolve_category_path"], authenticated: ["is_admin", "is_category_visible", "resolve_category_path"] }

describe("revisión de todo el esquema", () => {
  it("todas las tablas tienen RLS", async () => {
    const open = await db.rows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity")
    expect(open).toEqual([])
  })

  it.each(PUBLIC_ROLES)("%s solo lee las tablas de la lista", async (role) => {
    const grants = await db.rows<{ name: string; privileges: string }>(
      `select c.relname as name, string_agg(p.privilege, ',' order by p.privilege) as privileges
       from pg_class c, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) as p(privilege)
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege($1, c.oid, p.privilege)
       group by 1 order by 1`,
      [role],
    )
    expect(grants).toEqual(PUBLIC_TABLES.map((name) => ({ name, privileges: "SELECT" })))
  })

  it.each(PUBLIC_ROLES)("%s ve solo ciertas columnas de variantes y ajustes, y no escribe ninguna", async (role) => {
    const columns = await db.rows<{ name: string; columns: string[] }>(
      `select c.relname as name, array_agg(a.attname::text order by a.attname) as columns
       from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
         and has_column_privilege($1, c.oid, a.attnum, 'SELECT') and not has_table_privilege($1, c.oid, 'SELECT')
       group by 1 order by 1`,
      [role],
    )
    expect(Object.fromEntries(columns.map((c) => [c.name, c.columns]))).toEqual(PUBLIC_COLUMNS)
    const writable = await db.rows(
      `select c.relname, a.attname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
         and has_column_privilege($1, c.oid, a.attnum, 'INSERT,UPDATE')`,
      [role],
    )
    expect(writable).toEqual([])
  })

  it.each(["anon", "authenticated"] as const)("%s ejecuta solo las funciones de la lista", async (role) => {
    const functions = await db.rows<{ name: string }>(
      "select proname::text as name from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege($1, oid, 'EXECUTE') order by 1",
      [role],
    )
    expect(functions.map((f) => f.name)).toEqual(PUBLIC_FUNCTIONS[role])
  })

  it("el servidor ejecuta las operaciones, no sus piezas internas", async () => {
    const functions = await db.rows<{ name: string }>(
      "select proname::text as name from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('service_role', oid, 'EXECUTE') order by 1",
    )
    expect(functions.map((f) => f.name)).toEqual([
      "adjust_inventory",
      "advance_fulfillment",
      "approve_sinpe",
      "attach_receipt",
      "create_order",
      "expire_orders",
      "is_admin",
      "is_category_visible",
      "refund_order",
      "release_order",
      "resolve_category_path",
      "settle_card_payment",
    ])
  })

  it("el servidor no escribe pedidos ni movimientos por su cuenta", async () => {
    const writable = await db.rows<{ name: string }>(
      `select c.relname as name from pg_class c
       where c.relname in ('orders', 'order_items', 'order_item_allocations', 'inventory_movements')
         and (has_any_column_privilege('service_role', c.oid, 'INSERT,UPDATE') or has_table_privilege('service_role', c.oid, 'DELETE,TRUNCATE'))`,
    )
    expect(writable).toEqual([])
  })

  it("lo que se cree después nace cerrado", async () => {
    await db.rows("create table public.nueva (id int)")
    await db.rows("create function public.nueva_fn() returns int language sql as 'select 1'")
    for (const role of [...PUBLIC_ROLES, "service_role"] as const) {
      const access = await db.one(
        "select has_table_privilege($1, 'public.nueva', 'SELECT,INSERT,UPDATE,DELETE') as t, has_function_privilege($1, 'public.nueva_fn()', 'EXECUTE') as f",
        [role],
      )
      expect(access, role).toEqual({ t: false, f: false })
    }
  })

  it("toda función fija su search_path", async () => {
    const loose = await db.rows(
      "select proname from pg_proc where pronamespace = 'public'::regnamespace and not coalesce(proconfig::text like '%search_path=%', false)",
    )
    expect(loose).toEqual([])
  })
})

describe.each(PUBLIC_ROLES)("lectura como %s", (role) => {
  const read = <T = Record<string, unknown>>(sql: string) => db.as(role, () => db.rows<T>(sql))

  it("no ve borradores, redirecciones ni archivadas", async () => {
    const categories = await read<{ status: string }>("select status from categories")
    expect(categories.length).toBeGreaterThan(5)
    expect(new Set(categories.map((c) => c.status))).toEqual(new Set(["active"]))
    expect(await read("select slug from products where slug = 'anillo-en-preparacion'")).toEqual([])
    expect(await read("select sku from product_variants where sku = 'ANI-PRE'")).toEqual([])
    expect(await read("select slug from collections")).toEqual([{ slug: "esenciales" }])
  })

  it("no ve lo que cuelga de un producto oculto", async () => {
    await db.rows(
      "insert into product_media (product_id, storage_key, alt, width, height) select id, slug, name, 1, 1 from products where slug in ('dije-corazon-plata-925', 'argollas-lisas')",
    )
    await db.rows("update products set status = 'archived' where slug = 'dije-corazon-plata-925'")
    const { id } = await db.one("select id from products where slug = 'dije-corazon-plata-925'")
    expect(await read("select storage_key from product_media")).toEqual([{ storage_key: "argollas-lisas" }])
    expect(await read("select 1 from product_relations")).toEqual([])
    expect(await read(`select 1 from product_categories where product_id = '${id}'`)).toEqual([])
    expect(await read(`select 1 from variant_availability where product_id = '${id}'`)).toEqual([])
    // Del set solo queda visible su otra pieza.
    expect(await read("select 1 from set_components")).toHaveLength(1)
  })

  it("no lee cantidades, administradores ni ajustes privados", async () => {
    await db.rows("insert into store_settings (key, value, is_public) values ('whatsapp', '\"506\"', true)")
    await db.as(role, async () => {
      await db.rejects("select reserved_quantity from product_variants", [], /permission denied/)
      await db.rejects("select available_quantity from product_variants", [], /permission denied/)
      await db.rejects("select * from admin_users", [], /permission denied/)
      await db.rejects("select updated_by from store_settings", [], /permission denied/)
      expect(await db.rows("select key from store_settings")).toEqual([{ key: "whatsapp" }])
    })
  })

  it("resuelve redirecciones sin poder leerlas", async () => {
    expect(await read("select * from resolve_category_path('joyas')")).toEqual([{ status: "redirected", target_path: "joyeria" }])
  })
})

describe("escritura", () => {
  it("ni un administrador con sesión escribe desde el navegador", async () => {
    await db.rows("insert into admin_users (email) values ('admin@example.com')")
    const claims = { email: "admin@example.com", app_metadata: { provider: "google" } }
    await db.as("authenticated", async () => {
      await db.rejects("update products set name = 'x'", [], /permission denied/)
      await db.rejects("insert into store_settings (key, value) values ('x', '1')", [], /permission denied/)
      await db.rejects("insert into admin_users (email) values ('otro@example.com')", [], /permission denied/)
    }, claims)
  })

  it("el servidor administra el catálogo, pero no toca el stock", async () => {
    const id = await variantId(db, "DIJ-COR")
    await db.as("service_role", async () => {
      await db.rows("update product_variants set price = 19000 where id = $1", [id])
      await db.rows("update categories set slug = 'bolsas' where full_path = 'bolsos'")
      const product = await db.one("insert into products (name, slug, product_type) values ('x', 'x', 'bolso') returning id")
      await db.rows("insert into product_variants (product_id, sku, price) values ($1, 'X', 1000)", [product.id])
      await db.rejects("update product_variants set available_quantity = 9 where id = $1", [id], /permission denied/)
      await db.rejects("update product_variants set reserved_quantity = 9 where id = $1", [id], /permission denied/)
      await db.rejects("insert into product_variants (product_id, sku, price, available_quantity) values ($1, 'Y', 1000, 5)", [product.id], /permission denied/)
      await db.rejects("truncate product_variants cascade", [], /permission denied/)
    })
  })
})

describe("is_admin()", () => {
  const check = (claims: object) => db.as("authenticated", async () => (await db.one<{ ok: boolean }>("select is_admin() as ok")).ok, claims)

  it("exige Google y un correo de la lista", async () => {
    await db.rows("insert into admin_users (email) values ('admin@example.com')")
    const google = { app_metadata: { provider: "google" } }
    expect(await check({ ...google, email: "Admin@Example.com" })).toBe(true)
    expect(await check({ ...google, email: "otra@example.com" })).toBe(false)
    expect(await check({ app_metadata: { provider: "email" }, email: "admin@example.com" })).toBe(false)
    expect(await check({})).toBe(false)
  })
})
