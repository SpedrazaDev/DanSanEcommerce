import { describe, expect, it } from "vitest"
import { addProduct, categoryId, openDb, variantId } from "./helpers"

const db = openDb()
const publish = "update products set status = 'active' where id = $1"
const setPrimary = async (product: string, path = "joyeria") =>
  db.rows("insert into product_categories (product_id, category_id, is_primary) values ($1, $2, true)", [product, await categoryId(db, path)])
const available = async (sku: string) =>
  (await db.rows<{ q: number }>("select a.available_quantity as q from variant_availability a join product_variants v on v.id = a.variant_id where v.sku = $1", [sku]))[0]?.q

describe("publicación", () => {
  it("exige categoría principal y una variante activa", async () => {
    const id = await addProduct(db, "pieza", { variant: false })
    await db.rejects(publish, [id], /product_without_primary_category/)
    await setPrimary(id)
    await db.rejects(publish, [id], /product_without_variants/)
    await db.rows("insert into product_variants (product_id, sku, price, is_active) values ($1, 'P1', 1000, false)", [id])
    await db.rejects(publish, [id], /product_without_variants/)
    await db.rows("update product_variants set is_active = true where sku = 'P1'")
    await db.rows(publish, [id])
    expect((await db.one<{ published_at: Date }>("select published_at from products where id = $1", [id])).published_at).toBeInstanceOf(Date)
  })

  it("exige las piezas de un set", async () => {
    const id = await addProduct(db, "set-nuevo", { isSet: true })
    await setPrimary(id)
    await db.rejects(publish, [id], /set_without_components/)
    await db.rows("insert into set_components (set_variant_id, component_variant_id) values ($1, $2)", [await variantId(db, "set-nuevo"), await variantId(db, "DIJ-COR")])
    await db.rows(publish, [id])
  })

  it("el slug cambia en borrador y queda fijo al publicar, aunque se despublique", async () => {
    const id = await addProduct(db, "pieza")
    await db.rows("update products set slug = 'pieza-dos' where id = $1", [id])
    await setPrimary(id)
    await db.rows(publish, [id])
    await db.rejects("update products set slug = 'otra' where id = $1", [id], /product_slug_immutable/)
    await db.rows("update products set status = 'draft', published_at = null where id = $1", [id])
    await db.rejects("update products set slug = 'otra' where id = $1", [id], /product_slug_immutable/)
  })

  it("un borrador se puede borrar; lo publicado, no", async () => {
    await db.rows("delete from products where id = $1", [await addProduct(db, "pieza")])
    await db.rejects("delete from products where slug = 'argollas-lisas'", [], /product_delete_blocked/)
  })

  it("solo una categoría principal", async () => {
    const id = await addProduct(db, "pieza")
    await setPrimary(id)
    await db.rejects(
      "insert into product_categories (product_id, category_id, is_primary) values ($1, $2, true)",
      [id, await categoryId(db, "bolsos")],
      /product_categories_one_primary_idx/,
    )
  })
})

describe("variantes y fotos", () => {
  it("dinero positivo, precio anterior mayor y cantidades no negativas", async () => {
    const set = (sql: string) => `update product_variants set ${sql} where sku = 'DIJ-COR'`
    await db.rejects(set("price = 0"), [], /price_check/)
    await db.rejects(set("compare_at_price = price"), [], /product_variants_compare_at/)
    await db.rejects(set("available_quantity = -1"), [], /available_quantity_check/)
    await db.rejects(set("reserved_quantity = -1"), [], /reserved_quantity_check/)
  })

  it("no repite SKU ni combinación de opciones", async () => {
    const { product_id } = await db.one("select product_id from product_variants where sku = 'CAD-VEN-40'")
    const insert = "insert into product_variants (product_id, sku, options, price) values ($1, $2, $3, 1000)"
    await db.rejects(insert, [product_id, "CAD-VEN-40", { largo: "60 cm" }], /product_variants_sku_key/)
    await db.rejects(insert, [product_id, "CAD-X", { largo: "40 cm" }], /product_variants_options_key/)
  })

  it("las fotos son solo imágenes, con texto alternativo y de una variante del mismo producto", async () => {
    const { product_id } = await db.one("select product_id from product_variants where sku = 'DIJ-COR'")
    const insert = "insert into product_media (product_id, variant_id, kind, storage_key, alt, width, height) values ($1, $2, $3, 'k.webp', $4, 10, 10)"
    await db.rejects(insert, [product_id, null, "video", "Dije"], /kind_check/)
    await db.rejects(insert, [product_id, null, "image", " "], /alt_check/)
    await db.rejects(insert, [product_id, await variantId(db, "ARE-ESM"), "image", "Dije"], /product_media_variant_fkey/)
    await db.rows(insert, [product_id, await variantId(db, "DIJ-COR"), "image", "Dije"])
  })
})

