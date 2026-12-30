import { bearer, secretMatches } from "@/lib/security/secret"

export const dynamic = "force-dynamic"

/** La llama el cron de worker.ts cada 2 min. Sus tareas llegan en la Fase 10. */
export async function POST(request: Request) {
  if (!secretMatches(bearer(request), process.env.CRON_SECRET)) {
    return Response.json({ error: "No autorizado" }, { status: 401 })
  }
  console.info("[cron] tick")
  return Response.json({ ok: true })
}
