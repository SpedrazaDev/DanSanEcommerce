import { describe, expect, it } from "vitest"
import robots from "@/app/robots"
import sitemap from "@/app/sitemap"
import { GET as llms } from "@/app/llms.txt/route"
import { pageMetadata } from "@/lib/seo/metadata"
import { brandGraph, jsonLdScript } from "@/lib/seo/structured-data"
import { site } from "@/lib/site"

describe("SEO base", () => {
  it("cada página lleva su propio título, canonical e imagen social", () => {
    const meta = pageMetadata({ title: "Aretes", description: "Aretes en plata 925", path: "/joyeria/aretes" })
    expect(meta).toMatchObject({
      title: "Aretes",
      alternates: { canonical: "/joyeria/aretes" },
      openGraph: { title: "Aretes | Dan & San", url: "/joyeria/aretes", images: [{ url: "/brand/og-image.jpg" }] },
      twitter: { title: "Aretes | Dan & San" },
    })
  })

  it("la descripción cabe en el resultado de Google", () => {
    expect(site.description.length).toBeGreaterThanOrEqual(50)
    expect(site.description.length).toBeLessThanOrEqual(160)
    expect(site.title.length).toBeLessThanOrEqual(60)
  })

  it("el JSON-LD no puede cerrar la etiqueta script", () => {
    const text = jsonLdScript({ name: "</script><script>alert(1)" })
    expect(text).not.toContain("<")
    expect(JSON.parse(text)).toEqual({ name: "</script><script>alert(1)" })
  })

  it("la marca es una tienda en línea, sin dirección física", () => {
    const [store] = brandGraph()["@graph"]
    expect(store).toMatchObject({ "@type": "OnlineStore", name: "Dan & San" })
    expect(store).not.toHaveProperty("address")
  })

  it("en modo landing el sitemap solo lista la portada", () => {
    expect(sitemap()).toEqual([{ url: `${site.url}/` }])
  })

  it("robots indica el sitemap y no bloquea páginas que llevan noindex", () => {
    const { rules, sitemap: url } = robots()
    expect(url).toBe(`${site.url}/sitemap.xml`)
    expect(JSON.stringify(rules)).not.toMatch(/carrito|checkout|pedido/)
  })

  it("llms.txt presenta la marca", async () => {
    expect(await llms().text()).toMatch(/^# Dan & San\n/)
  })
})
