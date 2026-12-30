import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = { title: "Página no encontrada", robots: { index: false, follow: true } }

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-6 text-center">
      <h1 className="text-balance text-2xl sm:text-3xl">Página no encontrada</h1>
      <p className="mt-4 max-w-sm text-fg-muted">La página que busca no existe o cambió de dirección.</p>
      <Link href="/" className="mt-8 border border-fg px-6 py-3 transition-colors hover:bg-fg hover:text-bg">
        Ir al inicio
      </Link>
    </main>
  )
}
