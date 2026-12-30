import { describe, expect, it } from "vitest"
import { isFinalDomain, isIndexableRequest } from "@/lib/seo/indexing"
import { robotsFor } from "@/lib/seo/metadata"

const SITE = "https://tienda.cr"

describe("indexación solo en el dominio final", () => {
  it.each([undefined, "", "no-es-url", "http://localhost:3000", "http://tienda.cr", "https://127.0.0.1", "https://dan-san.cuenta.workers.dev"])(
    "%s no es el dominio final",
    (url) => expect(isFinalDomain(url)).toBe(false),
  )

  it("acepta un dominio propio con https", () => expect(isFinalDomain(SITE)).toBe(true))

  it("exige que la petición llegue por ese dominio", () => {
    expect(isIndexableRequest(`${SITE}/joyeria`, SITE)).toBe(true)
    expect(isIndexableRequest("https://dan-san.cuenta.workers.dev/joyeria", SITE)).toBe(false)
    expect(isIndexableRequest("https://www.tienda.cr/", SITE)).toBe(false)
  })

  it("aplica lo mismo a la metadata", () => {
    expect(robotsFor(false, SITE)).toEqual({ index: true, follow: true })
    expect(robotsFor(true, SITE)).toEqual({ index: false, follow: true })
    expect(robotsFor(false, "http://localhost:3000")).toEqual({ index: false, follow: false })
  })
})
