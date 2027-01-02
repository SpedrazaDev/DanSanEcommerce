import { describe, expect, it } from "vitest"
import { addCategory, categoryId, openDb } from "./helpers"

const db = openDb()
const paths = async () => (await db.rows<{ full_path: string }>("select full_path from categories")).map((r) => r.full_path)
const resolve = (path: string) => db.rows<{ status: string; target_path: string | null }>("select * from resolve_category_path($1)", [path])

describe("árbol de categorías", () => {
  it("calcula ruta y nivel", async () => {
    const id = await addCategory(db, "esmeraldas", await categoryId(db, "joyeria/dijes"))
    expect(await db.one("select full_path, depth from categories where id = $1", [id])).toEqual({
      full_path: "joyeria/dijes/esmeraldas",
      depth: 3,
    })
  })

  it("no deja escribir la ruta a mano", async () => {
    await db.rows("update categories set full_path = 'otra', depth = 3 where full_path = 'bolsos'")
    expect(await db.one("select depth from categories where full_path = 'bolsos'")).toEqual({ depth: 1 })
  })

  it("rechaza un cuarto nivel, al crear y al mover", async () => {
    const third = await addCategory(db, "esmeraldas", await categoryId(db, "joyeria/dijes"))
    await db.rejects("insert into categories (name, slug, parent_id) values ('x', 'x', $1)", [third], /categories_max_depth/)
    await db.rejects(
      "update categories set parent_id = $1 where full_path = 'joyeria/dijes'",
      [await categoryId(db, "joyeria/aretes")],
      /categories_max_depth/,
    )
  })

  it("rechaza ciclos", async () => {
    const root = await categoryId(db, "joyeria")
    await db.rejects("update categories set parent_id = id where id = $1", [root], /category_cycle/)
    await db.rejects("update categories set parent_id = $1 where id = $2", [await categoryId(db, "joyeria/dijes"), root], /category_cycle/)
  })

  it("al renombrar o mover, actualiza todas las hijas", async () => {
    await addCategory(db, "esmeraldas", await categoryId(db, "joyeria/dijes"))
    await db.rows("update categories set slug = 'alhajas' where full_path = 'joyeria'")
    expect(await paths()).toEqual(expect.arrayContaining(["alhajas", "alhajas/dijes", "alhajas/dijes/esmeraldas"]))
    await db.rows("update categories set parent_id = null where full_path = 'alhajas/dijes'")
    expect(await paths()).toEqual(expect.arrayContaining(["dijes", "dijes/esmeraldas"]))
    expect((await paths()).filter((p) => p.startsWith("joyeria"))).toEqual([])
  })

  it("no admite dos categorías con la misma ruta", () =>
    db.rejects("insert into categories (name, slug) values ('x', 'bolsos')", [], /categories_full_path_key/))

  it("reserva las rutas de la tienda, solo en el primer nivel", async () => {
    for (const slug of ["producto", "carrito", "checkout", "pedido", "admin", "api", "buscar", "ofertas", "legal", "reclamos", "feeds", "img", "dev"]) {
      await db.rejects("insert into categories (name, slug) values ('x', $1)", [slug], /categories_reserved_slug/)
    }
    await addCategory(db, "ofertas", await categoryId(db, "joyeria"))
    // Tampoco se llega por mudanza.
    await db.rejects("update categories set parent_id = null where full_path = 'joyeria/ofertas'", [], /categories_reserved_slug/)
  })

  it.each(["Joyería", "con espacio", "-guion", "a/b", ""])("rechaza el slug «%s»", (slug) =>
    db.rejects("insert into categories (name, slug) values ('x', $1)", [slug], /categories_slug_check/),
  )

  it("no se borran, ni con service_role", async () => {
    await db.rejects("delete from categories where full_path = 'zapatos'", [], /category_delete_blocked/)
    await db.as("service_role", () => db.rejects("delete from categories where full_path = 'zapatos'", [], /permission denied/))
  })

  it("una categoría visible no queda bajo una oculta", async () => {
    const draft = await categoryId(db, "ropa")
    await db.rejects("insert into categories (name, slug, parent_id, status) values ('x', 'x', $1, 'active')", [draft], /category_parent_hidden/)
    await db.rejects("update categories set status = 'archived' where full_path = 'joyeria'", [], /category_has_visible_children/)
    await db.rows("update categories set status = 'paused' where full_path = 'joyeria'")
  })
})

describe("qué responde una URL de categoría", () => {
  it("activa y en pausa", async () => {
    await db.rows("update categories set status = 'paused' where full_path = 'bolsos'")
    expect(await resolve("joyeria/aretes")).toEqual([{ status: "active", target_path: null }])
    expect(await resolve("/bolsos/")).toEqual([{ status: "paused", target_path: null }])
  })

  it("un borrador es indistinguible de una ruta inexistente", async () => {
    expect(await resolve("ropa")).toEqual([])
    expect(await resolve("no-existe")).toEqual([])
    expect(await resolve("")).toEqual([])
  })

  it("redirige directo al destino final, sin cadenas", async () => {
    const add = async (slug: string, target: string) =>
      (await db.one<{ id: string }>(
        "insert into categories (name, slug, status, redirect_to_id) values ($1, $1, 'redirected', $2) returning id",
        [slug, target],
      )).id
    await add("prendas", await add("alhajas", await categoryId(db, "joyas")))
    expect(await resolve("prendas")).toEqual([{ status: "redirected", target_path: "joyeria" }])
  })

  it("sigue al destino aunque se renombre", async () => {
    await db.rows("update categories set slug = 'joyeria-fina' where full_path = 'joyeria'")
    expect(await resolve("joyas")).toEqual([{ status: "redirected", target_path: "joyeria-fina" }])
  })

  it("si el destino se oculta después, no redirige hacia un 404", async () => {
    const target = await addCategory(db, "temporal")
    await db.rows("insert into categories (name, slug, status, redirect_to_id) values ('x', 'vieja', 'redirected', $1)", [target])
    await db.rows("update categories set status = 'draft' where id = $1", [target])
    expect(await resolve("vieja")).toEqual([{ status: "archived", target_path: null }])
  })

  it("exige destino válido y rechaza ciclos", async () => {
    await db.rejects("update categories set status = 'redirected' where full_path = 'zapatos'", [], /categories_redirect_target/)
    await db.rejects("update categories set redirect_to_id = id, status = 'redirected' where full_path = 'zapatos'", [], /category_redirect_cycle/)
    await db.rejects(
      "insert into categories (name, slug, status, redirect_to_id) values ('x', 'x', 'redirected', $1)",
      [await categoryId(db, "ropa")],
      /category_redirect_hidden/,
    )
    const a = await addCategory(db, "aa")
    await db.rows("insert into categories (name, slug, status, redirect_to_id) values ('x', 'bb', 'redirected', $1)", [a])
    await db.rejects(
      "update categories set status = 'redirected', redirect_to_id = $1 where id = $2",
      [await categoryId(db, "bb"), a],
      /category_redirect_cycle/,
    )
  })
})
