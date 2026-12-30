import type { MetadataRoute } from "next"
import { absoluteUrl } from "@/lib/site"

export const dynamic = "force-static"

/** Sin `lastModified` hasta tener fechas reales (categorías y productos, Fases 4 y 5). */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: absoluteUrl("/") }]
}
