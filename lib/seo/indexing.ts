/**
 * Solo se indexa el dominio final. Sin dependencias: también lo usa worker.ts.
 * Ante la duda (variable ausente o inválida) responde `false`.
 */
export const NOINDEX = "noindex, nofollow"

function hostOf(url: string | undefined) {
  try {
    return new URL(url ?? "").hostname
  } catch {
    return ""
  }
}

/** ¿La URL configurada es un dominio propio y no uno provisional? */
export function isFinalDomain(siteUrl: string | undefined) {
  const host = hostOf(siteUrl)
  if (!siteUrl?.startsWith("https://") || !host.includes(".")) return false
  return !host.endsWith(".workers.dev") && !/^[\d.]+$/.test(host)
}

/** ¿Se puede indexar esta petición? Exige que llegue por el dominio final. */
export function isIndexableRequest(requestUrl: string, siteUrl: string | undefined) {
  return isFinalDomain(siteUrl) && hostOf(requestUrl) === hostOf(siteUrl)
}