describe("sets", () => {
  it("no contienen otro set", async () => {
    await addProduct(db, "set-nuevo", { isSet: true })
    await db.rejects(
      "insert into set_components (set_variant_id, component_variant_id) values ($1, $2)",
      [await variantId(db, "set-nuevo"), await variantId(db, "SET-COR-45")],
      /set_components_component_fkey/,
    )
  })

  it("un producto simple no lleva piezas", async () =>
    db.rejects(
      "insert into set_components (set_variant_id, component_variant_id) values ($1, $2)",
      [await variantId(db, "ARE-ESM"), await variantId(db, "DIJ-COR")],
      /set_components_set_fkey/,
    ))

  it("no tienen stock propio, ni al convertir un producto con existencias", async () => {
    await db.rejects("update product_variants set available_quantity = 1 where sku = 'SET-COR-45'", [], /product_variants_set_without_stock/)
    await addProduct(db, "pieza")
    await db.rows("update product_variants set available_quantity = 2 where sku = 'pieza'")
    await db.rejects("update products set is_set = true where slug = 'pieza'", [], /product_variants_set_without_stock/)
  })

  it("una pieza usada en un set no se convierte en set ni se borra", async () => {
    await db.rows("update product_variants set available_quantity = 0 where sku = 'DIJ-COR'")
    await db.rows("update products set status = 'draft' where slug = 'dije-corazon-plata-925'")
    await db.rejects("update products set is_set = true where slug = 'dije-corazon-plata-925'", [], /set_components_component_fkey/)
    await db.rejects("delete from product_variants where sku = 'DIJ-COR'", [], /set_components_component_fkey/)
  })

  it("están disponibles según su pieza más escasa", async () => {
    expect(await available("SET-COR-45")).toBe(2)
    await db.rows("update product_variants set available_quantity = 1 where sku = 'DIJ-COR'")
    expect(await available("SET-COR-45")).toBe(1)
    await db.rows("update product_variants set available_quantity = 0 where sku = 'CAD-VEN-45'")
    expect(await available("SET-COR-45")).toBe(0)
  })

  it("cuentan cuántas unidades de cada pieza llevan", async () => {
    await db.rows("update product_variants set available_quantity = 5 where sku in ('DIJ-COR', 'CAD-VEN-45')")
    await db.rows("update set_components set quantity = 2 where component_variant_id = $1", [await variantId(db, "DIJ-COR")])
    expect(await available("SET-COR-45")).toBe(2)
  })

  it.each([
    ["en borrador", "update products set status = 'draft' where slug = 'dije-corazon-plata-925'"],
    ["inactiva", "update product_variants set is_active = false where sku = 'DIJ-COR'"],
  ])("con una pieza %s quedan agotados, también para el público", async (_, sql) => {
    await db.rows(sql)
    const id = await variantId(db, "SET-COR-45")
    const rows = await db.as("anon", () => db.rows("select available_quantity from variant_availability where variant_id = $1", [id]))
    expect(rows).toEqual([{ available_quantity: 0 }])
  })
})
