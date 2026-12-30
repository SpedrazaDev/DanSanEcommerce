import { env } from "@/lib/env"

/** Datos de la marca. El dominio sale solo de NEXT_PUBLIC_SITE_URL. */
export const site = {
  name: "Dan & San",
  url: env.siteUrl,
  title: "Dan & San | Joyería, bolsos y zapatos en Costa Rica",
  description:
    "Joyería, bolsos y zapatos. Tienda en línea con envíos a todo Costa Rica. Muy pronto.",
  locale: "es-CR",
  currency: "CRC",
} as const

export const absoluteUrl = (path: string) => new URL(path, site.url).toString()
