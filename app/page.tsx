import Image from "next/image"
import { pageMetadata } from "@/lib/seo/metadata"
import { brandGraph, jsonLdScript } from "@/lib/seo/structured-data"
import { site } from "@/lib/site"

export const metadata = pageMetadata({
  title: { absolute: site.title },
  description: site.description,
  path: "/",
})

export default function HomePage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-6 py-16 text-center">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(brandGraph()) }} />
      <Image src="/brand/logo.webp" alt={site.name} width={602} height={270} priority className="h-auto w-64 sm:w-80" />
      <h1 className="mt-14 max-w-lg text-balance text-2xl leading-snug sm:text-3xl">
        Joyería, bolsos y zapatos
      </h1>
      <p className="mt-4 max-w-md text-pretty text-lg text-fg-muted">
        Próximamente, en línea y con envíos a todo Costa Rica.
      </p>
    </main>
  )
}
