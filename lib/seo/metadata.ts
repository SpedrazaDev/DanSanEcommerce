import type { Metadata } from "next"
import { isFinalDomain } from "@/lib/seo/indexing"
import { site } from "@/lib/site"

const DEFAULT_IMAGE = { url: "/brand/og-image.jpg", width: 1200, height: 630, alt: site.name }

type Image = { url: string; alt?: string; width?: number; height?: number }

/**
 * Metadata completa de una página. Toda página pública la usa: Next no combina
 * `openGraph` ni `twitter` con los del layout, los reemplaza enteros.
 */
export function pageMetadata({
  title,
  description,
  path,
  image,
  noindex = false,
}: {
  /** Sin la marca (la agrega la plantilla del layout). `{ absolute }` la omite. */
  title: string | { absolute: string }
  description: string
  /** Ruta canónica, empezando con "/". */
  path: `/${string}`
  image?: Image
  noindex?: boolean
}): Metadata {
  const social = typeof title === "string" ? `${title} | ${site.name}` : title.absolute
  const images = [image ?? DEFAULT_IMAGE]
  return {
    title,
    description,
    alternates: { canonical: path },
    robots: robotsFor(noindex),
    openGraph: {
      type: "website",
      title: social,
      description,
      url: path,
      siteName: site.name,
      locale: "es_CR",
      images,
    },
    twitter: { card: "summary_large_image", title: social, description, images: images.map((i) => i.url) },
  }
}

export function robotsFor(noindex = false, siteUrl: string = site.url): Metadata["robots"] {
  if (!isFinalDomain(siteUrl)) return { index: false, follow: false }
  return noindex ? { index: false, follow: true } : { index: true, follow: true }
}
