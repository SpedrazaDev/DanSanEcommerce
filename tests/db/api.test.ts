import { execSync } from "node:child_process"
import { beforeAll, describe, expect, it } from "vitest"

// La misma vía que usará el sitio: la API REST con la llave pública.
let url = ""
let key = ""

beforeAll(() => {
  const env = execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  const value = (name: string) => env.match(new RegExp(`^${name}="?([^"\\r\\n]+)`, "m"))?.[1] ?? ""
  url = value("API_URL")
  key = value("ANON_KEY")
  expect(new URL(url).hostname).toBe("127.0.0.1")
  expect(key).not.toBe("")
}, 60_000)

const api = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", ...init.headers },
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

describe("API con la llave pública", () => {
  it("entrega un producto con variantes, categorías y disponibilidad", async () => {
    const { status, body } = await api(
      "products?slug=eq.cadena-veneciana-plata-925&select=name,product_variants(sku,price),product_categories(is_primary,categories(full_path))",
    )
    expect(status).toBe(200)
    expect(body[0].product_variants).toHaveLength(3)
    expect(body[0].product_categories).toContainEqual({ is_primary: true, categories: { full_path: "joyeria/cadenas" } })
    const stock = await api("variant_availability?is_set=is.true&select=available_quantity")
    expect(stock.body).toEqual([{ available_quantity: 2 }])
  })

  it("no entrega borradores ni ajustes privados", async () => {
    expect((await api("products?status=neq.active&select=slug")).body).toEqual([])
    expect((await api("categories?status=eq.draft&select=slug")).body).toEqual([])
    expect((await api("store_settings?select=key,value")).body).toEqual([])
  })

  it.each(["admin_users?select=*", "product_variants?select=reserved_quantity"])("rechaza %s", async (path) => {
    expect((await api(path)).status).toBe(401)
  })

  it("rechaza escrituras", async () => {
    expect((await api("products?slug=eq.argollas-lisas", { method: "PATCH", body: '{"name":"x"}' })).status).toBe(401)
    expect((await api("rpc/is_admin", { method: "POST", body: "{}" })).status).toBe(401)
  })

  it("resuelve una redirección", async () => {
    const { body } = await api("rpc/resolve_category_path", { method: "POST", body: '{"p_path":"joyas"}' })
    expect(body).toEqual([{ status: "redirected", target_path: "joyeria" }])
  })
})
