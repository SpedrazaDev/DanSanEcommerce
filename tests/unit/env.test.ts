import { describe, expect, it } from "vitest"
import { parsePublicEnv } from "@/lib/env"

describe("parsePublicEnv", () => {
  it("usa localhost y landing por defecto en local", () => {
    expect(parsePublicEnv({})).toEqual({ siteUrl: "http://localhost:3000", storeMode: "landing" })
  })

  it("normaliza la barra final", () => {
    expect(parsePublicEnv({ NEXT_PUBLIC_SITE_URL: "https://tienda.cr/" }).siteUrl).toBe("https://tienda.cr")
  })

  it("corta el build de Cloudflare si falta el dominio", () => {
    expect(() => parsePublicEnv({ WORKERS_CI: "1" })).toThrow(/NEXT_PUBLIC_SITE_URL/)
  })

  it.each(["tienda.cr", "https://tienda.cr/inicio", "javascript:alert(1)"])("rechaza %s", (url) => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_SITE_URL: url })).toThrow(/NEXT_PUBLIC_SITE_URL/)
  })

  it("rechaza un modo desconocido", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_STORE_MODE: "abierta" })).toThrow(/NEXT_PUBLIC_STORE_MODE/)
  })
})
