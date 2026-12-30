import { expect, test } from "@playwright/test"

test("la portada tiene su SEO completo y no indexa fuera del dominio final", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  page.on("pageerror", (e) => errors.push(e.message))

  const response = await page.goto("/")
  expect(response?.status()).toBe(200)
  await expect(page).toHaveTitle(/Dan & San/)
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CR")
  await expect(page.locator("h1")).toHaveCount(1)
  await expect(page.getByRole("img", { name: "Dan & San" })).toBeVisible()
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{50,}/)
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/)
  const jsonLd = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "")
  expect(jsonLd["@graph"][0]["@type"]).toBe("OnlineStore")
  expect(errors).toEqual([])
})

test("la portada no se desborda a lo ancho", async ({ page }) => {
  await page.goto("/")
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
})

test("en modo landing cualquier otra ruta da un 404 real con salida al inicio", async ({ page }) => {
  for (const path of ["/joyeria", "/carrito", "/producto/algo"]) {
    const response = await page.goto(path)
    expect(response?.status(), path).toBe(404)
  }
  await page.getByRole("link", { name: "Ir al inicio" }).click()
  await expect(page).toHaveURL("/")
})
