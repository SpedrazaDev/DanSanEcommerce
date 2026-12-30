import { absoluteUrl, site } from "@/lib/site"

/** Datos de la marca y del sitio (schema.org). Sin dirección: la tienda es solo en línea. */
export function brandGraph() {
  const store = absoluteUrl("/#tienda")
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "OnlineStore",
        "@id": store,
        name: site.name,
        url: absoluteUrl("/"),
        logo: absoluteUrl("/brand/logo-square.png"),
        image: absoluteUrl("/brand/og-image.jpg"),
        description: site.description,
        areaServed: { "@type": "Country", name: "Costa Rica" },
      },
      {
        "@type": "WebSite",
        "@id": absoluteUrl("/#sitio"),
        name: site.name,
        url: absoluteUrl("/"),
        inLanguage: site.locale,
        publisher: { "@id": store },
      },
    ],
  }
}

/** Serializa para <script type="application/ld+json"> sin poder cerrar la etiqueta. */
export const jsonLdScript = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c")
