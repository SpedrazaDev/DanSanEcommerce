import "server-only"
import { tags } from "@/lib/cache/tags"

/**
 * TEMPORAL (Fase 0): se borra al cerrar la fase.
 * Un `fetch` con tag, como serán las lecturas del catálogo, a una URL cuyo
 * contenido cambia en cada petición: si el valor se repite, vino de la caché.
 */
export async function readSpike() {
  const response = await fetch("https://www.cloudflare.com/cdn-cgi/trace", {
    cache: "force-cache",
    next: { tags: [tags.cacheSpike] },
  })
  return (await response.text()).match(/^ts=(.+)$/m)?.[1] ?? "sin dato"
}
