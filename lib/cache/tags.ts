/**
 * Único lugar que nombra tags de caché.
 *
 * - Server Actions del panel: `updateTag(tag)`.
 * - Todo lo demás (webhooks, cron, acciones públicas):
 *   `revalidateTag(tag, "max")` o `revalidateTag(tag, { expire: 0 })`.
 */
export const tags = {
  /** Prueba temporal de la Fase 0 (/dev/cache-spike). Se borra al cerrarla. */
  cacheSpike: "dev:cache-spike",
} as const
