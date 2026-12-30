import { isIndexableRequest, NOINDEX } from "../seo/indexing"

/**
 * Ajustes a cada respuesta del Worker:
 * - Páginas: el navegador siempre revalida. Con el `stale-while-revalidate` de Next
 *   mostraría copias viejas que, tras un deploy, apuntan a CSS/JS que ya no existen.
 *   La caché del servidor (R2) no depende de esta cabecera.
 * - Fuera del dominio final: `X-Robots-Tag: noindex`.
 */
export function finalizeResponse(response: Response, requestUrl: string, siteUrl: string | undefined): Response {
  const cache = response.headers.get("cache-control") ?? ""
  const type = response.headers.get("content-type") ?? ""
  const stalePage = cache.includes("stale-while-revalidate") && /^text\/(html|x-component)/.test(type)
  const noindex = !isIndexableRequest(requestUrl, siteUrl)
  if (!stalePage && !noindex) return response

  const out = new Response(response.body, response)
  if (stalePage) out.headers.set("Cache-Control", "private, no-cache")
  if (noindex) out.headers.set("X-Robots-Tag", NOINDEX)
  return out
}
