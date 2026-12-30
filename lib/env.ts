import { z } from "zod"

/**
 * Variables públicas. Next las incrusta en el build, así que en Cloudflare van en
 * las variables de build Y en las del Worker (worker.ts también las lee).
 */
export const STORE_MODES = ["landing", "catalogo", "tienda"] as const
export type StoreMode = (typeof STORE_MODES)[number]

const publicEnv = z.object({
  NEXT_PUBLIC_SITE_URL: z
    .url({ protocol: /^https?$/, abort: true })
    .refine((v) => new URL(v).origin === v.replace(/\/$/, ""), "Solo el origen, sin ruta: https://dominio")
    .transform((v) => new URL(v).origin),
  NEXT_PUBLIC_STORE_MODE: z.enum(STORE_MODES).default("landing"),
})

export function parsePublicEnv(raw: Record<string, string | undefined>) {
  // En Workers Builds una URL ausente publicaría canonicals a localhost: mejor cortar el build.
  const siteUrl = raw.NEXT_PUBLIC_SITE_URL?.trim() || (raw.WORKERS_CI ? undefined : "http://localhost:3000")
  const parsed = publicEnv.safeParse({
    NEXT_PUBLIC_SITE_URL: siteUrl,
    NEXT_PUBLIC_STORE_MODE: raw.NEXT_PUBLIC_STORE_MODE?.trim() || undefined,
  })
  if (!parsed.success) throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(parsed.error)}`)
  return { siteUrl: parsed.data.NEXT_PUBLIC_SITE_URL, storeMode: parsed.data.NEXT_PUBLIC_STORE_MODE }
}

// Nombradas una por una: Next solo incrusta accesos literales a process.env.
export const env = parsePublicEnv({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_STORE_MODE: process.env.NEXT_PUBLIC_STORE_MODE,
  WORKERS_CI: process.env.WORKERS_CI,
})
