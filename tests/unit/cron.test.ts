import { describe, expect, it, vi } from "vitest"
import { POST } from "@/app/api/cron/tick/route"

const call = (authorization?: string) =>
  POST(new Request("http://localhost/api/cron/tick", { method: "POST", headers: authorization ? { authorization } : {} }))

describe("POST /api/cron/tick", () => {
  it("rechaza sin clave o con una incorrecta", async () => {
    vi.stubEnv("CRON_SECRET", "secreto")
    expect((await call()).status).toBe(401)
    expect((await call("Bearer otro")).status).toBe(401)
    expect((await call("secreto")).status).toBe(401)
  })

  it("rechaza todo si CRON_SECRET no está configurado", async () => {
    vi.stubEnv("CRON_SECRET", "")
    expect((await call("Bearer ")).status).toBe(401)
    expect((await call("Bearer undefined")).status).toBe(401)
  })

  it("acepta la clave correcta", async () => {
    vi.stubEnv("CRON_SECRET", "secreto")
    vi.spyOn(console, "info").mockImplementation(() => {})
    expect((await call("Bearer secreto")).status).toBe(200)
  })
})
