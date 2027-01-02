/**
 * Único lugar que nombra tags de caché. Los primeros llegan con el catálogo (Fase 3).
 *
 * - Server Actions del panel: `updateTag(tag)`.
 * - Todo lo demás (webhooks, cron, acciones públicas):
 *   `revalidateTag(tag, "max")` o `revalidateTag(tag, { expire: 0 })`.
 */
export const tags = {} as const
