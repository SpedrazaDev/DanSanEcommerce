import { revalidateTag } from "next/cache"
import { tags } from "@/lib/cache/tags"
import { bearer, secretMatches } from "@/lib/security/secret"

// TEMPORAL (Fase 0).
export async function POST(request: Request) {
  if (!secretMatches(bearer(request), process.env.CACHE_SPIKE_KEY)) {
    return Response.json({ error: "No autorizado" }, { status: 401 })
  }
  revalidateTag(tags.cacheSpike, { expire: 0 })
  return Response.json({ ok: true })
}
