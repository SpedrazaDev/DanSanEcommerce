/**
 * Worker de Cloudflare: el handler que genera OpenNext + tareas programadas.
 * Ver https://opennext.js.org/cloudflare/howtos/custom-worker
 */

/* eslint-disable @typescript-eslint/ban-ts-comment -- el archivo solo existe después del build */
// @ts-ignore: lo genera `opennextjs-cloudflare build`.
import { default as handler } from "./.open-next/worker.js"
import { finalizeResponse } from "./lib/worker/response"

// @ts-ignore: Durable Objects de la caché, generados en el build.
export { DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js"
/* eslint-enable @typescript-eslint/ban-ts-comment */

interface Env {
  CRON_SECRET?: string
  NEXT_PUBLIC_SITE_URL?: string
}

interface Context {
  waitUntil(promise: Promise<unknown>): void
}

async function runCron(env: Env, ctx: Context) {
  if (!env.CRON_SECRET) {
    console.error("[cron] falta CRON_SECRET: no se ejecuta ninguna tarea")
    return
  }
  // Se atiende dentro del mismo Worker: la URL solo aporta la ruta, no sale a internet.
  const request = new Request(new URL("/api/cron/tick", env.NEXT_PUBLIC_SITE_URL || "http://localhost"), {
    method: "POST",
    headers: { authorization: `Bearer ${env.CRON_SECRET}` },
  })
  const response: Response = await handler.fetch(request, env, ctx)
  if (!response.ok) console.error("[cron] /api/cron/tick respondió", response.status, await response.text())
}

const worker = {
  async fetch(request: Request, env: Env, ctx: Context) {
    const response: Response = await handler.fetch(request, env, ctx)
    return finalizeResponse(response, request.url, env.NEXT_PUBLIC_SITE_URL)
  },

  async scheduled(_controller: unknown, env: Env, ctx: Context) {
    await runCron(env, ctx)
  },
}

export default worker
