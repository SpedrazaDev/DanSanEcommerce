import { describe, expect, it } from "vitest"
import { finalizeResponse } from "@/lib/worker/response"

const SITE = "https://tienda.cr"
const page = () =>
  new Response("<html>", {
    status: 404,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "s-maxage=1, stale-while-revalidate=2592000" },
  })

describe("finalizeResponse", () => {
  it("marca noindex fuera del dominio final y conserva el estado", async () => {
    const out = finalizeResponse(page(), "https://x.cuenta.workers.dev/a", SITE)
    expect(out.status).toBe(404)
    expect(out.headers.get("x-robots-tag")).toMatch(/noindex/)
    expect(await out.text()).toBe("<html>")
  })

  it("no marca noindex en el dominio final", () => {
    expect(finalizeResponse(page(), `${SITE}/a`, SITE).headers.has("x-robots-tag")).toBe(false)
  })

  it("sin la variable del dominio, no se indexa nada", () => {
    expect(finalizeResponse(page(), `${SITE}/a`, undefined).headers.has("x-robots-tag")).toBe(true)
  })

  it("el navegador revalida las páginas, no los archivos", () => {
    expect(finalizeResponse(page(), SITE, SITE).headers.get("cache-control")).toBe("private, no-cache")
    const image = new Response("", { headers: { "content-type": "image/webp", "cache-control": "max-age=9, stale-while-revalidate=9" } })
    expect(finalizeResponse(image, SITE, SITE)).toBe(image)
  })
})
