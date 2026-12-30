import { absoluteUrl, site } from "@/lib/site"

export const dynamic = "force-static"

/** Resumen de la tienda para asistentes de IA (llmstxt.org). Crece con el catálogo. */
export function GET() {
  const body = `# ${site.name}

> ${site.description}

- [Inicio](${absoluteUrl("/")})
- [Mapa del sitio](${absoluteUrl("/sitemap.xml")})
`
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
